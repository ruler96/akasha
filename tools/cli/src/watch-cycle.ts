import type { FileSystem } from '@akasha/core';
import { changedFilesOf, removedPathsOf, seenFileOf } from './watch-changes';
import type { SeenFile, WatchedFile } from './types/watch-changes.types';
import type { NotImportedItem } from './types/watch-not-imported.types';
import { scanFolderOf } from './watch-scan';
import type { WatchFolder, WatchCycleResult } from './types/watch-cycle.types';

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
