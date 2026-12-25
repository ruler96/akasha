import { crc32, inflateRawSync } from 'node:zlib';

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

export enum ArchiveSkipReason {
  UnsafePath = 'unsafe_path',
  Symlink = 'symlink',
  UnsupportedMethod = 'unsupported_method',
  CorruptEntry = 'corrupt_entry',
  UnsupportedType = 'unsupported_type',
}

export class ArchiveRejectedError extends Error {}

export type ArchiveLimits = { maxEntries: number; maxUncompressedBytes: number };

type ArchiveEntry = { name: string; bytes: Buffer };

export type ArchiveSkip = { name: string; reason: string };

export type ArchiveReading = { entries: ArchiveEntry[]; skipped: ArchiveSkip[] };

export type ArchiveReader = (invocation: { bytes: Buffer; limits: ArchiveLimits }) => ArchiveReading;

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

export function readArchive({ bytes, limits }: { bytes: Buffer; limits: ArchiveLimits }): ArchiveReading {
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
