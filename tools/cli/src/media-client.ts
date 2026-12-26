import {
  MEDIA_MAX_BYTES,
  MEDIA_PART_MAX_BYTES,
  MediaUploadGoneError,
  ServerStatusError,
  type FileSystem,
  type MediaTransferPort,
} from '@akasha/core';
import { z } from 'zod';
import { UPLOAD_GONE_STATUSES } from './constants';
import { readRange } from './media-file';
import type { MediaFile } from './types/media-file.types';
import type { MediaLimits, Checkpoint, MultipartProgress } from './types/media-client.types';

const partSchema = z.object({ partNumber: z.number().int(), etag: z.string() });
export const multipartProgressSchema = z.object({ uploadId: z.string(), parts: z.array(partSchema) });
export const DEFAULT_MEDIA_LIMITS: MediaLimits = {
  singleMaxBytes: MEDIA_MAX_BYTES,
  partBytes: MEDIA_PART_MAX_BYTES,
};

async function uploadSingle({
  media,
  file,
  fileSystem,
}: {
  media: MediaTransferPort;
  file: MediaFile;
  fileSystem: FileSystem;
}): Promise<void> {
  const bytes = await readRange({ fileSystem, file, start: 0, length: file.size });
  await media.putSingle({ sha256: file.sha256, mime: file.mime, bytes });
}

async function answeredOrForgotten<Result>({
  checkpoint,
  action,
}: {
  checkpoint: Checkpoint;
  action: () => Promise<Result>;
}): Promise<Result> {
  try {
    return await action();
  } catch (error) {
    const isGone = error instanceof ServerStatusError && UPLOAD_GONE_STATUSES.includes(error.status);
    if (!isGone) throw error;
    await checkpoint(null);
    throw new MediaUploadGoneError();
  }
}

async function uploadMultipart({
  media,
  file,
  size,
  limits,
  resume,
  checkpoint,
  fileSystem,
}: {
  media: MediaTransferPort;
  file: MediaFile;
  size: number;
  limits: MediaLimits;
  resume: MultipartProgress | null;
  checkpoint: Checkpoint;
  fileSystem: FileSystem;
}): Promise<void> {
  const started = resume === null ? { uploadId: await media.startUpload({ sha256: file.sha256, mime: file.mime }), parts: [] } : resume;
  if (resume === null) await checkpoint(started);
  const partCount = Math.ceil(size / limits.partBytes);
  const remaining = Array.from({ length: partCount - started.parts.length }, (_, index) => started.parts.length + index + 1);
  const progress = await remaining.reduce<Promise<MultipartProgress>>(async (previous, partNumber) => {
    const current = await previous;
    const start = (partNumber - 1) * limits.partBytes;
    const bytes = await readRange({ fileSystem, file, start, length: Math.min(limits.partBytes, size - start) });
    const part = await answeredOrForgotten({
      checkpoint,
      action: () => media.putPart({ sha256: file.sha256, uploadId: started.uploadId, partNumber, bytes }),
    });
    const next = { ...current, parts: [...current.parts, part] };
    await checkpoint(next);
    return next;
  }, Promise.resolve(started));
  await answeredOrForgotten({
    checkpoint,
    action: () => media.completeUpload({ sha256: file.sha256, uploadId: started.uploadId, parts: progress.parts }),
  });
}

export async function uploadMedia({
  media,
  file,
  limits = DEFAULT_MEDIA_LIMITS,
  resume,
  checkpoint,
  fileSystem,
}: {
  media: MediaTransferPort;
  file: MediaFile;
  limits?: MediaLimits;
  resume: MultipartProgress | null;
  checkpoint: Checkpoint;
  fileSystem: FileSystem;
}): Promise<void> {
  if (file.size <= limits.singleMaxBytes) return uploadSingle({ media, file, fileSystem });
  return uploadMultipart({ media, file, size: file.size, limits, resume, checkpoint, fileSystem });
}
