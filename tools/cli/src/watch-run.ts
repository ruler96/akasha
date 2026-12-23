import type { Random } from '@akasha/core';
import type { Keychain } from './keychain';
import type { SessionEnvironment } from './session';
import type { VerifyCostEstimator } from './import-command';
import { realpathSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SESSION_LOCK_DIRECTORY } from './auth-constants';
import { Command, WATCH_INTERVAL_MILLISECONDS, WATCH_PLAN_DIRECTORY, WATCH_STORE_FILE } from './constants';
import { homeDirectoryOf } from './session-lock';
import { loadWatchStore } from './watch-store';
import { parseWatchCommandLine, WatchAction } from './watch-command';
import { openProcessSession } from './account-commands';
import { pauseFor } from './node-adapters';
import { installLaunchAgentOf, runLaunchctl } from './watch-install';
import { importReportLines } from './import-command';
import { notImportedItemsOf, recordNotImportedOf, unknownBinaryItemsOf, type NotImportedItem } from './watch-not-imported';
import { importWatchedFilesOf } from './watch-import';
import { runWatchCycleOf } from './watch-cycle';
import { saveWatchStore, type WatchStore } from './watch-store';
import { isIdentifiedFile, type WatchedFile } from './watch-changes';

export function addWatchFolderOf({ store, folder, box }: { store: WatchStore; folder: string; box: string }): WatchStore {
  const existing = store.folders.find((watched) => watched.folder === folder);
  if (existing !== undefined && existing.box !== box) throw new Error(`${folder} is already watched into box ${existing.box}`);
  if (existing !== undefined) return store;
  return { ...store, folders: [...store.folders, { folder, box }] };
}

export function watchStatusLinesOf({ store }: { store: WatchStore }): string[] {
  const folderLines = store.folders.map(({ folder, box }) => {
    const seen = store.seen[folder];
    const seenCount = seen === undefined ? 0 : Object.keys(seen).length;
    return `${folder} -> box ${box}: ${seenCount} files seen`;
  });
  if (store.pending.length === 0) return folderLines;
  return [...folderLines, `${store.pending.length} not-imported pending report`];
}

type ImportFiles = (args: { box: string; files: WatchedFile[] }) => Promise<NotImportedItem[]>;
type RecordItems = (args: { items: NotImportedItem[] }) => Promise<void>;
export type WatchCycleOutcome = { store: WatchStore; recordFailure: string | null };

export async function watchCycleOfAll({
  store,
  storePath,
  importFiles,
  recordItems,
}: {
  store: WatchStore;
  storePath: string;
  importFiles: ImportFiles;
  recordItems: RecordItems;
}): Promise<WatchCycleOutcome> {
  let next = store;
  for (const watch of store.folders) {
    const seenOfFolder = next.seen[watch.folder];
    const seen = seenOfFolder === undefined ? {} : seenOfFolder;
    const result = await runWatchCycleOf({ watch, seen, importFiles });
    next = {
      ...next,
      seen: { ...next.seen, [watch.folder]: result.seen },
      pending: [...next.pending, ...result.notImported],
    };
    await saveWatchStore({ path: storePath, store: next });
  }
  return recordPendingOf({ store: next, storePath, recordItems });
}

async function recordPendingOf({
  store,
  storePath,
  recordItems,
}: {
  store: WatchStore;
  storePath: string;
  recordItems: RecordItems;
}): Promise<WatchCycleOutcome> {
  if (store.pending.length === 0) return { store, recordFailure: null };
  try {
    await recordItems({ items: store.pending });
  } catch (error) {
    return {
      store,
      recordFailure: `${store.pending.length} not-imported pending report could not be sent to akasha: ${messageOf({ error })}. It is kept in watch state and retried on the next cycle.`,
    };
  }
  const next = { ...store, pending: [] };
  await saveWatchStore({ path: storePath, store: next });
  return { store: next, recordFailure: null };
}

function messageOf({ error }: { error: unknown }): string {
  return error instanceof Error ? error.message : String(error);
}

export async function watchCycleLoopOf({
  runCycle,
  reportFailure,
}: {
  runCycle: () => Promise<WatchCycleOutcome>;
  reportFailure: (message: string) => void;
}): Promise<void> {
  try {
    const outcome = await runCycle();
    if (outcome.recordFailure !== null) reportFailure(outcome.recordFailure);
  } catch (error) {
    reportFailure(messageOf({ error }));
  }
}

function importFilesOf({
  planDirectory,
  estimateCostUsd,
  clock,
  environment,
  platform,
  keychain,
  random,
}: {
  planDirectory: string;
  estimateCostUsd: VerifyCostEstimator;
  clock: () => number;
  environment: SessionEnvironment;
  platform: string;
  keychain: Keychain;
  random: Random;
}): ImportFiles {
  return async ({ box, files }) => {
    const identifiedFiles = files.filter(isIdentifiedFile);
    const unknownItems = unknownBinaryItemsOf({ box, files: files.filter((file) => !isIdentifiedFile(file)) });
    if (identifiedFiles.length === 0) return unknownItems;
    const report = await importWatchedFilesOf({
      box,
      files: identifiedFiles,
      planPath: join(planDirectory, `${box}.jsonl`),
      estimateCostUsd,
      clock,
      environment,
      platform,
      keychain,
      random,
    });
    process.stdout.write(`${importReportLines({ report }).join('\n')}\n`);
    return [...unknownItems, ...notImportedItemsOf({ box, files: identifiedFiles, outcome: report })];
  };
}

