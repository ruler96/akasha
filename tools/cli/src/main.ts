import { estimateVerifyUsd } from './import-cost-adapter';
import { loginCommand, logoutCommand, openProcessSession, processLocaleOrFallback, setupCommand, whoamiCommand } from './account-commands';
import { Command, RETRY_FAILED_FLAG } from './constants';
import { processEnvironment } from './node-adapters';
import { runWithProgress } from './progress';
import { readBoxDefinitions } from './import-boxes';
import { runPlannedImport } from './planned-import';
import { processLockOf } from './session';
import { parseCommandLine, runExport } from './export-command';
import { watchCommand } from './watch-run';
import { ImportSourceKind, importReportLines, parseImportCommandLine, planImport, prepareImport, statePathOf } from './import-command';
import { extractionReportLines, extractionRetryLines, runExtractionRetryFailed, runExtractionStatus } from './extraction-command';
import { planRestore, readRestorePreparation, runRestore, type RestoreReport } from './restore-command';
import { moveReportLines, parseMoveCommandLine, runMove } from './move-command';
import { runVerify, parseVerifyCommandLine, verifyReportLines } from './verify-command';
import { isHelpRequest, usageOfCommand } from './usage';
import packageDescriptor from '../package.json';
import { outputTemplateOf, OutputTextKey } from '@akasha/core';
import { dryRunPrefixOf, writeReportOf } from './report-output';
import { errorTextOf } from './command-failure';
import { FALLBACK_USER_LOCALE } from './whoami-command';

const VERSION_FLAG = '--version';

const FAILURE_EXIT_CODE = 1;

async function announceUsageOf({ command }: { command: string | undefined }): Promise<void> {
  const { locale } = await processLocaleOrFallback();
  process.stdout.write(`${usageOfCommand({ command, locale })}\n`);
}

function announceVersion(): void {
  process.stdout.write(`${packageDescriptor.version}\n`);
}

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

async function restoreCommand({ directory, dryRun }: { directory: string; dryRun: boolean }): Promise<void> {
  const { locale } = await processLocaleOrFallback();
  const finished = await runWithProgress({
    locale,
    label: Command.Import,
    run: async (progress) => {
      const preparation = await readRestorePreparation({ directory });
      const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
      const planned = await planRestore({ preparation, statePath, dryRun });
      if (dryRun) return planned.report;
      return runRestore({
        ...(await openProcessSession({ locale })),
        preparation,
        state: planned.state,
        report: planned.report,
        statePath,
        progress,
        lock: processLockOf({ environment: processEnvironment() }),
      });
    },
  });
  writeReportOf({ lines: restoreReportLines({ report: finished, locale }), locale });
}

async function exportCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: exportArguments } = parseCommandLine({ argv });
  const { locale } = await processLocaleOrFallback();
  const manifest = await runWithProgress({
    locale,
    label: Command.Export,
    run: async (progress) => runExport({ ...(await openProcessSession({ locale })), ...exportArguments, progress }),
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

async function importCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: importArguments } = parseImportCommandLine({ argv });
  const { kind, path, dryRun, maxVerifyUsd, boxesPath, floorPolicy, prepareLocally } = importArguments;
  if (kind === ImportSourceKind.Export) return restoreCommand({ directory: path, dryRun });
  const { locale } = await processLocaleOrFallback();
  const report = await runWithProgress({
    locale,
    label: Command.Import,
    run: async (progress) => {
      const preparation = await prepareImport({ path });
      const statePath = statePathOf({ kind, path });
      const plan = await planImport({ estimateCostUsd: estimateVerifyUsd, preparation, statePath, dryRun, maxVerifyUsd });
      const boxes = boxesPath === null ? [] : await readBoxDefinitions({ path: boxesPath });
      return dryRun
        ? plan.report
        : runPlannedImport({ preparation, plan, statePath, boxes, floorPolicy, prepareLocally, progress, locale });
    },
  });
  writeReportOf({ lines: importReportLines({ report, locale }), locale });
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function extractionCommand({ argv }: { argv: string[] }): Promise<void> {
  const { locale } = await processLocaleOrFallback();
  if (argv.includes(RETRY_FAILED_FLAG)) {
    const { retried } = await runWithProgress({
      locale,
      label: Command.Extraction,
      run: async (progress) => runExtractionRetryFailed({ ...(await openProcessSession({ locale })), progress }),
    });
    writeReportOf({ lines: extractionRetryLines({ retried, locale }), locale });
    return;
  }
  const report = await runWithProgress({
    locale,
    label: Command.Extraction,
    run: async (progress) => runExtractionStatus({ ...(await openProcessSession({ locale })), progress }),
  });
  writeReportOf({ lines: extractionReportLines({ report, locale }), locale });
}

async function verifyCommand({ argv }: { argv: string[] }): Promise<void> {
  const { boxSlug, dryRun, includeUnrecorded } = parseVerifyCommandLine({ argv });
  const { locale } = await processLocaleOrFallback();
  const report = await runWithProgress({
    locale,
    label: Command.Verify,
    run: async (progress) => runVerify({ ...(await openProcessSession({ locale })), boxSlug, dryRun, includeUnrecorded, progress }),
  });
  writeReportOf({ lines: verifyReportLines({ report, dryRun, locale }), locale });
}

async function moveCommand({ argv }: { argv: string[] }): Promise<void> {
  const { toBox, sourceIds, externalReferences } = parseMoveCommandLine({ argv });
  const { locale } = await processLocaleOrFallback();
  const report = await runWithProgress({
    locale,
    label: Command.Move,
    run: async (progress) => runMove({ ...(await openProcessSession({ locale })), toBox, sourceIds, externalReferences, progress }),
  });
  writeReportOf({ lines: moveReportLines({ report, locale }), locale });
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
  if (command === Command.Watch) return watchCommand({ argv, estimateCostUsd: estimateVerifyUsd });
  if (command === Command.Login) return loginCommand({ argv });
  if (command === Command.Logout) return logoutCommand();
  if (command === Command.Whoami) return whoamiCommand({ argv });
  if (command === Command.Setup) return setupCommand({ argv });
  return exportCommand({ argv });
}

async function failureLocaleOf(): Promise<string> {
  return processLocaleOrFallback().then(
    ({ locale }) => locale,
    () => FALLBACK_USER_LOCALE.locale,
  );
}

main().catch(async (error: unknown) => {
  process.stderr.write(`${errorTextOf({ error, locale: await failureLocaleOf() })}\n`);
  process.exit(FAILURE_EXIT_CODE);
});
