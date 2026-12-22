import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { identifiedMimeOf } from '@akasha/core';
import { mediaMimeOf } from '@akasha/media-preparer';
import { WATCH_APPLE_DOUBLE_PREFIX, WATCH_SNIFF_BYTES, WATCH_SYSTEM_FILE_NAMES } from './constants';
import type { WatchedFile } from './watch-changes';

const ISO_DATE_LENGTH = 10;

function isSystemFileName({ name }: { name: string }): boolean {
  return WATCH_SYSTEM_FILE_NAMES.includes(name) || name.startsWith(WATCH_APPLE_DOUBLE_PREFIX);
}

async function sha256Of({ path }: { path: string }): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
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

async function watchedFileOf({ path }: { path: string }): Promise<WatchedFile> {
  const { size, mtime } = await stat(path);
  return {
    path,
    sha256: await sha256Of({ path }),
    size,
    mime: await mimeOf({ path }),
    modifiedDate: mtime.toISOString().slice(0, ISO_DATE_LENGTH),
  };
}

async function filePathsUnder({ directory }: { directory: string }): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const filePaths = entries
    .filter((entry) => entry.isFile() && !isSystemFileName({ name: entry.name }))
    .map((entry) => join(directory, entry.name));
  const subfolderPaths = await Promise.all(
    entries.filter((entry) => entry.isDirectory()).map((entry) => filePathsUnder({ directory: join(directory, entry.name) })),
  );
  return [...filePaths, ...subfolderPaths.flat()];
}

export async function scanFolderOf({ folder }: { folder: string }): Promise<WatchedFile[]> {
  const paths = await filePathsUnder({ directory: folder });
  const files = await Promise.all(paths.map((path) => watchedFileOf({ path })));
  return files.sort((first, second) => first.path.localeCompare(second.path));
}
