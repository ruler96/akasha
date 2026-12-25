import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_LOCALE, identifiedMimeOf } from '@akasha/core';
import { mediaMimeOf } from '@akasha/media-preparer';
import {
  WATCH_APPLE_DOUBLE_PREFIX,
  WATCH_HIDDEN_FOLDER_PREFIX,
  WATCH_SCAN_CONCURRENCY,
  WATCH_SNIFF_BYTES,
  WATCH_SYSTEM_FILE_NAMES,
} from './constants';
import { mapInBatchesOf } from './watch-batches';
import type { SeenFile, WatchedFile } from './types/watch-changes.types';

const ISO_DATE_LENGTH = 10;

function isSystemFileName({ name }: { name: string }): boolean {
  return WATCH_SYSTEM_FILE_NAMES.includes(name) || name.startsWith(WATCH_APPLE_DOUBLE_PREFIX);
}

function isHiddenFolderName({ name }: { name: string }): boolean {
  return name.startsWith(WATCH_HIDDEN_FOLDER_PREFIX);
}

async function sha256OfFile({ path }: { path: string }): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function sha256Of({
  path,
  previous,
  size,
  modifiedAt,
}: {
  path: string;
  previous: SeenFile | undefined;
  size: number;
  modifiedAt: number;
}): Promise<string> {
  if (previous === undefined) return sha256OfFile({ path });
  const isUnchanged = previous.size === size && previous.modifiedAt === modifiedAt;
  if (!isUnchanged) return sha256OfFile({ path });
  return previous.sha256;
}

async function headOf({ path }: { path: string }): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const head = Buffer.alloc(WATCH_SNIFF_BYTES);
    const { bytesRead } = await handle.read(head, 0, WATCH_SNIFF_BYTES, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function mimeOf({ path }: { path: string }): Promise<string | null> {
  const byName = mediaMimeOf({ name: path });
  if (byName !== null) return byName;
  return identifiedMimeOf({ bytes: await headOf({ path }) });
}

async function watchedFileOf({ path, previous }: { path: string; previous: SeenFile | undefined }): Promise<WatchedFile> {
  const { size, mtime, mtimeMs } = await stat(path);
  return {
    path,
    sha256: await sha256Of({ path, previous, size, modifiedAt: mtimeMs }),
    size,
    mime: await mimeOf({ path }),
    modifiedDate: mtime.toISOString().slice(0, ISO_DATE_LENGTH),
    modifiedAt: mtimeMs,
  };
}

async function filePathsUnder({ directory }: { directory: string }): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const filePaths = entries
    .filter((entry) => entry.isFile() && !isSystemFileName({ name: entry.name }))
    .map((entry) => join(directory, entry.name));
  const subfolders = entries
    .filter((entry) => entry.isDirectory() && !isHiddenFolderName({ name: entry.name }))
    .map((entry) => join(directory, entry.name));
  const subfolderPaths = await mapInBatchesOf({
    items: subfolders,
    batchSize: WATCH_SCAN_CONCURRENCY,
    run: (subfolder) => filePathsUnder({ directory: subfolder }),
  });
  return [...filePaths, ...subfolderPaths.flat()];
}

export async function scanFolderOf({ folder, seen }: { folder: string; seen: Record<string, SeenFile> }): Promise<WatchedFile[]> {
  const paths = await filePathsUnder({ directory: folder });
  const files = await mapInBatchesOf({
    items: paths,
    batchSize: WATCH_SCAN_CONCURRENCY,
    run: (path) => watchedFileOf({ path, previous: seen[path] }),
  });
  return files.sort((first, second) => first.path.localeCompare(second.path, DEFAULT_LOCALE));
}
