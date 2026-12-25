import {
  outputTemplateOf,
  OutputTextKey,
  type BrainConnector,
  type Environment,
  type FileSystem,
  type HomeDirectory,
  type Pause,
  type Random,
  type RecordDigestPort,
  type Repeat,
} from '@akasha/core';
import type { Keychain } from './types/keychain.types';
import type { StartCallbackServer } from './types/callback-server.types';
import type { VerifyCostEstimator } from './types/import-command.types';
import type { RestoreReport } from './types/restore-command.types';
import { loginCommand, logoutCommand, openProcessSession, processLocaleOrFallback, setupCommand, whoamiCommand } from './account-commands';
import { Command, FAILURE_EXIT_CODE, RETRY_FAILED_FLAG, VERSION_FLAG } from './constants';
import { runWithProgress } from './progress';
import { readBoxDefinitions } from './import-boxes';
import { runPlannedImport } from './planned-import';
import { processLockOf } from './session';
import { parseCommandLine, runExport } from './export-command';
import { watchCommand } from './watch-run';
import { ImportSourceKind, importReportLines, parseImportCommandLine, planImport, prepareImport, statePathOf } from './import-command';
import { extractionReportLines, extractionRetryLines, runExtractionRetryFailed, runExtractionStatus } from './extraction-command';
import { planRestore, readRestorePreparation, runRestore } from './restore-command';
import { moveReportLines, parseMoveCommandLine, runMove } from './move-command';
import { runVerify, parseVerifyCommandLine, verifyReportLines } from './verify-command';
import { isHelpRequest, usageOfCommand } from './usage';
import packageDescriptor from '../package.json';
import { dryRunPrefixOf, writeReportOf } from './report-output';

export type CommandDependencies = {
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  digest: RecordDigestPort;
  startCallback: StartCallbackServer;
  temporaryParent: string;
  platform: string;
  estimateCostUsd: VerifyCostEstimator;
  repeat: Repeat;
  pause: Pause;
};

function restoreReportLines({ report, locale }: { report: RestoreReport; locale: string }): string[] {
  const prefix = dryRunPrefixOf({ dryRun: report.dryRun, locale });
  return [
    outputTemplateOf({
      key: OutputTextKey.RestoreSummary,
      locale,
      values: {
        prefix,
        records: report.records,
        batches: report.batches,
        alreadyDone: report.alreadyDone,
        mediaToUpload: report.mediaToUpload,
      },
    }).text,
    ...(report.mediaMissing === 0
      ? []
      : [outputTemplateOf({ key: OutputTextKey.RestoreMediaMissing, locale, values: { mediaMissing: report.mediaMissing } }).text]),
    ...(report.dryRun
      ? []
      : [outputTemplateOf({ key: OutputTextKey.RestoreRestored, locale, values: { restored: report.restored } }).text]),
  ];
}

async function announceUsageOf({
  command,
  dependencies,
}: {
  command: string | undefined;
  dependencies: CommandDependencies;
}): Promise<void> {
  const { locale } = await processLocaleOrFallback(dependencies);
  process.stdout.write(`${usageOfCommand({ command, locale })}\n`);
}

function announceVersion(): void {
  process.stdout.write(`${packageDescriptor.version}\n`);
}

async function restoreCommand({
  directory,
  dryRun,
  dependencies,
}: {
  directory: string;
  dryRun: boolean;
  dependencies: CommandDependencies;
}): Promise<void> {
  const { locale } = await processLocaleOrFallback(dependencies);
  const finished = await runWithProgress({
    locale,
    clock: dependencies.clock,
    repeat: dependencies.repeat,
    label: Command.Import,
    run: async (progress) => {
      const preparation = await readRestorePreparation({ directory, digest: dependencies.digest, fileSystem: dependencies.fileSystem });
      const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
      const planned = await planRestore({ preparation, statePath, dryRun, fileSystem: dependencies.fileSystem });
      if (dryRun) return planned.report;
      return runRestore({
        ...(await openProcessSession({ ...dependencies, locale })),
        preparation,
        state: planned.state,
        report: planned.report,
        statePath,
        progress,
        fileSystem: dependencies.fileSystem,
        lock: processLockOf({
          environment: dependencies.environment,
          clock: dependencies.clock,
          random: dependencies.random,
          fileSystem: dependencies.fileSystem,
          homeDirectory: dependencies.homeDirectory,
        }),
      });
    },
  });
  writeReportOf({ lines: restoreReportLines({ report: finished, locale }), locale });
}

async function exportCommand({ argv, dependencies }: { argv: string[]; dependencies: CommandDependencies }): Promise<void> {
  const { arguments: exportArguments } = parseCommandLine({ argv });
  const { locale } = await processLocaleOrFallback(dependencies);
  const manifest = await runWithProgress({
    locale,
    clock: dependencies.clock,
    repeat: dependencies.repeat,
    label: Command.Export,
    run: async (progress) =>
      runExport({
        ...(await openProcessSession({ ...dependencies, locale })),
        ...exportArguments,
        progress,
        fileSystem: dependencies.fileSystem,
        digest: dependencies.digest,
      }),
  });
  writeReportOf({
    lines: [
      outputTemplateOf({
        key: OutputTextKey.ExportDone,
        locale,
        values: { files: manifest.files.length, directory: exportArguments.directory },
      }).text,
    ],
    locale,
  });
}

