import { systemClock } from '@akasha/core';
import { systemRandom } from './random-adapter';
import { runCommand } from '@akasha/media-preparer';
import { estimateVerifyUsd } from './import-cost-adapter';
import { startCallbackServer } from './callback-server';
import { loginCommand, logoutCommand, openProcessSession, setupCommand, whoamiCommand } from './account-commands';
import { Command, RETRY_FAILED_FLAG } from './constants';
import { pauseFor, processEnvironment, repeatEvery } from './node-adapters';
import { runWithProgress } from './progress';
import { readBoxDefinitions } from './import-boxes';
import { runPlannedImport } from './planned-import';
import { keychainServiceOfEnvironment, processLockOf } from './session';
import { createKeychain } from './keychain';
import { parseCommandLine, runExport } from './export-command';
import { watchCommand } from './watch-run';
import { ImportSourceKind, importReportLines, parseImportCommandLine, planImport, prepareImport, statePathOf } from './import-command';
import { extractionReportLines, extractionRetryLines, runExtractionRetryFailed, runExtractionStatus } from './extraction-command';
import { planRestore, readRestorePreparation, runRestore, type RestoreReport } from './restore-command';
import { moveReportLines, parseMoveCommandLine, runMove } from './move-command';
import { runVerify, parseVerifyCommandLine, verifyReportLines } from './verify-command';
import { isHelpRequest, usageOfCommand } from './usage';
import packageDescriptor from '../package.json';

const clock = systemClock.now;
const random = systemRandom();
const environment = processEnvironment();
const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment }),
});
const VERSION_FLAG = '--version';

const FAILURE_EXIT_CODE = 1;

function announceUsageOf({ command }: { command: string | undefined }): void {
  process.stdout.write(`${usageOfCommand({ command })}\n`);
}

function announceVersion(): void {
  process.stdout.write(`${packageDescriptor.version}\n`);
}

function restoreReportLines({ report }: { report: RestoreReport }): string[] {
  const prefix = report.dryRun ? 'Dry run: ' : '';
  return [
    `${prefix}${report.records} records, ${report.batches} batches, ${report.alreadyDone} already done, ${report.mediaToUpload} media files to upload`,
    ...(report.mediaMissing === 0
      ? []
      : [`${report.mediaMissing} media files are not in the export; the records point to them but the files stay missing`]),
    ...(report.dryRun ? [] : [`restored ${report.restored} records`]),
  ];
}

async function restoreCommand({ directory, dryRun }: { directory: string; dryRun: boolean }): Promise<void> {
  const finished = await runWithProgress({
    clock,
    repeat: repeatEvery,
    label: Command.Import,
    run: async (progress) => {
      const preparation = await readRestorePreparation({ directory });
      const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
      const planned = await planRestore({ preparation, statePath, dryRun });
      if (dryRun) return planned.report;
      return runRestore({
        ...(await openProcessSession({ clock, random, environment, keychain })),
        preparation,
        state: planned.state,
        report: planned.report,
        statePath,
        progress,
        lock: processLockOf({ environment: environment, clock, random }),
      });
    },
  });
  process.stdout.write(`${restoreReportLines({ report: finished }).join('\n')}\n`);
}

async function exportCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: exportArguments } = parseCommandLine({ argv });
  const manifest = await runWithProgress({
    clock,
    repeat: repeatEvery,
    label: Command.Export,
    run: async (progress) =>
      runExport({ ...(await openProcessSession({ clock, random, environment, keychain })), ...exportArguments, progress }),
  });
  process.stdout.write(`Exported ${manifest.files.length} files to ${exportArguments.directory}\n`);
}

