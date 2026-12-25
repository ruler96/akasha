import type { Environment, Random } from '@akasha/core';
import type { FileSystem } from '@akasha/core';
import type { HomeDirectory } from '@akasha/core';
import type { Keychain } from './keychain';
import { runCommand } from '@akasha/media-preparer';
import { openProcessSession } from './account-commands';
import { type BoxDefinition } from './import-boxes';
import { FloorPolicy } from './import-floor';
import { preparerOf, type ImportPlan, runImport } from './import-command';
import type { ImportReport } from './import-command';
import type { Preparation } from './import-plan';
import { localPreparerOf } from './local-preparer';
import { type ProgressReporter } from './progress';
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
  temporaryParent: string;
}): Promise<ImportReport> {
  const { session, fetcher } = await openProcessSession({ clock, random, environment, keychain, fileSystem, homeDirectory, locale });
  const localPreparer = await localPreparerOf({ run: runCommand, platform });
  const preparer = await preparerOf({ session, fetcher, prepareLocally, localPreparer });
  return runImport({
    session,
    fetcher,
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
