import { Command } from './constants';
import { parseCommandLine, runExport } from './export-command';
import {
  ImportSourceKind,
  parseImportCommandLine,
  planImport,
  prepareImport,
  runImport,
  statePathOf,
  type ImportReport,
} from './import-command';
import { planRestore, readRestorePreparation, runRestore, type RestoreReport } from './restore-command';
import { sessionFromEnvironment } from './session';

const FAILURE_EXIT_CODE = 1;

function reportLines({ report }: { report: ImportReport }): string[] {
  const prefix = report.dryRun ? 'Dry run: ' : '';
  return [
    `${prefix}${report.planned} items, ${report.alreadyDone} already done, ${report.batches} batches, ${report.mediaToUpload} media files to upload`,
    `${prefix}estimated verification cost US$${report.estimatedVerifyUsd.toFixed(6)}`,
    ...(report.dryRun
      ? []
      : [`created ${report.created}, skipped ${report.skipped}, superseded ${report.superseded}, failed ${report.failures.length}`]),
    ...report.failures.map(
      (failure) => `failed ${failure.externalReference === null ? 'item' : failure.externalReference}: ${failure.reason}`,
    ),
  ];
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
  const preparation = await readRestorePreparation({ directory });
  const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
  const { state, report } = await planRestore({ preparation, statePath, dryRun });
  const finished = dryRun
    ? report
    : await runRestore({
        session: sessionFromEnvironment({ environment: process.env }),
        fetcher: fetch,
        preparation,
        state,
        report,
        statePath,
        progress: (line) => process.stdout.write(`${line}\n`),
      });
  process.stdout.write(`${restoreReportLines({ report: finished }).join('\n')}\n`);
}

async function exportCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: exportArguments } = parseCommandLine({ argv });
  const session = sessionFromEnvironment({ environment: process.env });
  const manifest = await runExport({ session, fetcher: fetch, ...exportArguments });
  process.stdout.write(`Exported ${manifest.files.length} files to ${exportArguments.directory}\n`);
}

async function importCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: importArguments } = parseImportCommandLine({ argv });
  const { kind, path, dryRun, maxVerifyUsd } = importArguments;
  if (kind === ImportSourceKind.Export) return restoreCommand({ directory: path, dryRun });
  const preparation = await prepareImport({ path });
  const statePath = statePathOf({ kind, path });
  const plan = await planImport({ preparation, statePath, dryRun, maxVerifyUsd });
  const report = dryRun
    ? plan.report
    : await runImport({
        session: sessionFromEnvironment({ environment: process.env }),
        fetcher: fetch,
        preparation,
        plan,
        statePath,
        progress: (line) => process.stdout.write(`${line}\n`),
      });
  process.stdout.write(`${reportLines({ report }).join('\n')}\n`);
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const [command] = argv;
  if (command === Command.Import) return importCommand({ argv });
  return exportCommand({ argv });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(FAILURE_EXIT_CODE);
});
