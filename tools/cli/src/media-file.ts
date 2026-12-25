import { createHash } from 'node:crypto';
import { DigestAlgorithm, MEDIA_MULTIPART_MAX_BYTES, OutputTextKey, SymlinkPolicy, type FileSystem } from '@akasha/core';
import { CommandFailure } from './command-failure';

export const HASH_ALGORITHM = 'sha256';
export const DIGEST_ENCODING = 'hex';

export enum MediaLocationKind {
  File = 'file',
  Memory = 'memory',
}

type MediaLocation = { kind: MediaLocationKind.File; path: string } | { kind: MediaLocationKind.Memory; bytes: Buffer<ArrayBuffer> };

export type MediaFile = { sha256: string; mime: string; size: number; location: MediaLocation };

export async function describeMediaFile({
  fileSystem,
  path,
  mime,
}: {
  fileSystem: FileSystem;
  path: string;
  mime: string;
}): Promise<MediaFile> {
  const { size } = await fileSystem.statOf({ path });
  if (size > MEDIA_MULTIPART_MAX_BYTES)
    throw new CommandFailure({ key: OutputTextKey.FileTooLarge, values: { path, bytes: MEDIA_MULTIPART_MAX_BYTES } });
  const sha256 = await fileSystem.digestOf({ path, algorithm: DigestAlgorithm.Sha256 });
  return { sha256, mime, size, location: { kind: MediaLocationKind.File, path } };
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

export async function readRange({
  fileSystem,
  file,
  start,
  length,
}: {
  fileSystem: FileSystem;
  file: MediaFile;
  start: number;
  length: number;
}): Promise<Buffer<ArrayBuffer>> {
  const { location } = file;
  if (location.kind === MediaLocationKind.Memory) return location.bytes.subarray(start, start + length);
  const bytes = await fileSystem.readRange({ path: location.path, offset: start, length, symlinkPolicy: SymlinkPolicy.Follow });
  return Buffer.from(bytes);
}
