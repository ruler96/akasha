import { spawn } from 'node:child_process';
import { inflateRawSync, crc32 } from 'node:zlib';
import {
  ArchiveRejectedError,
  ArchiveSkipReason,
  CommandOutcomeKind,
  type ArchiveEntry,
  type ArchiveLimits,
  type ArchiveReader,
  type ArchiveReading,
  type ArchiveSkip,
  type CommandOutcome,
  type CommandResult,
  type CommandRunner,
  type CommandStop,
} from '@akasha/core';
import { COMMAND_ERROR_OUTPUT_MAX_BYTES, COMMAND_KILL_GRACE_MILLISECONDS, COMMAND_OUTPUT_MAX_BYTES } from '../constants';

enum CommandSignal {
  Terminate = 'SIGTERM',
  Kill = 'SIGKILL',
}

export function commandRunnerOf({ timeoutMilliseconds }: { timeoutMilliseconds: number }): CommandRunner {
  return ({ program, args, input, signal }) =>
    new Promise((resolve, reject) => {
      const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      let outputBytes = 0;
      let errorTail = Buffer.alloc(0);
      let stoppedBy: CommandOutcome | null = null;
      let killTimer: NodeJS.Timeout | null = null;
      const abort = () => stopWith({ outcome: { kind: CommandOutcomeKind.Aborted } });
      const stopWith = ({ outcome }: { outcome: CommandStop }) => {
        if (stoppedBy !== null) return;
        stoppedBy = outcome;
        child.kill(CommandSignal.Terminate);
        killTimer = setTimeout(() => {
          child.kill(CommandSignal.Kill);
          child.stdout.destroy();
          child.stderr.destroy();
          resolve(outcome);
        }, COMMAND_KILL_GRACE_MILLISECONDS);
      };
      const timeoutTimer = setTimeout(() => stopWith({ outcome: { kind: CommandOutcomeKind.TimedOut } }), timeoutMilliseconds);
      const clearTimers = () => {
        clearTimeout(timeoutTimer);
        if (killTimer !== null) clearTimeout(killTimer);
        if (signal !== undefined) signal.removeEventListener('abort', abort);
      };
      if (signal !== undefined) signal.addEventListener('abort', abort, { once: true });
      if (signal?.aborted === true) abort();
      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes > COMMAND_OUTPUT_MAX_BYTES) return stopWith({ outcome: { kind: CommandOutcomeKind.OutputTooLarge } });
        chunks.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errorTail = Buffer.concat([errorTail, chunk]).subarray(-COMMAND_ERROR_OUTPUT_MAX_BYTES);
      });
      child.on('error', (error) => {
        clearTimers();
        reject(error);
      });
      child.on('close', (status, signal) => {
        clearTimers();
        if (stoppedBy !== null) return resolve(stoppedBy);
        if (signal !== null) return resolve({ kind: CommandOutcomeKind.Killed, signal });
        resolve({
          kind: CommandOutcomeKind.Completed,
          status: status === null ? 1 : status,
          output: Buffer.concat(chunks).toString('utf8'),
          errorOutput: errorTail.toString('utf8'),
        });
      });
      child.stdin.on('error', (error) => {
        if (stoppedBy !== null) return;
        clearTimers();
        reject(error);
      });
      child.stdin.end(input === null ? undefined : input);
    });
}

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const END_RECORD_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
const CENTRAL_RECORD_BYTES = 46;
const LOCAL_RECORD_BYTES = 30;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const UNIX_MODE_SHIFT = 16;
const UNIX_TYPE_MASK = 0o170000;
const UNIX_SYMLINK_TYPE = 0o120000;
const DIRECTORY_SUFFIX = '/';
const PARENT_SEGMENT = '..';
const SEPARATOR = '/';
const BACKSLASH = '\\';
const WINDOWS_DRIVE_PATTERN = /^[A-Za-z]:/u;

type CentralRecord = {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  declaredSize: number;
  externalAttributes: number;
  localOffset: number;
};

function endRecordOffsetOf({ bytes }: { bytes: Buffer }): number {
  const signature = Buffer.alloc(4);
  signature.writeUInt32LE(END_SIGNATURE, 0);
  const offset = bytes.lastIndexOf(signature);
  const isFound =
    offset !== -1 && bytes.length - offset >= END_RECORD_BYTES && bytes.length - offset <= END_RECORD_BYTES + MAX_COMMENT_BYTES;
  if (!isFound) throw new ArchiveRejectedError('not a zip archive');
  return offset;
}

