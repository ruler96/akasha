import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaMimeOf } from '@akasha/media-preparer';
import type { WatchedFile } from './watch-changes';

const UNKNOWN_MIME = 'application/octet-stream';
const ISO_DATE_LENGTH = 10;
function declaredMimeOf({ path }: { path: string }): string {
  const mime = mediaMimeOf({ name: path });
  if (mime === null) return UNKNOWN_MIME;
  return mime;
}

async function watchedFileOf({ path }: { path: string }): Promise<WatchedFile> {
  const bytes = await readFile(path);
  const { mtime } = await stat(path);
  return {
    path,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
    mime: declaredMimeOf({ path }),
    modifiedDate: mtime.toISOString().slice(0, ISO_DATE_LENGTH),
  };
}

export async function scanFolderOf({ folder }: { folder: string }): Promise<WatchedFile[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const filePaths = entries.filter((entry) => entry.isFile()).map((entry) => join(folder, entry.name));
  const files = await Promise.all(filePaths.map((path) => watchedFileOf({ path })));
  return files.sort((first, second) => first.path.localeCompare(second.path));
}