async function importCommand({ argv, dependencies }: { argv: string[]; dependencies: CommandDependencies }): Promise<void> {
  const { arguments: importArguments } = parseImportCommandLine({ argv });
  const { kind, path, dryRun, maxVerifyUsd, boxesPath, floorPolicy, prepareLocally } = importArguments;
  if (kind === ImportSourceKind.Export) return restoreCommand({ directory: path, dryRun, dependencies });
  const { locale } = await processLocaleOrFallback(dependencies);
  const report = await runWithProgress({
    locale,
    clock: dependencies.clock,
    repeat: dependencies.repeat,
    label: Command.Import,
    run: async (progress) => {
      const preparation = await prepareImport({ path, fileSystem: dependencies.fileSystem, digest: dependencies.digest });
      const statePath = statePathOf({ kind, path });
      const plan = await planImport({
        estimateCostUsd: dependencies.estimateCostUsd,
        preparation,
        statePath,
        dryRun,
        maxVerifyUsd,
        fileSystem: dependencies.fileSystem,
      });
      const boxes = boxesPath === null ? [] : await readBoxDefinitions({ path: boxesPath, fileSystem: dependencies.fileSystem });
      return dryRun
        ? plan.report
        : runPlannedImport({
            ...dependencies,
            preparation,
            plan,
            statePath,
            boxes,
            floorPolicy,
            prepareLocally,
            progress,
            locale,
          });
    },
  });
  writeReportOf({ lines: importReportLines({ report, locale }), locale });
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function extractionCommand({ argv, dependencies }: { argv: string[]; dependencies: CommandDependencies }): Promise<void> {
  const { locale } = await processLocaleOrFallback(dependencies);
  if (argv.includes(RETRY_FAILED_FLAG)) {
    const { retried } = await runWithProgress({
      locale,
      clock: dependencies.clock,
      repeat: dependencies.repeat,
      label: Command.Extraction,
      run: async (progress) =>
        runExtractionRetryFailed({
          ...(await openProcessSession({ ...dependencies, locale })),
          progress,
        }),
    });
    writeReportOf({ lines: extractionRetryLines({ retried, locale }), locale });
    return;
  }
  const report = await runWithProgress({
    locale,
    clock: dependencies.clock,
    repeat: dependencies.repeat,
    label: Command.Extraction,
    run: async (progress) =>
      runExtractionStatus({
        ...(await openProcessSession({ ...dependencies, locale })),
        progress,
      }),
  });
  writeReportOf({ lines: extractionReportLines({ report, locale }), locale });
}

async function verifyCommand({ argv, dependencies }: { argv: string[]; dependencies: CommandDependencies }): Promise<void> {
  const { boxSlug, dryRun, includeUnrecorded } = parseVerifyCommandLine({ argv });
  const { locale } = await processLocaleOrFallback(dependencies);
  const report = await runWithProgress({
    locale,
    clock: dependencies.clock,
    repeat: dependencies.repeat,
    label: Command.Verify,
    run: async (progress) =>
      runVerify({
        ...(await openProcessSession({ ...dependencies, locale })),
        boxSlug,
        dryRun,
        includeUnrecorded,
        progress,
        pause: dependencies.pause,
      }),
  });
  writeReportOf({ lines: verifyReportLines({ report, dryRun, locale }), locale });
}

async function moveCommand({ argv, dependencies }: { argv: string[]; dependencies: CommandDependencies }): Promise<void> {
  const { toBox, sourceIds, externalReferences } = parseMoveCommandLine({ argv });
  const { locale } = await processLocaleOrFallback(dependencies);
  const report = await runWithProgress({
    locale,
    clock: dependencies.clock,
    repeat: dependencies.repeat,
    label: Command.Move,
    run: async (progress) =>
      runMove({
        ...(await openProcessSession({ ...dependencies, locale })),
        toBox,
        sourceIds,
        externalReferences,
        progress,
      }),
  });
  writeReportOf({ lines: moveReportLines({ report, locale }), locale });
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

export async function dispatchCommand({ argv, dependencies }: { argv: string[]; dependencies: CommandDependencies }): Promise<void> {
  const [command] = argv;
  if (isHelpRequest({ argv })) return announceUsageOf({ command, dependencies });
  if (command === VERSION_FLAG) return announceVersion();
  if (command === Command.Import) return importCommand({ argv, dependencies });
  if (command === Command.Verify) return verifyCommand({ argv, dependencies });
  if (command === Command.Extraction) return extractionCommand({ argv, dependencies });
  if (command === Command.Move) return moveCommand({ argv, dependencies });
  if (command === Command.Watch) return watchCommand({ argv, ...dependencies });
  if (command === Command.Login) return loginCommand({ argv, ...dependencies });
  if (command === Command.Logout) return logoutCommand(dependencies);
  if (command === Command.Whoami) return whoamiCommand({ argv, ...dependencies });
  if (command === Command.Setup) return setupCommand({ argv, ...dependencies });
  return exportCommand({ argv, dependencies });
}
