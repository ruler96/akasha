import type { BrainConnector, Environment, Random } from '@akasha/core';
import type { FileSystem } from '@akasha/core';
import type { HomeDirectory } from '@akasha/core';
import type { Keychain } from './types/keychain.types';
import { runCommand } from '@akasha/media-preparer';
import { openProcessSession } from './account-commands';
import type { BoxDefinition } from './types/import-boxes.types';
import { FloorPolicy } from './import-floor';
import { preparerOf, runImport } from './import-command';
import type { ImportPlan } from './types/import-command.types';
import type { ImportReport } from './types/import-command.types';
import type { Preparation } from './types/import-plan.types';
import { localPreparerOf } from './local-preparer';
import type { ProgressReporter } from './types/progress.types';
import { processLockOf } from './session';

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
  homeDirectory: HomeDirectory;
  random: Random;
  connectBrain: BrainConnector;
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
    locale,
  });
  const localPreparer = await localPreparerOf({ run: runCommand, platform });
  const preparer = await preparerOf({ brain, prepareLocally, localPreparer });
  return runImport({
    session,
    fetcher,
    brain,
    preparation,
    plan,
    statePath,
    boxes,
    floorPolicy,
    preparer,
    progress,
    fileSystem,
    lock: processLockOf({ environment, clock, random, fileSystem, homeDirectory }),
    temporaryParent,
  });
}
