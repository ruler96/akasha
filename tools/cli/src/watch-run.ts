import type { VerifyCostEstimator } from './import-command';
import { realpathSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SESSION_LOCK_DIRECTORY } from './auth-constants';
import { Command, WATCH_INTERVAL_MILLISECONDS, WATCH_PLAN_DIRECTORY, WATCH_STORE_FILE } from './constants';
import { homeDirectoryOf } from './session-lock';
import { loadWatchStore } from './watch-store';
import { parseWatchCommandLine, WatchAction } from './watch-command';
import { openProcessSession, processLocaleOrFallback } from './account-commands';
import { pauseFor } from './node-adapters';
import { installLaunchAgentOf, runLaunchctl } from './watch-install';
import { importReportLines } from './import-command';
import { notImportedItemsOf, recordNotImportedOf, unknownBinaryItemsOf, type NotImportedItem } from './watch-not-imported';
import { importWatchedFilesOf } from './watch-import';
import { runWatchCycleOf } from './watch-cycle';
import { saveWatchStore, type WatchStore } from './watch-store';
import { isIdentifiedFile, type WatchedFile } from './watch-changes';
import { outputTemplateOf, OutputTextKey } from '@akasha/core';
import { writeReportOf } from './report-output';
import { CommandFailure, errorTextOf } from './command-failure';

export function addWatchFolderOf({ store, folder, box }: { store: WatchStore; folder: string; box: string }): WatchStore {
  const existing = store.folders.find((watched) => watched.folder === folder);
  if (existing !== undefined && existing.box !== box) {
    throw new CommandFailure({ key: OutputTextKey.WatchAlreadyWatched, values: { folder, box: existing.box } });
  }
  if (existing !== undefined) return store;
  return { ...store, folders: [...store.folders, { folder, box }] };
}

export function watchStatusLinesOf({ store, locale }: { store: WatchStore; locale: string }): string[] {
  const folderLines = store.folders.map(({ folder, box }) => {
    const seen = store.seen[folder];
    const seenCount = seen === undefined ? 0 : Object.keys(seen).length;
    return outputTemplateOf({ key: OutputTextKey.WatchFolderSeen, locale, values: { folder, box, seen: seenCount } }).text;
  });
  if (store.pending.length === 0) return folderLines;
  return [...folderLines, outputTemplateOf({ key: OutputTextKey.WatchPending, locale, values: { pending: store.pending.length } }).text];
}

type ImportFiles = (args: { box: string; files: WatchedFile[] }) => Promise<NotImportedItem[]>;
type RecordItems = (args: { items: NotImportedItem[] }) => Promise<void>;
export type WatchCycleOutcome = { store: WatchStore; recordFailure: string | null };

