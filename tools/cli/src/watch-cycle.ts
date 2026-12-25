import { changedFilesOf, removedPathsOf, seenFileOf, type SeenFile, type WatchedFile } from './watch-changes';
import type { NotImportedItem } from './watch-not-imported';
import { scanFolderOf } from './watch-scan';
import type { FileSystem } from '@akasha/core';

export type WatchFolder = { folder: string; box: string };

export type WatchCycleResult = { seen: Record<string, SeenFile>; removed: string[]; notImported: NotImportedItem[] };

export async function runWatchCycleOf({
  fileSystem,
  watch,
  seen,
  importFiles,
}: {
  fileSystem: FileSystem;
  watch: WatchFolder;
  seen: Record<string, SeenFile>;
  importFiles: (args: { box: string; files: WatchedFile[] }) => Promise<NotImportedItem[]>;
}): Promise<WatchCycleResult> {
  const current = await scanFolderOf({ fileSystem, folder: watch.folder, seen });
  const changed = changedFilesOf({ seen, current });
  const notImported = changed.length > 0 ? await importFiles({ box: watch.box, files: changed }) : [];
  return {
    seen: Object.fromEntries(current.map((file) => [file.path, seenFileOf({ file })])),
    removed: removedPathsOf({ seen, current }),
    notImported,
  };
}
