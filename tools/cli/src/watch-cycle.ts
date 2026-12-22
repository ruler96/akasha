import { changedFilesOf, removedPathsOf, type WatchedFile } from './watch-changes';
import type { NotImportedItem } from './watch-not-imported';
import { scanFolderOf } from './watch-scan';

export type WatchFolder = { folder: string; box: string };

export type WatchCycleResult = { seen: Record<string, string>; removed: string[]; notImported: NotImportedItem[] };

export async function runWatchCycleOf({
  watch,
  seen,
  importFiles,
}: {
  watch: WatchFolder;
  seen: Record<string, string>;
  importFiles: (args: { box: string; files: WatchedFile[] }) => Promise<NotImportedItem[]>;
}): Promise<WatchCycleResult> {
  const current = await scanFolderOf({ folder: watch.folder });
  const changed = changedFilesOf({ seen, current });
  const notImported = changed.length > 0 ? await importFiles({ box: watch.box, files: changed }) : [];
  return {
    seen: Object.fromEntries(current.map(({ path, sha256 }) => [path, sha256])),
    removed: removedPathsOf({ seen, current }),
    notImported,
  };
}
