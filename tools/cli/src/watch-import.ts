import type { BrainConnector, Environment, Random } from '@akasha/core';
import { SymlinkPolicy, WriteDisposition, type FileSystem, type RecordDigestPort, FILE_MODE } from '@akasha/core';
import type { HomeDirectory } from '@akasha/core';
import type { Keychain } from './types/keychain.types';
import { FloorPolicy } from './import-floor';
import { prepareImport, planImport, statePathOf, ImportSourceKind } from './import-command';
import type { VerifyCostEstimator } from './types/import-command.types';
import { runPlannedImport } from './planned-import';
import { SILENT_PROGRESS } from './progress';
import type { IdentifiedFile } from './types/watch-changes.types';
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
  digest,
  temporaryParent,
  homeDirectory,
  connectBrain,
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
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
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
    random,
  });
}
