import type { Fetcher, Pause, OAuthClientPort } from '@akasha/core';
import type { NewLocalPreparer } from './types/command-dispatch.types';
import type { SessionLog } from '@akasha/core';
import type { BrainConnector, Environment, Random } from '@akasha/core';
import type { FileSystem, RecordDigestPort } from '@akasha/core';
import type { HomeDirectory } from '@akasha/core';
import type { CommandRunner, Keychain } from '@akasha/core';
import type { VerifyCostEstimator } from './types/import-command.types';
import { join } from 'node:path';
import { SESSION_LOCK_DIRECTORY } from './auth-constants';
import { Command, NEVER_ABORTED_SIGNAL, WATCH_INTERVAL_MILLISECONDS, WATCH_PLAN_DIRECTORY, WATCH_STORE_FILE } from './constants';
import { requiredHomeDirectoryOf } from '@akasha/core';
import { loadWatchStore } from './watch-store';
import { parseWatchCommandLine, WatchAction } from './watch-command';
import { openProcessSession, processLocaleOrFallback } from './account-commands';
import type { SessionLock } from '@akasha/core';
import { installLaunchAgentOf, launchctlOf } from './watch-install';
import { importReportLines } from './import-command';
import { notImportedItemsOf, recordNotImportedOf, unknownBinaryItemsOf } from './watch-not-imported';
import type { NotImportedItem } from './types/watch-not-imported.types';
import { importWatchedFilesOf } from './watch-import';
import { runWatchCycleOf } from './watch-cycle';
import { saveWatchStore } from './watch-store';
import type { WatchState } from './types/watch-store.types';
import { isIdentifiedFile } from './watch-changes';
import type { WatchedFile } from './types/watch-changes.types';
import { outputTemplateOf, OutputTextKey } from '@akasha/core';
import { writeReportOf } from './report-output';
import { CommandFailure, errorTextOf } from './command-failure';
import type { WatchCycleOutcome } from './types/watch-run.types';

export function addWatchFolderOf({ store, folder, box }: { store: WatchState; folder: string; box: string }): WatchState {
  const existing = store.folders.find((watched) => watched.folder === folder);
  if (existing !== undefined && existing.box !== box) {
    throw new CommandFailure({ key: OutputTextKey.WatchAlreadyWatched, values: { folder, box: existing.box } });
  }
  if (existing !== undefined) return store;
  return { ...store, folders: [...store.folders, { folder, box }] };
}

export function watchStatusLinesOf({ store, locale }: { store: WatchState; locale: string }): string[] {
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

export async function watchCycleOfAll({
  fileSystem,
  store,
  storePath,
  importFiles,
  recordItems,
  locale,
}: {
  fileSystem: FileSystem;
  store: WatchState;
  storePath: string;
  importFiles: ImportFiles;
  recordItems: RecordItems;
  locale: string;
}): Promise<WatchCycleOutcome> {
  let next = store;
  for (const watch of store.folders) {
    const seenOfFolder = next.seen[watch.folder];
    const seen = seenOfFolder === undefined ? {} : seenOfFolder;
    const result = await runWatchCycleOf({ fileSystem, watch, seen, importFiles });
    next = {
      ...next,
      seen: { ...next.seen, [watch.folder]: result.seen },
      pending: [...next.pending, ...result.notImported],
    };
    await saveWatchStore({ fileSystem, path: storePath, store: next });
  }
  return recordPendingOf({ fileSystem, store: next, storePath, recordItems, locale });
}

async function recordPendingOf({
  fileSystem,
  store,
  storePath,
  recordItems,
  locale,
}: {
  fileSystem: FileSystem;
  store: WatchState;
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
  await saveWatchStore({ fileSystem, path: storePath, store: next });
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
  clock,
  environment,
  platform,
  keychain,
  fileSystem,
  digest,
  temporaryParent,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  newLocalPreparer,
  oauthClient,
  random,
}: {
  planDirectory: string;
  estimateCostUsd: VerifyCostEstimator;
  locale: string;
  clock: () => number;
  environment: Environment;
  platform: string;
  keychain: Keychain;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
  temporaryParent: string;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  newLocalPreparer: NewLocalPreparer;
  oauthClient: OAuthClientPort;
  random: Random;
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
      clock,
      environment,
      platform,
      keychain,
      fileSystem,
      digest,
      temporaryParent,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      newLocalPreparer,
      oauthClient,
      random,
    });
    writeReportOf({ lines: importReportLines({ report, locale }), locale });
    return [...unknownItems, ...notImportedItemsOf({ box, files: identifiedFiles, outcome: report })];
  };
}

