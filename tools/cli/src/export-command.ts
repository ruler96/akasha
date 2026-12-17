import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ExportRecordKind } from '@akasha/core';
import { Command, EXPORT_USAGE, USAGE } from './constants';
import { fetchAllRecords } from './export-client';
import type { Fetcher } from './protocol-client';
import { assertWritable, writeExportDirectory, type Manifest } from './export-directory';
import { buildExportFiles } from './export-files';
import { downloadExportMedia } from './media-client';
import type { Session } from './session';

export type ExportArguments = { directory: string; force: boolean; withMedia: boolean };

export function parseCommandLine({ argv }: { argv: string[] }): { command: Command; arguments: ExportArguments } {
  const [command, ...rest] = argv;
  if (command !== Command.Export) throw new Error(USAGE);
  const { values } = parseArgs({
    args: rest,
    options: { out: { type: 'string' }, force: { type: 'boolean' }, 'with-media': { type: 'boolean' } },
    strict: true,
  });
  if (values.out === undefined) throw new Error(EXPORT_USAGE);
  return { command, arguments: { directory: resolve(values.out), force: values.force === true, withMedia: values['with-media'] === true } };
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
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  force: boolean;
  withMedia: boolean;
}): Promise<Manifest> {
  await assertWritable({ directory, force });
  const { records, counts } = await fetchAllRecords({ session, fetcher });
  Object.values(ExportRecordKind).forEach((kind) =>
    assertCountsMatch({ received: records.filter((record) => record.record === kind).length, announced: counts[kind] }),
  );
  const manifest = await writeExportDirectory({ directory, files: buildExportFiles({ records }), counts, force });
  if (withMedia) await downloadExportMedia({ session, fetcher, directory, records });
  return manifest;
}
