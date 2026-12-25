import { MILLISECONDS_PER_SECOND, assertAnswered, jsonOf, timedInit, type Fetcher } from '@akasha/client';
import { MEDIA_MAX_BYTES, MEDIA_PART_MAX_BYTES, type FileSystem } from '@akasha/core';
import { z } from 'zod';
import { HTTP_NOT_FOUND, HTTP_UNPROCESSABLE, JSON_CONTENT_TYPE, MEDIA_ROUTE_SEGMENT, UPLOADS_SEGMENT } from './constants';
import { BEARER_SCHEME, MEDIA_REQUEST_TIMEOUT_MILLISECONDS, MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND } from './auth-constants';
import { readRange, type MediaFile } from './media-file';
import type { Session } from './session';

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

export function transferTimeoutOf({ base, bytes }: { base: number; bytes: number }): number {
  return base + Math.floor((bytes * MILLISECONDS_PER_SECOND) / MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND);
}

export function mediaAddress({ session, sha256 }: { session: Session; sha256: string }): string {
  return `${session.serverUrl.replace(/\/$/, '')}/${MEDIA_ROUTE_SEGMENT}/${sha256}`;
}

export function authorization({ session }: { session: Session }): Record<string, string> {
  return { authorization: `${BEARER_SCHEME} ${session.token}` };
}

async function uploadSingle({
  session,
  fetcher,
  file,
  limits,
  fileSystem,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  limits: MediaLimits;
  fileSystem: FileSystem;
}): Promise<void> {
  const bytes = await readRange({ fileSystem, file, start: 0, length: file.size });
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
  fileSystem,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  size: number;
  limits: MediaLimits;
  resume: MultipartProgress | null;
  checkpoint: Checkpoint;
  fileSystem: FileSystem;
}): Promise<void> {
  const started = resume === null ? { uploadId: await startUpload({ session, fetcher, file, limits }), parts: [] } : resume;
  if (resume === null) await checkpoint(started);
  const uploadAddress = `${mediaAddress({ session, sha256: file.sha256 })}/${UPLOADS_SEGMENT}/${encodeURIComponent(started.uploadId)}`;
  const partCount = Math.ceil(size / limits.partBytes);
  const remaining = Array.from({ length: partCount - started.parts.length }, (_, index) => started.parts.length + index + 1);
  const progress = await remaining.reduce<Promise<MultipartProgress>>(async (previous, partNumber) => {
    const current = await previous;
    const start = (partNumber - 1) * limits.partBytes;
    const bytes = await readRange({ fileSystem, file, start, length: Math.min(limits.partBytes, size - start) });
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
  fileSystem,
}: {
  session: Session;
  fetcher: Fetcher;
  file: MediaFile;
  limits?: MediaLimits;
  resume: MultipartProgress | null;
  checkpoint: Checkpoint;
  fileSystem: FileSystem;
}): Promise<void> {
  if (file.size <= limits.singleMaxBytes) return uploadSingle({ session, fetcher, file, limits, fileSystem });
  return uploadMultipart({ session, fetcher, file, size: file.size, limits, resume, checkpoint, fileSystem });
}
