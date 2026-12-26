import type { Fetcher, OAuthClientPort } from '@akasha/core';
import type { NewLocalPreparer } from './types/command-dispatch.types';
import type { SessionLog } from '@akasha/core';
import type { BrainConnector, Environment, Random } from '@akasha/core';
import type { FileSystem } from '@akasha/core';
import type { RequiredHomeDirectory } from '@akasha/core';
import type { Keychain } from '@akasha/core';
import { openProcessSession } from './account-commands';
import type { BoxDefinition } from './types/import-boxes.types';
import { FloorPolicy } from './import-floor';
import { preparerOf, runImport } from './import-command';

import { Platform } from './auth-constants';

import { environmentLockOf } from './session';
import type { SessionLock } from '@akasha/core';
import type { ImportPlan, ImportReport } from './types/import-command.types';
import type { Preparation } from './types/import-plan.types';
import type { ProgressReporter } from './types/progress.types';

export async function runPlannedImport({
  preparation,
  plan,
  statePath,
  boxes,
  floorPolicy,
  prepareLocally,
  progress,
  locale,
  clock,
  environment,
  platform,
  keychain,
  fileSystem,
  homeDirectory,
  random,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  newLocalPreparer,
  oauthClient,
  temporaryParent,
}: {
  preparation: Preparation;
  plan: ImportPlan;
  statePath: string;
  boxes: BoxDefinition[];
  floorPolicy: FloorPolicy;
  prepareLocally: boolean;
  progress: ProgressReporter;
  locale: string;
  clock: () => number;
  environment: Environment;
  platform: string;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: RequiredHomeDirectory;
  random: Random;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  newLocalPreparer: NewLocalPreparer;
  oauthClient: OAuthClientPort;
  temporaryParent: string;
}): Promise<ImportReport> {
  const { session, fetcher, brain } = await openProcessSession({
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
  });
  const localPreparer = await newLocalPreparer({ prefersSips: platform === Platform.Macos });
  const preparer = await preparerOf({ brain, prepareLocally, localPreparer });
  return runImport({
    brain,
    preparation,
    plan,
    statePath,
    boxes,
    floorPolicy,
    preparer,
    progress,
    fileSystem,
    lock: environmentLockOf({ environment, processLock: lock }),
    temporaryParent,
  });
}
