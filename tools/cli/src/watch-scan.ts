import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { WatchedFile } from './watch-changes';

const UNKNOWN_MIME = 'application/octet-stream';
const MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

function declaredMimeOf({ path }: { path: string }): string {
  const extension = extname(path).toLowerCase();
  if (!(extension in MIME_BY_EXTENSION)) return UNKNOWN_MIME;
  return MIME_BY_EXTENSION[extension];
}

async function watchedFileOf({ path }: { path: string }): Promise<WatchedFile> {
  const bytes = await readFile(path);
  return {
    path,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
    mime: declaredMimeOf({ path }),
  };
}

export async function scanFolderOf({ folder }: { folder: string }): Promise<WatchedFile[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const filePaths = entries.filter((entry) => entry.isFile()).map((entry) => join(folder, entry.name));
  const files = await Promise.all(filePaths.map((path) => watchedFileOf({ path })));
  return files.sort((first, second) => first.path.localeCompare(second.path));
}