async function importCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: importArguments } = parseImportCommandLine({ argv });
  const { kind, path, dryRun, maxVerifyUsd, boxesPath, floorPolicy, prepareLocally } = importArguments;
  if (kind === ImportSourceKind.Export) return restoreCommand({ directory: path, dryRun });
  const report = await runWithProgress({
    clock,
    repeat: repeatEvery,
    label: Command.Import,
    run: async (progress) => {
      const preparation = await prepareImport({ path });
      const statePath = statePathOf({ kind, path });
      const plan = await planImport({ estimateCostUsd: estimateVerifyUsd, preparation, statePath, dryRun, maxVerifyUsd });
      const boxes = boxesPath === null ? [] : await readBoxDefinitions({ path: boxesPath });
      return dryRun
        ? plan.report
        : runPlannedImport({
            preparation,
            plan,
            statePath,
            boxes,
            floorPolicy,
            prepareLocally,
            progress,
            clock,
            environment,
            platform: process.platform,
            random,
            keychain,
          });
    },
  });
  process.stdout.write(`${importReportLines({ report }).join('\n')}\n`);
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function extractionCommand({ argv }: { argv: string[] }): Promise<void> {
  if (argv.includes(RETRY_FAILED_FLAG)) {
    const { retried } = await runWithProgress({
      clock,
      repeat: repeatEvery,
      label: Command.Extraction,
      run: async (progress) =>
        runExtractionRetryFailed({ ...(await openProcessSession({ clock, random, environment, keychain })), progress }),
    });
    process.stdout.write(`${extractionRetryLines({ retried }).join('\n')}\n`);
    return;
  }
  const report = await runWithProgress({
    clock,
    repeat: repeatEvery,
    label: Command.Extraction,
    run: async (progress) => runExtractionStatus({ ...(await openProcessSession({ clock, random, environment, keychain })), progress }),
  });
  process.stdout.write(`${extractionReportLines({ report }).join('\n')}\n`);
}

async function verifyCommand({ argv }: { argv: string[] }): Promise<void> {
  const { boxSlug, dryRun, includeUnrecorded } = parseVerifyCommandLine({ argv });
  const report = await runWithProgress({
    clock,
    repeat: repeatEvery,
    label: Command.Verify,
    run: async (progress) =>
      runVerify({
        ...(await openProcessSession({ clock, random, environment, keychain })),
        boxSlug,
        dryRun,
        includeUnrecorded,
        progress,
        pause: pauseFor,
      }),
  });
  process.stdout.write(`${verifyReportLines({ report, dryRun }).join('\n')}\n`);
}

async function moveCommand({ argv }: { argv: string[] }): Promise<void> {
  const { toBox, sourceIds, externalReferences } = parseMoveCommandLine({ argv });
  const report = await runWithProgress({
    clock,
    repeat: repeatEvery,
    label: Command.Move,
    run: async (progress) =>
      runMove({ ...(await openProcessSession({ clock, random, environment, keychain })), toBox, sourceIds, externalReferences, progress }),
  });
  process.stdout.write(`${moveReportLines({ report }).join('\n')}\n`);
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const [command] = argv;
  if (isHelpRequest({ argv })) return announceUsageOf({ command });
  if (command === VERSION_FLAG) return announceVersion();
  if (command === Command.Import) return importCommand({ argv });
  if (command === Command.Verify) return verifyCommand({ argv });
  if (command === Command.Extraction) return extractionCommand({ argv });
  if (command === Command.Move) return moveCommand({ argv });
  if (command === Command.Watch)
    return watchCommand({
      argv,
      estimateCostUsd: estimateVerifyUsd,
      clock,
      environment,
      platform: process.platform,
      random,
      keychain,
    });
  if (command === Command.Login) return loginCommand({ argv, clock, random, environment, keychain, startCallback: startCallbackServer });
  if (command === Command.Logout) return logoutCommand({ environment, keychain });
  if (command === Command.Whoami) return whoamiCommand({ argv, clock, random, environment, keychain });
  if (command === Command.Setup) return setupCommand({ argv, clock, random, environment, keychain, startCallback: startCallbackServer });
  return exportCommand({ argv });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(FAILURE_EXIT_CODE);
});
