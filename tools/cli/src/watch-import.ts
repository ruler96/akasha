import type { Environment, Random } from '@akasha/core';
import type { FileSystem } from './file-system-port';
import type { HomeDirectory } from './home-directory-port';
import type { Keychain } from './keychain';
import { writeFile } from 'node:fs/promises';
import { FloorPolicy } from './import-floor';
import { prepareImport, planImport, statePathOf, ImportSourceKind, type VerifyCostEstimator } from './import-command';
import { runPlannedImport } from './planned-import';
import { SILENT_PROGRESS } from './progress';
import type { IdentifiedFile } from './watch-changes';
import { watchPlanLinesOf } from './watch-plan';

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
  homeDirectory,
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
  homeDirectory: HomeDirectory;
  random: Random;
}) {
  const lines = watchPlanLinesOf({ box, files });
  await writeFile(planPath, `${lines.map((line) => JSON.stringify(line)).join(PLAN_LINE_SEPARATOR)}${PLAN_LINE_SEPARATOR}`);
  const preparation = await prepareImport({ path: planPath });
  const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
  const plan = await planImport({ estimateCostUsd, preparation, statePath, dryRun: false, maxVerifyUsd: null });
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
    homeDirectory,
    random,
  });
}