function recordItemsOf({
  locale,
  clock,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
  random,
}: {
  locale: string;
  clock: () => number;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
  random: Random;
}): RecordItems {
  return async ({ items }) =>
    recordNotImportedOf({
      ...(await openProcessSession({
        clock,
        random,
        environment,
        keychain,
        fileSystem,
        homeDirectory,
        connectBrain,
        lock,
        attempts,
        newProviderFetcher,
        oauthClient,
        locale,
      })),
      items,
    });
}

async function watchCycleCommandOf({
  storePath,
  planDirectory,
  estimateCostUsd,
  clock,
  environment,
  platform,
  keychain,
  fileSystem,
  digest,
  temporaryParent,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  newLocalPreparer,
  oauthClient,
  random,
}: {
  storePath: string;
  planDirectory: string;
  estimateCostUsd: VerifyCostEstimator;
  clock: () => number;
  environment: Environment;
  platform: string;
  keychain: Keychain;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
  temporaryParent: string;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  newLocalPreparer: NewLocalPreparer;
  oauthClient: OAuthClientPort;
  random: Random;
}): Promise<WatchCycleOutcome> {
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
  const outcome = await watchCycleOfAll({
    fileSystem,
    store: await loadWatchStore({ fileSystem, path: storePath }),
    storePath,
    importFiles: importFilesOf({
      planDirectory,
      estimateCostUsd,
      locale,
      clock,
      environment,
      platform,
      keychain,
      fileSystem,
      digest,
      temporaryParent,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      newLocalPreparer,
      oauthClient,
      random,
    }),
    recordItems: recordItemsOf({
      locale,
      clock,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      oauthClient,
      random,
    }),
    locale,
  });
  process.stdout.write(
    `${outputTemplateOf({ key: OutputTextKey.WatchCycleDone, locale, values: { folders: outcome.store.folders.length } }).text}\n`,
  );
  return outcome;
}

function watchPathsOf({ homeDirectory }: { homeDirectory: string }): { storePath: string; planDirectory: string } {
  const directory = join(homeDirectory, ...SESSION_LOCK_DIRECTORY);
  return { storePath: join(directory, WATCH_STORE_FILE), planDirectory: join(directory, WATCH_PLAN_DIRECTORY) };
}

