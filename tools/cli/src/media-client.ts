import {
  DIRECTORY_MODE,
  FILE_MODE,
  MILLISECONDS_PER_SECOND,
  jsonOf,
  timedInit,
  assertAnswered,
  type Fetcher,
  recordsOfKind,
  type ExportedRecord,
} from '@akasha/client';
import { createHash, type Hash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { finished, pipeline } from 'node:stream/promises';
import { ExportRecordKind, MEDIA_MAX_BYTES, MEDIA_MULTIPART_MAX_BYTES, MEDIA_PART_MAX_BYTES, OutputTextKey } from '@akasha/core';
import { z } from 'zod';
import {
  HTTP_NOT_FOUND,
  HTTP_UNPROCESSABLE,
  JSON_CONTENT_TYPE,
  MEDIA_DIRECTORY,
  MEDIA_DOWNLOAD_CONCURRENCY,
  MEDIA_ROUTE_SEGMENT,
  UPLOADS_SEGMENT,
} from './constants';
import { MEDIA_REQUEST_TIMEOUT_MILLISECONDS, MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND } from './auth-constants';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';
import { runWorkerPool } from './worker-pool';
import { BEARER_SCHEME } from './auth-constants';
import { MEDIA_DOWNLOAD_PHASE } from './constants';
import { CommandFailure } from './command-failure';

export enum MediaLocationKind {
  File = 'file',
  Memory = 'memory',
}

type MediaLocation = { kind: MediaLocationKind.File; path: string } | { kind: MediaLocationKind.Memory; bytes: Buffer<ArrayBuffer> };

export type MediaFile = { sha256: string; mime: string; size: number; location: MediaLocation };

export type MediaLimits = { singleMaxBytes: number; partBytes: number; requestBaseMilliseconds: number };

export type MultipartProgress = z.infer<typeof multipartProgressSchema>;

export type Checkpoint = (progress: MultipartProgress | null) => Promise<void>;

const partSchema = z.object({ partNumber: z.number().int(), etag: z.string() });
export const multipartProgressSchema = z.object({ uploadId: z.string(), parts: z.array(partSchema) });
const createdUploadSchema = z.object({ uploadId: z.string() });
export const DEFAULT_MEDIA_LIMITS: MediaLimits = {
  singleMaxBytes: MEDIA_MAX_BYTES,
  partBytes: MEDIA_PART_MAX_BYTES,
  requestBaseMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS,
};

function transferTimeoutOf({ base, bytes }: { base: number; bytes: number }): number {
  return base + Math.floor((bytes * MILLISECONDS_PER_SECOND) / MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND);
}

const HASH_ALGORITHM = 'sha256';
const PARTIAL_SUFFIX = '.partial';
const EXCLUSIVE_CREATE_FLAG = 'wx';
const DIGEST_ENCODING = 'hex';

function mediaAddress({ session, sha256 }: { session: Session; sha256: string }): string {
  return `${session.serverUrl.replace(/\/$/, '')}/${MEDIA_ROUTE_SEGMENT}/${sha256}`;
}

function authorization({ session }: { session: Session }): Record<string, string> {
  return { authorization: `${BEARER_SCHEME} ${session.token}` };
}

export async function hashFile({ path }: { path: string }): Promise<string> {
  const hash = createHash(HASH_ALGORITHM);
  await pipeline(createReadStream(path), hash);
  return hash.digest(DIGEST_ENCODING);
}

export async function describeMediaFile({ path, mime }: { path: string; mime: string }): Promise<MediaFile> {
  const { size } = await stat(path);
  if (size > MEDIA_MULTIPART_MAX_BYTES)
    throw new CommandFailure({ key: OutputTextKey.FileTooLarge, values: { path, bytes: MEDIA_MULTIPART_MAX_BYTES } });
  return { sha256: await hashFile({ path }), mime, size, location: { kind: MediaLocationKind.File, path } };
}

export function filePathOf({ file }: { file: MediaFile }): string {
  const { location } = file;
  if (location.kind === MediaLocationKind.Memory)
    throw new CommandFailure({ key: OutputTextKey.MediaNotOnDisk, values: { sha256: file.sha256 } });
  return location.path;
}

export function describeMemoryFile({ bytes, mime }: { bytes: Buffer<ArrayBuffer>; mime: string }): MediaFile {
  const sha256 = createHash(HASH_ALGORITHM).update(bytes).digest(DIGEST_ENCODING);
  return { sha256, mime, size: bytes.length, location: { kind: MediaLocationKind.Memory, bytes } };
}

async function readRange({ file, start, length }: { file: MediaFile; start: number; length: number }): Promise<Buffer<ArrayBuffer>> {
  const { location } = file;
  if (location.kind === MediaLocationKind.Memory) return location.bytes.subarray(start, start + length);
  const handle = await open(location.path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    return buffer;
  } finally {
    await handle.close();
  }
}

async function uploadSingle({
  session,
  fetcher,
  file,
  limits,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  limits: MediaLimits;
}): Promise<void> {
  const bytes = await readRange({ file, start: 0, length: file.size });
  const response = await fetcher(
    mediaAddress({ session, sha256: file.sha256 }),
    timedInit({
      init: {
        method: 'PUT',
        headers: { ...authorization({ session }), 'content-type': file.mime, 'content-length': String(bytes.length) },
        body: bytes,
      },
      timeoutMilliseconds: transferTimeoutOf({ base: limits.requestBaseMilliseconds, bytes: bytes.length }),
    }),
  );
  await assertAnswered({ response });
}

async function answeredOrForgotten({ response, checkpoint }: { response: Response; checkpoint: Checkpoint }): Promise<void> {
  const isUploadGone = response.status === HTTP_NOT_FOUND || response.status === HTTP_UNPROCESSABLE;
  if (isUploadGone) await checkpoint(null);
  await assertAnswered({ response });
}

async function startUpload({
  session,
  fetcher,
  file,
  limits,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  limits: MediaLimits;
}): Promise<string> {
  const response = await fetcher(
    `${mediaAddress({ session, sha256: file.sha256 })}/${UPLOADS_SEGMENT}`,
    timedInit({
      init: { method: 'POST', headers: { ...authorization({ session }), 'content-type': file.mime } },
      timeoutMilliseconds: limits.requestBaseMilliseconds,
    }),
  );
  await assertAnswered({ response });
  return createdUploadSchema.parse(await jsonOf({ response })).uploadId;
}

async function uploadMultipart({
  session,
  fetcher,
  file,
  size,
  limits,
  resume,
  checkpoint,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  size: number;
  limits: MediaLimits;
  resume: MultipartProgress | null;
  checkpoint: Checkpoint;
}): Promise<void> {
  const started = resume === null ? { uploadId: await startUpload({ session, fetcher, file, limits }), parts: [] } : resume;
  if (resume === null) await checkpoint(started);
  const uploadAddress = `${mediaAddress({ session, sha256: file.sha256 })}/${UPLOADS_SEGMENT}/${encodeURIComponent(started.uploadId)}`;
  const partCount = Math.ceil(size / limits.partBytes);
  const remaining = Array.from({ length: partCount - started.parts.length }, (_, index) => started.parts.length + index + 1);
  const progress = await remaining.reduce<Promise<MultipartProgress>>(async (previous, partNumber) => {
    const current = await previous;
    const start = (partNumber - 1) * limits.partBytes;
    const bytes = await readRange({ file, start, length: Math.min(limits.partBytes, size - start) });
    const response = await fetcher(
      `${uploadAddress}/${partNumber}`,
      timedInit({
        init: { method: 'PUT', headers: { ...authorization({ session }), 'content-length': String(bytes.length) }, body: bytes },
        timeoutMilliseconds: transferTimeoutOf({ base: limits.requestBaseMilliseconds, bytes: bytes.length }),
      }),
    );
    await answeredOrForgotten({ response, checkpoint });
    const next = { ...current, parts: [...current.parts, partSchema.parse(await jsonOf({ response }))] };
    await checkpoint(next);
    return next;
  }, Promise.resolve(started));
  const completion = JSON.stringify({ parts: progress.parts });
  const completed = await fetcher(
    `${uploadAddress}/complete`,
    timedInit({
      init: {
        method: 'POST',
        headers: { ...authorization({ session }), 'content-type': JSON_CONTENT_TYPE },
        body: completion,
      },
      timeoutMilliseconds: transferTimeoutOf({ base: limits.requestBaseMilliseconds, bytes: Buffer.byteLength(completion) }),
    }),
  );
  await answeredOrForgotten({ response: completed, checkpoint });
}

export async function uploadMedia({
  session,
  fetcher,
  file,
  limits = DEFAULT_MEDIA_LIMITS,
  resume,
  checkpoint,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  limits?: MediaLimits;
  resume: MultipartProgress | null;
  checkpoint: Checkpoint;
}): Promise<void> {
  if (file.size <= limits.singleMaxBytes) return uploadSingle({ session, fetcher, file, limits });
  return uploadMultipart({ session, fetcher, file, size: file.size, limits, resume, checkpoint });
}

function hashingOf({ hash }: { hash: Hash }): (source: AsyncIterable<Uint8Array>) => AsyncGenerator<Uint8Array> {
  return async function* hashing(source) {
    for await (const chunk of source) {
      hash.update(chunk);
      yield chunk;
    }
  };
}

async function writeVerifiedDownload({ response, sha256, file }: { response: Response; sha256: string; file: string }): Promise<void> {
  if (response.body === null) throw new CommandFailure({ key: OutputTextKey.MediaArrivedEmpty, values: { sha256 } });
  const partial = `${file}${PARTIAL_SUFFIX}`;
  const hash = createHash(HASH_ALGORITHM);
  await rm(partial, { force: true });
  const output = createWriteStream(partial, { mode: FILE_MODE, flags: EXCLUSIVE_CREATE_FLAG });
  try {
    await pipeline(response.body, hashingOf({ hash }), output);
  } catch (error) {
    await finished(output).catch(() => undefined);
    await rm(partial, { force: true });
    throw error;
  }
  if (hash.digest(DIGEST_ENCODING) !== sha256) {
    await rm(partial, { force: true });
    throw new CommandFailure({ key: OutputTextKey.MediaArrivedAltered, values: { sha256 } });
  }
  await rename(partial, file);
  await chmod(file, FILE_MODE);
}

export async function downloadExportMedia({
  session,
  fetcher,
  directory,
  records,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  records: ExportedRecord[];
  progress: ProgressReporter;
}): Promise<void> {
  const media = [...new Map(recordsOfKind({ records, kind: ExportRecordKind.SourceMedia }).map((entry) => [entry.sha256, entry])).values()];
  const target = join(directory, MEDIA_DIRECTORY);
  await mkdir(target, { recursive: true, mode: DIRECTORY_MODE });
  await chmod(target, DIRECTORY_MODE);
  const downloaded = { count: 0 };
  await runWorkerPool({
    items: media,
    size: MEDIA_DOWNLOAD_CONCURRENCY,
    work: async ({ sha256, size }) => {
      const response = await fetcher(
        mediaAddress({ session, sha256 }),
        timedInit({
          init: { headers: authorization({ session }) },
          timeoutMilliseconds: transferTimeoutOf({ base: DEFAULT_MEDIA_LIMITS.requestBaseMilliseconds, bytes: size }),
        }),
      );
      await assertAnswered({ response });
      await writeVerifiedDownload({ response, sha256, file: join(target, sha256) });
      downloaded.count += 1;
      progress.update({
        phase: MEDIA_DOWNLOAD_PHASE,
        unit: ProgressUnit.Files,
        done: downloaded.count,
        total: media.length,
        alreadyDone: 0,
      });
    },
  });
}
