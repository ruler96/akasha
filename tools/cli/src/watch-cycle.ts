import { changedFilesOf, removedPathsOf, seenFileOf } from './watch-changes';

import { scanFolderOf } from './watch-scan';
import type { SeenFile, WatchedFile } from './types/watch-changes.types';
import type { NotImportedItem } from './types/watch-not-imported.types';
import type { WatchFolder, WatchCycleResult } from './types/watch-cycle.types';

export async function runWatchCycleOf({
  watch,
  seen,
  importFiles,
}: {
  watch: WatchFolder;
  seen: Record<string, SeenFile>;
  importFiles: (args: { box: string; files: WatchedFile[] }) => Promise<NotImportedItem[]>;
}): Promise<WatchCycleResult> {
  const current = await scanFolderOf({ folder: watch.folder, seen });
  const changed = changedFilesOf({ seen, current });
  const notImported = changed.length > 0 ? await importFiles({ box: watch.box, files: changed }) : [];
  return {
    seen: Object.fromEntries(current.map((file) => [file.path, seenFileOf({ file })])),
    removed: removedPathsOf({ seen, current }),
    notImported,
  };
}
