import type { Fetcher, OAuthClientPort } from '@akasha/core';
import type { NewLocalPreparer } from './types/command-dispatch.types';
import type { SessionLog } from '@akasha/core';
import type { BrainConnector, Environment, Random } from '@akasha/core';
import { SymlinkPolicy, WriteDisposition, type FileSystem, type RecordDigestPort, FILE_MODE } from '@akasha/core';
import type { SessionLock } from '@akasha/core';
import type { RequiredHomeDirectory } from '@akasha/core';
import type { Keychain } from '@akasha/core';
import { FloorPolicy } from './import-floor';
import { prepareImport, planImport, statePathOf, ImportSourceKind } from './import-command';
import { runPlannedImport } from './planned-import';
import { SILENT_PROGRESS } from './progress';

import { watchPlanLinesOf } from './watch-plan';
import type { VerifyCostEstimator } from './types/import-command.types';
import type { IdentifiedFile } from './types/watch-changes.types';

const PLAN_LINE_SEPARATOR = '\n';

export async function importWatchedFilesOf({
  box,
  files,
  planPath,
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
  box: string;
  files: IdentifiedFile[];
  planPath: string;
  estimateCostUsd: VerifyCostEstimator;
  locale: string;
  clock: () => number;
  environment: Environment;
  platform: string;
  keychain: Keychain;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
  temporaryParent: string;
  homeDirectory: RequiredHomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  newLocalPreparer: NewLocalPreparer;
  oauthClient: OAuthClientPort;
  random: Random;
}) {
  const lines = watchPlanLinesOf({ box, files });
  await fileSystem.writeText({
    path: planPath,
    text: `${lines.map((line) => JSON.stringify(line)).join(PLAN_LINE_SEPARATOR)}${PLAN_LINE_SEPARATOR}`,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  const preparation = await prepareImport({ path: planPath, fileSystem, digest });
  const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
  const plan = await planImport({ estimateCostUsd, preparation, statePath, dryRun: false, maxVerifyUsd: null, fileSystem });
  return runPlannedImport({
    preparation,
    plan,
    statePath,
    boxes: [],
    floorPolicy: FloorPolicy.Suggested,
    prepareLocally: false,
    progress: SILENT_PROGRESS,
    locale,
    clock,
    environment,
    platform,
    keychain,
    fileSystem,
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
}
