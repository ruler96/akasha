import type { Random } from '@akasha/core';
import { runCommand } from '@akasha/media-preparer';
import { openProcessSession } from './account-commands';
import { processEnvironment } from './node-adapters';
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
  clock,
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
  random: Random;
}): Promise<ImportReport> {
  const { session, fetcher } = await openProcessSession({ clock, random });
  const localPreparer = await localPreparerOf({ run: runCommand, platform: process.platform });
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
    lock: processLockOf({ environment: processEnvironment(), clock, random }),
  });
}
