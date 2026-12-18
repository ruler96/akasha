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

export async function fetchRemainingPages({
  session,
  fetcher,
  pages,
  onPage,
}: {
  session: Session;
  fetcher: Fetcher;
  pages: ExportedPage[];
  onPage: (page: ExportedPage) => Promise<void>;
}): Promise<ExportedPage[]> {
  const last = pages.at(-1);
  if (last === undefined) return collectFrom({ session, fetcher, cursor: null, pages, onPage });
  if (last.nextCursor === null) return pages;
  return collectFrom({ session, fetcher, cursor: last.nextCursor, pages, onPage });
}

async function collectFrom({
  session,
  fetcher,
  cursor,
  pages,
  onPage,
}: {
  session: Session;
  fetcher: Fetcher;
  cursor: string | null;
  pages: ExportedPage[];
  onPage: (page: ExportedPage) => Promise<void>;
}): Promise<ExportedPage[]> {
  const page = await fetchExportPage({ session, cursor, fetcher });
  await onPage(page);
  const collected = [...pages, page];
  if (page.nextCursor === null) return collected;
  return collectFrom({ session, fetcher, cursor: page.nextCursor, pages: collected, onPage });
}

export function brainOf({ pages }: { pages: ExportedPage[] }): ExportedBrain {
  const [first] = pages;
  if (first === undefined || first.counts === null) throw new Error('Server sent no totals on the first page');
  return { records: pages.flatMap((page) => page.records), counts: first.counts };
}
