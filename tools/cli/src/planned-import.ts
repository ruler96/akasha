import type { Random } from '@akasha/core';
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
import { processLockOf, type SessionEnvironment } from './session';

export async function runPlannedImport({
  preparation,
  plan,
  statePath,
  boxes,
  floorPolicy,
  prepareLocally,
  progress,
  clock,
  environment,
  platform,
  keychain,
  random,
}: {
  preparation: Preparation;
  plan: ImportPlan;
  statePath: string;
  boxes: BoxDefinition[];
  floorPolicy: FloorPolicy;
  prepareLocally: boolean;
  progress: ProgressReporter;
  clock: () => number;
  environment: SessionEnvironment;
  platform: string;
  keychain: Keychain;
  random: Random;
}): Promise<ImportReport> {
  const { session, fetcher } = await openProcessSession({ clock, environment, keychain, random });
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
    lock: processLockOf({ environment, clock, random }),
  });
}
