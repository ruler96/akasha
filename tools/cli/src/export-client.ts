import { ExportRecordKind, Tool } from '@akasha/core';
import { EXPORT_PAGE_LIMIT } from './constants';
import { callTool, type Fetcher } from './protocol-client';
import { exportPageSchema, type ExportedPage, type ExportedRecord } from './records';
import type { Session } from './session';

export type ExportedBrain = { records: ExportedRecord[]; counts: Record<ExportRecordKind, number> };

export function fetchExportPage({
  session,
  cursor,
  fetcher,
}: {
  session: Session;
  cursor: string | null;
  fetcher: Fetcher;
}): Promise<ExportedPage> {
  return callTool({
    session,
    fetcher,
    name: Tool.ExportRecords,
    toolArguments: cursor === null ? { limit: EXPORT_PAGE_LIMIT } : { cursor, limit: EXPORT_PAGE_LIMIT },
    answer: exportPageSchema,
  });
}

export async function fetchAllRecords({ session, fetcher }: { session: Session; fetcher: Fetcher }): Promise<ExportedBrain> {
  const first = await fetchExportPage({ session, cursor: null, fetcher });
  if (first.counts === null) throw new Error('Server sent no totals on the first page');
  const collect = async ({ cursor, records }: { cursor: string | null; records: ExportedRecord[] }): Promise<ExportedRecord[]> => {
    if (cursor === null) return records;
    const page = await fetchExportPage({ session, cursor, fetcher });
    return collect({ cursor: page.nextCursor, records: [...records, ...page.records] });
  };
  const records = await collect({ cursor: first.nextCursor, records: first.records });
  return { records, counts: first.counts };
}
