import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ExportRecordKind } from '@akasha/core';
import { Command, USAGE } from './constants';
import { fetchAllRecords, type Fetcher } from './export-client';
import { assertWritable, writeExportDirectory, type Manifest } from './export-directory';
import { buildExportFiles } from './export-files';
import type { Session } from './session';

export type ExportArguments = { directory: string; force: boolean };

export function parseCommandLine({ argv }: { argv: string[] }): { command: Command; arguments: ExportArguments } {
  const [command, ...rest] = argv;
  if (command !== Command.Export) throw new Error(USAGE);
  const { values } = parseArgs({ args: rest, options: { out: { type: 'string' }, force: { type: 'boolean' } }, strict: true });
  if (values.out === undefined) throw new Error(USAGE);
  return { command, arguments: { directory: resolve(values.out), force: values.force === true } };
}

function assertCountsMatch({ received, announced }: { received: number; announced: number }): void {
  if (received !== announced) throw new Error(`Export is incomplete: received ${received} records, the server announced ${announced}`);
}

export async function runExport({
  session,
  fetcher,
  directory,
  force,
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  force: boolean;
}): Promise<Manifest> {
  await assertWritable({ directory, force });
  const { records, counts } = await fetchAllRecords({ session, fetcher });
  Object.values(ExportRecordKind).forEach((kind) =>
    assertCountsMatch({ received: records.filter((record) => record.record === kind).length, announced: counts[kind] }),
  );
  return writeExportDirectory({ directory, files: buildExportFiles({ records }), counts, force });
}
