import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ExportRecordKind } from '@akasha/core';
import { Command, EXPORT_FETCH_PHASE, EXPORT_USAGE, EXPORT_WRITE_PHASE, USAGE } from './constants';
import { assertWithinAnnounced, brainOf, fetchRemainingPages, progressStateOf, receivedOf, tallyAfter, tallyOf } from './export-client';
import { appendPartialPage, partialExportPathOf, readPartialPages, removePartialExport } from './export-partial';
import type { Fetcher } from './protocol-client';
import { assertWritable, writeExportDirectory, type Manifest } from './export-directory';
import { buildExportFiles } from './export-files';
import { downloadExportMedia } from './media-client';
import type { ProgressReporter } from './progress';
import type { Session } from './session';

export type ExportArguments = { directory: string; force: boolean; withMedia: boolean; resume: boolean };

export function parseCommandLine({ argv }: { argv: string[] }): { command: Command; arguments: ExportArguments } {
  const [command, ...rest] = argv;
  if (command !== Command.Export) throw new Error(USAGE);
  const { values } = parseArgs({
    args: rest,
    options: { out: { type: 'string' }, force: { type: 'boolean' }, 'with-media': { type: 'boolean' }, resume: { type: 'boolean' } },
    strict: true,
  });
  if (values.out === undefined) throw new Error(EXPORT_USAGE);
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
  if (received !== announced) throw new Error(`Export is incomplete: received ${received} records, the server announced ${announced}`);
}

export async function runExport({
  session,
  fetcher,
  directory,
  force,
  withMedia,
  resume,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  force: boolean;
  withMedia: boolean;
  resume: boolean;
  progress: ProgressReporter;
}): Promise<Manifest> {
  await assertWritable({ directory, force });
  const partialPath = partialExportPathOf({ directory });
  if (!resume) await removePartialExport({ path: partialPath });
  const pages = await readPartialPages({ path: partialPath });
  let tally = tallyOf({ pages });
  const alreadyDone = receivedOf({ tally });
  const fetched = await fetchRemainingPages({
    session,
    fetcher,
    pages,
    onPage: async (page) => {
      tally = tallyAfter({ tally, page });
      assertWithinAnnounced({ tally });
      progress.update(progressStateOf({ phase: EXPORT_FETCH_PHASE, tally, alreadyDone }));
      await appendPartialPage({ path: partialPath, page });
    },
  });
  try {
    const { records, counts } = brainOf({ pages: fetched });
    if (tally !== null) progress.update(progressStateOf({ phase: EXPORT_WRITE_PHASE, tally, alreadyDone }));
    Object.values(ExportRecordKind).forEach((kind) =>
      assertCountsMatch({ received: records.filter((record) => record.record === kind).length, announced: counts[kind] }),
    );
    const manifest = await writeExportDirectory({ directory, files: buildExportFiles({ records }), counts, force });
    if (withMedia) await downloadExportMedia({ session, fetcher, directory, records, progress });
    return manifest;
  } finally {
    await removePartialExport({ path: partialPath });
  }
}