export async function watchCycleOfAll({
  store,
  storePath,
  importFiles,
  recordItems,
  locale,
}: {
  store: WatchStore;
  storePath: string;
  importFiles: ImportFiles;
  recordItems: RecordItems;
  locale: string;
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
  return recordPendingOf({ store: next, storePath, recordItems, locale });
}

async function recordPendingOf({
  store,
  storePath,
  recordItems,
  locale,
}: {
  store: WatchStore;
  storePath: string;
  recordItems: RecordItems;
  locale: string;
}): Promise<WatchCycleOutcome> {
  if (store.pending.length === 0) return { store, recordFailure: null };
  try {
    await recordItems({ items: store.pending });
  } catch (error) {
    return {
      store,
      recordFailure: outputTemplateOf({
        key: OutputTextKey.WatchRecordFailed,
        locale,
        values: { pending: store.pending.length, reason: errorTextOf({ error, locale }) },
      }).text,
    };
  }
  const next = { ...store, pending: [] };
  await saveWatchStore({ path: storePath, store: next });
  return { store: next, recordFailure: null };
}

export async function watchCycleLoopOf({
  runCycle,
  reportFailure,
  locale,
}: {
  runCycle: () => Promise<WatchCycleOutcome>;
  reportFailure: (message: string) => void;
  locale: string;
}): Promise<void> {
  try {
    const outcome = await runCycle();
    if (outcome.recordFailure !== null) reportFailure(outcome.recordFailure);
  } catch (error) {
    reportFailure(errorTextOf({ error, locale }));
  }
}

function importFilesOf({
  planDirectory,
  estimateCostUsd,
  locale,
}: {
  planDirectory: string;
  estimateCostUsd: VerifyCostEstimator;
  locale: string;
}): ImportFiles {
  return async ({ box, files }) => {
    const identifiedFiles = files.filter(isIdentifiedFile);
    const unknownItems = unknownBinaryItemsOf({ box, files: files.filter((file) => !isIdentifiedFile(file)), locale });
    if (identifiedFiles.length === 0) return unknownItems;
    const report = await importWatchedFilesOf({
      box,
      files: identifiedFiles,
      planPath: join(planDirectory, `${box}.jsonl`),
      estimateCostUsd,
      locale,
    });
    writeReportOf({ lines: importReportLines({ report, locale }), locale });
    return [...unknownItems, ...notImportedItemsOf({ box, files: identifiedFiles, outcome: report })];
  };
}

function recordItemsOf({ locale }: { locale: string }): RecordItems {
  return async ({ items }) => recordNotImportedOf({ ...(await openProcessSession({ locale })), items });
}

async function watchCycleCommandOf({
  storePath,
  planDirectory,
  estimateCostUsd,
}: {
  storePath: string;
  planDirectory: string;
  estimateCostUsd: VerifyCostEstimator;
}): Promise<WatchCycleOutcome> {
  const { locale } = await processLocaleOrFallback();
  const outcome = await watchCycleOfAll({
    store: await loadWatchStore({ path: storePath }),
    storePath,
    importFiles: importFilesOf({ planDirectory, estimateCostUsd, locale }),
    recordItems: recordItemsOf({ locale }),
    locale,
  });
  process.stdout.write(
    `${outputTemplateOf({ key: OutputTextKey.WatchCycleDone, locale, values: { folders: outcome.store.folders.length } }).text}\n`,
  );
  return outcome;
}

function watchPathsOf(): { storePath: string; planDirectory: string } {
  const directory = join(homeDirectoryOf(), ...SESSION_LOCK_DIRECTORY);
  return { storePath: join(directory, WATCH_STORE_FILE), planDirectory: join(directory, WATCH_PLAN_DIRECTORY) };
}

export async function watchCommand({ argv, estimateCostUsd }: { argv: string[]; estimateCostUsd: VerifyCostEstimator }): Promise<void> {
  const parsed = parseWatchCommandLine({ argv });
  const { storePath, planDirectory } = watchPathsOf();
  await mkdir(planDirectory, { recursive: true });
  if (parsed.action === WatchAction.Install) {
    const invokedPath = process.argv[1];
    if (invokedPath === undefined) throw new CommandFailure({ key: OutputTextKey.WatchScriptPathMissing, values: {} });
    const scriptPath = realpathSync(invokedPath);
    const userId = process.getuid?.();
    if (userId === undefined) throw new CommandFailure({ key: OutputTextKey.WatchUserIdMissing, values: {} });
    const outcome = await installLaunchAgentOf({
      home: homeDirectoryOf(),
      userId,
      programArguments: [process.execPath, scriptPath, Command.Watch, WatchAction.Run],
      runLaunchctl,
      locale: (await processLocaleOrFallback()).locale,
    });
    process.stdout.write(`${outcome.steps.join('\n')}\n`);
    return;
  }
  if (parsed.action === WatchAction.Status) {
    const store = await loadWatchStore({ path: storePath });
    const { locale } = await processLocaleOrFallback();
    writeReportOf({ lines: watchStatusLinesOf({ store, locale }), locale });
    return;
  }
  if (parsed.action === WatchAction.Add) {
    const store = addWatchFolderOf({ store: await loadWatchStore({ path: storePath }), folder: parsed.folder, box: parsed.box });
    await saveWatchStore({ path: storePath, store });
    const { locale } = await processLocaleOrFallback();
    process.stdout.write(
      `${outputTemplateOf({ key: OutputTextKey.WatchAdded, locale, values: { folder: parsed.folder, box: parsed.box } }).text}\n`,
    );
    return;
  }
  if (parsed.action === WatchAction.Run && parsed.once) {
    const outcome = await watchCycleCommandOf({ storePath, planDirectory, estimateCostUsd });
    if (outcome.recordFailure !== null) throw new Error(outcome.recordFailure);
    return;
  }
  while (true) {
    await watchCycleLoopOf({
      runCycle: () => watchCycleCommandOf({ storePath, planDirectory, estimateCostUsd }),
      reportFailure: (message) => process.stderr.write(`${message}\n`),
      locale: (await processLocaleOrFallback()).locale,
    });
    await pauseFor({ milliseconds: WATCH_INTERVAL_MILLISECONDS });
  }
}
