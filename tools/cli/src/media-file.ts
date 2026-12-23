import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { MEDIA_MULTIPART_MAX_BYTES, OutputTextKey } from '@akasha/core';
import { CommandFailure } from './command-failure';

export const HASH_ALGORITHM = 'sha256';
export const DIGEST_ENCODING = 'hex';

export enum MediaLocationKind {
  File = 'file',
  Memory = 'memory',
}

type MediaLocation = { kind: MediaLocationKind.File; path: string } | { kind: MediaLocationKind.Memory; bytes: Buffer<ArrayBuffer> };

export type MediaFile = { sha256: string; mime: string; size: number; location: MediaLocation };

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

export async function readRange({ file, start, length }: { file: MediaFile; start: number; length: number }): Promise<Buffer<ArrayBuffer>> {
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
