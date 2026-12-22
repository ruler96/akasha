import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SESSION_LOCK_DIRECTORY } from './auth-constants';
import { WATCH_INTERVAL_MILLISECONDS, WATCH_PLAN_DIRECTORY, WATCH_STORE_FILE } from './constants';
import { homeDirectoryOf } from './session-lock';
import { loadWatchStore } from './watch-store';
import { parseWatchCommandLine, WatchAction } from './watch-command';
import { openProcessSession } from './account-commands';
import { importReportLines } from './import-command';
import { notImportedItemsOf, recordNotImportedOf } from './watch-not-imported';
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
        const report = await importWatchedFilesOf({ box, files, planPath: join(planDirectory, `${box}.jsonl`) });
        process.stdout.write(`${importReportLines({ report }).join('\n')}\n`);
        const items = notImportedItemsOf({ box, files, outcome: report });
        if (items.length > 0) await recordNotImportedOf({ ...(await openProcessSession()), items });
      },
    });
    next = { ...next, seen: { ...next.seen, [watch.folder]: result.seen } };
    await saveWatchStore({ path: storePath, store: next });
  }
  return next;
}

function watchPathsOf(): { storePath: string; planDirectory: string } {
  const directory = join(homeDirectoryOf(), ...SESSION_LOCK_DIRECTORY);
  return { storePath: join(directory, WATCH_STORE_FILE), planDirectory: join(directory, WATCH_PLAN_DIRECTORY) };
}

export async function watchCommand({ argv }: { argv: string[] }): Promise<void> {
  const parsed = parseWatchCommandLine({ argv });
  const { storePath, planDirectory } = watchPathsOf();
  await mkdir(planDirectory, { recursive: true });
  if (parsed.action === WatchAction.Status) {
    const store = await loadWatchStore({ path: storePath });
    process.stdout.write(`${watchStatusLinesOf({ store }).join('\n')}\n`);
    return;
  }
  if (parsed.action === WatchAction.Add) {
    const store = addWatchFolderOf({ store: await loadWatchStore({ path: storePath }), folder: parsed.folder, box: parsed.box });
    await saveWatchStore({ path: storePath, store });
    process.stdout.write(`watching ${parsed.folder} into box ${parsed.box}\n`);
    return;
  }
  while (true) {
    const store = await watchCycleOfAll({ store: await loadWatchStore({ path: storePath }), storePath, planDirectory });
    process.stdout.write(`watch cycle done for ${store.folders.length} folders\n`);
    await new Promise((resolveDelay) => setTimeout(resolveDelay, WATCH_INTERVAL_MILLISECONDS));
  }
}
