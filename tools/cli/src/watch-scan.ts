import {
  DEFAULT_LOCALE,
  DigestAlgorithm,
  FileEntryKind,
  identifiedMimeOf,
  mediaMimeOf,
  SymlinkPolicy,
  type FileSystem,
} from '@akasha/core';
import { extname, join } from 'node:path';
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

async function sha256Of({
  fileSystem,
  path,
  previous,
  size,
  modifiedAt,
}: {
  fileSystem: FileSystem;
  path: string;
  previous: SeenFile | undefined;
  size: number;
  modifiedAt: number;
}): Promise<string> {
  if (previous === undefined) return fileSystem.digestOf({ path, algorithm: DigestAlgorithm.Sha256 });
  const isUnchanged = previous.size === size && previous.modifiedAt === modifiedAt;
  if (!isUnchanged) return fileSystem.digestOf({ path, algorithm: DigestAlgorithm.Sha256 });
  return previous.sha256;
}

async function mimeOf({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<string | null> {
  const byName = mediaMimeOf({ extension: extname(path) });
  if (byName !== null) return byName;
  const head = await fileSystem.readRange({ path, offset: 0, length: WATCH_SNIFF_BYTES, symlinkPolicy: SymlinkPolicy.Follow });
  return identifiedMimeOf({ bytes: head });
}

async function watchedFileOf({
  fileSystem,
  path,
  previous,
}: {
  fileSystem: FileSystem;
  path: string;
  previous: SeenFile | undefined;
}): Promise<WatchedFile> {
  const { size, modifiedMilliseconds } = await fileSystem.statOf({ path });
  return {
    path,
    sha256: await sha256Of({ fileSystem, path, previous, size, modifiedAt: modifiedMilliseconds }),
    size,
    mime: await mimeOf({ fileSystem, path }),
    modifiedDate: new Date(modifiedMilliseconds).toISOString().slice(0, ISO_DATE_LENGTH),
    modifiedAt: modifiedMilliseconds,
  };
}

async function filePathsUnder({ fileSystem, directory }: { fileSystem: FileSystem; directory: string }): Promise<string[]> {
  const entries = await fileSystem.entriesOf({ path: directory });
  const filePaths = entries
    .filter((entry) => entry.kind === FileEntryKind.File && !isSystemFileName({ name: entry.name }))
    .map((entry) => join(directory, entry.name));
  const subfolders = entries
    .filter((entry) => entry.kind === FileEntryKind.Directory && !isHiddenFolderName({ name: entry.name }))
    .map((entry) => join(directory, entry.name));
  const subfolderPaths = await mapInBatchesOf({
    items: subfolders,
    batchSize: WATCH_SCAN_CONCURRENCY,
    run: (subfolder) => filePathsUnder({ fileSystem, directory: subfolder }),
  });
  return [...filePaths, ...subfolderPaths.flat()];
}

export async function scanFolderOf({
  fileSystem,
  folder,
  seen,
}: {
  fileSystem: FileSystem;
  folder: string;
  seen: Record<string, SeenFile>;
}): Promise<WatchedFile[]> {
  const paths = await filePathsUnder({ fileSystem, directory: folder });
  const files = await mapInBatchesOf({
    items: paths,
    batchSize: WATCH_SCAN_CONCURRENCY,
    run: (path) => watchedFileOf({ fileSystem, path, previous: seen[path] }),
  });
  return files.sort((first, second) => first.path.localeCompare(second.path, DEFAULT_LOCALE));
}