function recordItemsOf({
  clock,
  environment,
  keychain,
  random,
}: {
  clock: () => number;
  environment: SessionEnvironment;
  keychain: Keychain;
  random: Random;
}): RecordItems {
  return async ({ items }) => recordNotImportedOf({ ...(await openProcessSession({ clock, environment, keychain, random })), items });
}

async function watchCycleCommandOf({
  storePath,
  planDirectory,
  estimateCostUsd,
  clock,
  environment,
  platform,
  keychain,
  random,
}: {
  storePath: string;
  planDirectory: string;
  estimateCostUsd: VerifyCostEstimator;
  clock: () => number;
  environment: SessionEnvironment;
  platform: string;
  keychain: Keychain;
  random: Random;
}): Promise<WatchCycleOutcome> {
  const outcome = await watchCycleOfAll({
    store: await loadWatchStore({ path: storePath }),
    storePath,
    importFiles: importFilesOf({ planDirectory, estimateCostUsd, clock, environment, platform, keychain, random }),
    recordItems: recordItemsOf({ clock, environment, keychain, random }),
  });
  process.stdout.write(`watch cycle done for ${outcome.store.folders.length} folders\n`);
  return outcome;
}

function watchPathsOf(): { storePath: string; planDirectory: string } {
  const directory = join(homeDirectoryOf(), ...SESSION_LOCK_DIRECTORY);
  return { storePath: join(directory, WATCH_STORE_FILE), planDirectory: join(directory, WATCH_PLAN_DIRECTORY) };
}

export async function watchCommand({
  argv,
  estimateCostUsd,
  clock,
  environment,
  platform,
  keychain,
  random,
}: {
  argv: string[];
  estimateCostUsd: VerifyCostEstimator;
  clock: () => number;
  environment: SessionEnvironment;
  platform: string;
  keychain: Keychain;
  random: Random;
}): Promise<void> {
  const parsed = parseWatchCommandLine({ argv });
  const { storePath, planDirectory } = watchPathsOf();
  await mkdir(planDirectory, { recursive: true });
  if (parsed.action === WatchAction.Install) return installWatchAgentCommand();
  if (parsed.action === WatchAction.Status) return statusWatchCommand({ storePath });
  if (parsed.action === WatchAction.Add) return addWatchFolderCommand({ storePath, folder: parsed.folder, box: parsed.box });
  const runCycle = () => watchCycleCommandOf({ storePath, planDirectory, estimateCostUsd, clock, environment, platform, keychain, random });
  if (parsed.action === WatchAction.Run && parsed.once) return runOnceCommand({ runCycle });
  return runLoopCommand({ runCycle });
}

async function installWatchAgentCommand(): Promise<void> {
  const invokedPath = process.argv[1];
  if (invokedPath === undefined) throw new Error('cannot find the akasha script path to install the watch agent');
  const scriptPath = realpathSync(invokedPath);
  const userId = process.getuid?.();
  if (userId === undefined) throw new Error('launchctl needs a user id, which this platform does not report');
  const outcome = await installLaunchAgentOf({
    home: homeDirectoryOf(),
    userId,
    programArguments: [process.execPath, scriptPath, Command.Watch, WatchAction.Run],
    runLaunchctl,
  });
  process.stdout.write(`${outcome.steps.join('\n')}\n`);
}

async function statusWatchCommand({ storePath }: { storePath: string }): Promise<void> {
  const store = await loadWatchStore({ path: storePath });
  process.stdout.write(`${watchStatusLinesOf({ store }).join('\n')}\n`);
}

async function addWatchFolderCommand({ storePath, folder, box }: { storePath: string; folder: string; box: string }): Promise<void> {
  const store = addWatchFolderOf({ store: await loadWatchStore({ path: storePath }), folder, box });
  await saveWatchStore({ path: storePath, store });
  process.stdout.write(`watching ${folder} into box ${box}\n`);
}

export async function runOnceCommand({ runCycle }: { runCycle: () => Promise<WatchCycleOutcome> }): Promise<void> {
  const outcome = await runCycle();
  if (outcome.recordFailure !== null) throw new Error(outcome.recordFailure);
}

async function runLoopCommand({ runCycle }: { runCycle: () => Promise<WatchCycleOutcome> }): Promise<void> {
  while (true) {
    await watchCycleLoopOf({
      runCycle,
      reportFailure: (message) => process.stderr.write(`${message}\n`),
    });
    await pauseFor({ milliseconds: WATCH_INTERVAL_MILLISECONDS });
  }
}