function centralRecordsOf({ bytes, limits }: { bytes: Buffer; limits: ArchiveLimits }): CentralRecord[] {
  const endOffset = endRecordOffsetOf({ bytes });
  const count = bytes.readUInt16LE(endOffset + 10);
  if (count > limits.maxEntries) throw new ArchiveRejectedError(`archive has more than ${limits.maxEntries} entries`);
  const { records } = Array.from({ length: count }).reduce<{ records: CentralRecord[]; cursor: number }>(
    (soFar) => {
      const { cursor } = soFar;
      if (bytes.readUInt32LE(cursor) !== CENTRAL_HEADER_SIGNATURE) throw new ArchiveRejectedError('central directory is damaged');
      const nameLength = bytes.readUInt16LE(cursor + 28);
      const extraLength = bytes.readUInt16LE(cursor + 30);
      const commentLength = bytes.readUInt16LE(cursor + 32);
      const nameStart = cursor + CENTRAL_RECORD_BYTES;
      const record: CentralRecord = {
        name: bytes.toString('utf8', nameStart, nameStart + nameLength),
        method: bytes.readUInt16LE(cursor + 10),
        crc: bytes.readUInt32LE(cursor + 16),
        compressedSize: bytes.readUInt32LE(cursor + 20),
        declaredSize: bytes.readUInt32LE(cursor + 24),
        externalAttributes: bytes.readUInt32LE(cursor + 38),
        localOffset: bytes.readUInt32LE(cursor + 42),
      };
      return { records: [...soFar.records, record], cursor: nameStart + nameLength + extraLength + commentLength };
    },
    { records: [], cursor: bytes.readUInt32LE(endOffset + 16) },
  );
  return records;
}

function isUnsafeName({ name }: { name: string }): boolean {
  if (name.startsWith(SEPARATOR) || name.includes(BACKSLASH) || WINDOWS_DRIVE_PATTERN.test(name)) return true;
  return name.split(SEPARATOR).includes(PARENT_SEGMENT);
}

function isSymlink({ record }: { record: CentralRecord }): boolean {
  return ((record.externalAttributes >>> UNIX_MODE_SHIFT) & UNIX_TYPE_MASK) === UNIX_SYMLINK_TYPE;
}

function skipReasonOf({ record }: { record: CentralRecord }): ArchiveSkipReason | null {
  if (isUnsafeName({ name: record.name })) return ArchiveSkipReason.UnsafePath;
  if (isSymlink({ record })) return ArchiveSkipReason.Symlink;
  if (record.method !== METHOD_STORED && record.method !== METHOD_DEFLATE) return ArchiveSkipReason.UnsupportedMethod;
  return null;
}

function compressedBytesOf({ bytes, record }: { bytes: Buffer; record: CentralRecord }): Buffer {
  const dataStart = record.localOffset + LOCAL_RECORD_BYTES;
  const localNameLength = bytes.readUInt16LE(record.localOffset + 26);
  const localExtraLength = bytes.readUInt16LE(record.localOffset + 28);
  const start = dataStart + localNameLength + localExtraLength;
  if (bytes.readUInt32LE(record.localOffset) !== LOCAL_HEADER_SIGNATURE || start + record.compressedSize > bytes.length) {
    throw new ArchiveRejectedError(`entry ${record.name} is outside the archive`);
  }
  return bytes.subarray(start, start + record.compressedSize);
}

function inflatedOf({ compressed, record }: { compressed: Buffer; record: CentralRecord }): Buffer | null {
  try {
    const inflated = record.method === METHOD_STORED ? compressed : inflateRawSync(compressed, { maxOutputLength: record.declaredSize });
    return crc32(inflated) === record.crc ? inflated : null;
  } catch (error: unknown) {
    if (error instanceof RangeError) throw new ArchiveRejectedError(`entry ${record.name} inflates past its declared size`);
    return null;
  }
}

function isDirectory({ record }: { record: CentralRecord }): boolean {
  return record.name.endsWith(DIRECTORY_SUFFIX);
}

function readArchive({ bytes, limits }: { bytes: Buffer; limits: ArchiveLimits }): ArchiveReading {
  const records = centralRecordsOf({ bytes, limits });
  const declaredTotal = records.reduce((total, record) => total + record.declaredSize, 0);
  if (declaredTotal > limits.maxUncompressedBytes) {
    throw new ArchiveRejectedError(`archive declares more than ${limits.maxUncompressedBytes} uncompressed bytes`);
  }
  return records
    .filter((record) => !isDirectory({ record }))
    .reduce<ArchiveReading>(
      (reading, record) => {
        const skipReason = skipReasonOf({ record });
        if (skipReason !== null) return { ...reading, skipped: [...reading.skipped, { name: record.name, reason: skipReason }] };
        const inflated = inflatedOf({ compressed: compressedBytesOf({ bytes, record }), record });
        if (inflated === null)
          return { ...reading, skipped: [...reading.skipped, { name: record.name, reason: ArchiveSkipReason.CorruptEntry }] };
        return { ...reading, entries: [...reading.entries, { name: record.name, bytes: inflated }] };
      },
      { entries: [], skipped: [] },
    );
}

export function zipArchiveReaderOf(): ArchiveReader {
  return readArchive;
}
