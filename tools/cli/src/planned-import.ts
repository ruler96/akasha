import type { ArchiveReader, CommandRunner, Environment, Random } from '@akasha/core';
import type { Keychain } from './keychain';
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
  runner,
  readArchive,
  random,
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
  runner: CommandRunner;
  readArchive: ArchiveReader;
  random: Random;
}): Promise<ImportReport> {
  const { session, fetcher } = await openProcessSession({ clock, random, environment, keychain, locale });
  const localPreparer = await localPreparerOf({ run: runner, platform, readArchive });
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
    lock: processLockOf({ environment, clock, random }),
  });
}