export async function watchCommand({
  argv,
  runner,
  pause,
  estimateCostUsd,
  clock,
  environment,
  platform,
  keychain,
  random,
  fileSystem,
  digest,
  temporaryParent,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  newLocalPreparer,
  oauthClient,
}: {
  argv: string[];
  runner: CommandRunner;
  estimateCostUsd: VerifyCostEstimator;
  clock: () => number;
  environment: Environment;
  platform: string;
  keychain: Keychain;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
  temporaryParent: string;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  newLocalPreparer: NewLocalPreparer;
  oauthClient: OAuthClientPort;
  random: Random;
  pause: Pause;
}): Promise<void> {
  const parsed = parseWatchCommandLine({ argv });
  const homePath = requiredHomeDirectoryOf({ homeDirectory });
  const { storePath, planDirectory } = watchPathsOf({ homeDirectory: homePath });
  await fileSystem.makeDirectory({ path: planDirectory, mode: null });
  if (parsed.action === WatchAction.Install)
    return installWatchAgentCommand({
      runner,
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      oauthClient,
    });
  if (parsed.action === WatchAction.Status)
    return statusWatchCommand({
      storePath,
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      oauthClient,
    });
  if (parsed.action === WatchAction.Add)
    return addWatchFolderCommand({
      storePath,
      folder: parsed.folder,
      box: parsed.box,
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      oauthClient,
    });
  const runCycle = () =>
    watchCycleCommandOf({
      storePath,
      planDirectory,
      estimateCostUsd,
      clock,
      environment,
      platform,
      keychain,
      random,
      fileSystem,
      digest,
      temporaryParent,
      homeDirectory,
      connectBrain,
      lock,
      attempts,
      newProviderFetcher,
      newLocalPreparer,
      oauthClient,
    });
  if (parsed.action === WatchAction.Run && parsed.once) return runOnceCommand({ runCycle });
  return runLoopCommand({
    runCycle,
    pause,
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
}

async function installWatchAgentCommand({
  runner,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
}: {
  runner: CommandRunner;
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
}): Promise<void> {
  const invokedPath = process.argv[1];
  if (invokedPath === undefined) throw new CommandFailure({ key: OutputTextKey.WatchScriptPathMissing, values: {} });
  const scriptPath = await fileSystem.realPathOf({ path: invokedPath });
  const userId = process.getuid?.();
  if (userId === undefined) throw new CommandFailure({ key: OutputTextKey.WatchUserIdMissing, values: {} });
  const outcome = await installLaunchAgentOf({
    fileSystem,
    home: requiredHomeDirectoryOf({ homeDirectory }),
    userId,
    programArguments: [process.execPath, scriptPath, Command.Watch, WatchAction.Run],
    runLaunchctl: launchctlOf({ run: runner }),
    locale: (
      await processLocaleOrFallback({
        clock,
        random,
        environment,
        keychain,
        fileSystem,
        homeDirectory,
        connectBrain,
        lock,
        attempts,
        newProviderFetcher,
        oauthClient,
      })
    ).locale,
  });
  process.stdout.write(`${outcome.steps.join('\n')}\n`);
}

async function statusWatchCommand({
  storePath,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
}: {
  storePath: string;
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
}): Promise<void> {
  const store = await loadWatchStore({ fileSystem, path: storePath });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
  writeReportOf({ lines: watchStatusLinesOf({ store, locale }), locale });
}

async function addWatchFolderCommand({
  storePath,
  folder,
  box,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
}: {
  storePath: string;
  folder: string;
  box: string;
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
}): Promise<void> {
  const store = addWatchFolderOf({ store: await loadWatchStore({ fileSystem, path: storePath }), folder, box });
  await saveWatchStore({ fileSystem, path: storePath, store });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
  process.stdout.write(`${outputTemplateOf({ key: OutputTextKey.WatchAdded, locale, values: { folder, box } }).text}\n`);
}

export async function runOnceCommand({ runCycle }: { runCycle: () => Promise<WatchCycleOutcome> }): Promise<void> {
  const outcome = await runCycle();
  if (outcome.recordFailure !== null) throw new Error(outcome.recordFailure);
}

async function runLoopCommand({
  runCycle,
  pause,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
}: {
  runCycle: () => Promise<WatchCycleOutcome>;
  pause: Pause;
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
}): Promise<void> {
  while (true) {
    await watchCycleLoopOf({
      runCycle,
      reportFailure: (message) => process.stderr.write(`${message}\n`),
      locale: (
        await processLocaleOrFallback({
          clock,
          random,
          environment,
          keychain,
          fileSystem,
          homeDirectory,
          connectBrain,
          lock,
          attempts,
          newProviderFetcher,
          oauthClient,
        })
      ).locale,
    });
    await pause({ milliseconds: WATCH_INTERVAL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
  }
}
