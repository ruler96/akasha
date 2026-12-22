import { join } from 'node:path';
import { importWatchedFilesOf } from './watch-import';
import { runWatchCycleOf } from './watch-cycle';
import { saveWatchStore, type WatchStore } from './watch-store';

export function addWatchFolderOf({ store, folder, box }: { store: WatchStore; folder: string; box: string }): WatchStore {
  const existing = store.folders.find((watched) => watched.folder === folder);
  if (existing !== undefined && existing.box !== box) throw new Error(`${folder} is already watched into box ${existing.box}`);
  if (existing !== undefined) return store;
  return { ...store, folders: [...store.folders, { folder, box }] };
}

export function watchStatusLinesOf({ store }: { store: WatchStore }): string[] {
  return store.folders.map(({ folder, box }) => {
    const seen = store.seen[folder];
    const seenCount = seen === undefined ? 0 : Object.keys(seen).length;
    return `${folder} -> box ${box}: ${seenCount} files seen`;
  });
}

export async function watchCycleOfAll({
  store,
  storePath,
  planDirectory,
}: {
  store: WatchStore;
  storePath: string;
  planDirectory: string;
}): Promise<WatchStore> {
  let next = store;
  for (const watch of store.folders) {
    const seenOfFolder = next.seen[watch.folder];
    const seen = seenOfFolder === undefined ? {} : seenOfFolder;
    const result = await runWatchCycleOf({
      watch,
      seen,
      importFiles: async ({ box, files }) => {
        await importWatchedFilesOf({ box, files, planPath: join(planDirectory, `${box}.jsonl`) });
      },
    });
    next = { ...next, seen: { ...next.seen, [watch.folder]: result.seen } };
    await saveWatchStore({ path: storePath, store: next });
  }
  return next;
}
