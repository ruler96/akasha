import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ExportRecordKind, OutputTextKey, type BrainConnection, type FileSystem, type Fetcher, type RecordDigestPort } from '@akasha/core';
import { Command, EXPORT_FETCH_PHASE, EXPORT_WRITE_PHASE } from './constants';
import { assertWithinAnnounced, brainOf, fetchRemainingPages, progressStateOf, receivedOf, tallyAfter, tallyOf } from './export-client';
import { appendPartialPage, partialExportPathOf, readPartialPages, removePartialExport } from './export-partial';
import { assertWritable, writeExportDirectory } from './export-directory';
import type { Manifest } from './types/export-directory.types';
import { buildExportFiles } from './export-files';
import { downloadExportMedia } from './media-download';
import type { ProgressReporter } from './types/progress.types';
import type { Session } from './types/session.types';
import { CommandFailure } from './command-failure';
import type { ExportArguments } from './types/export-command.types';

export function parseCommandLine({ argv }: { argv: string[] }): { command: Command; arguments: ExportArguments } {
  const [command, ...rest] = argv;
  if (command !== Command.Export) throw new CommandFailure({ key: OutputTextKey.UsageOverview, values: {} });
  const { values } = parseArgs({
    args: rest,
    options: { out: { type: 'string' }, force: { type: 'boolean' }, 'with-media': { type: 'boolean' }, resume: { type: 'boolean' } },
    strict: true,
  });
  if (values.out === undefined) throw new CommandFailure({ key: OutputTextKey.UsageExport, values: {} });
  return {
    command,
    arguments: {
      directory: resolve(values.out),
      force: values.force === true,
      withMedia: values['with-media'] === true,
      resume: values.resume === true,
    },
  };
}

function assertCountsMatch({ received, announced }: { received: number; announced: number }): void {
  if (received !== announced) throw new CommandFailure({ key: OutputTextKey.ExportIncomplete, values: { received, announced } });
}

export async function runExport({
  session,
  fetcher,
  brain,
  directory,
  force,
  withMedia,
  resume,
  progress,
  fileSystem,
  digest,
}: {
  session: Session;
  fetcher: Fetcher;
  brain: BrainConnection;
  directory: string;
  force: boolean;
  withMedia: boolean;
  resume: boolean;
  progress: ProgressReporter;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
}): Promise<Manifest> {
  await assertWritable({ directory, force, fileSystem });
  const partialPath = partialExportPathOf({ directory });
  if (!resume) await removePartialExport({ path: partialPath, fileSystem });
  const pages = await readPartialPages({ path: partialPath, fileSystem });
  let tally = tallyOf({ pages });
  const alreadyDone = receivedOf({ tally });
  const fetched = await fetchRemainingPages({
    brain,
    pages,
    onPage: async (page) => {
      tally = tallyAfter({ tally, page });
      assertWithinAnnounced({ tally });
      progress.update(progressStateOf({ phase: EXPORT_FETCH_PHASE, tally, alreadyDone }));
      await appendPartialPage({ path: partialPath, page, fileSystem });
    },
  });
  try {
    const { format, records, counts } = brainOf({ pages: fetched });
    if (tally !== null) progress.update(progressStateOf({ phase: EXPORT_WRITE_PHASE, tally, alreadyDone }));
    Object.values(ExportRecordKind).forEach((kind) =>
      assertCountsMatch({ received: records.filter((record) => record.record === kind).length, announced: counts[kind] }),
    );
    const manifest = await writeExportDirectory({
      directory,
      files: buildExportFiles({ format, records }),
      counts,
      force,
      fileSystem,
      digest,
    });
    if (withMedia) await downloadExportMedia({ session, fetcher, directory, records, progress, fileSystem });
    return manifest;
  } finally {
    await removePartialExport({ path: partialPath, fileSystem });
  }
}
