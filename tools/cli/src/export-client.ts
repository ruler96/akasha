import { ExportRecordKind, Tool } from '@akasha/core';
import { EXPORT_PAGE_LIMIT } from './constants';
import { ProgressUnit, type ProgressState } from './progress';
import { callTool, type Fetcher } from './protocol-client';
import { exportPageSchema, type ExportedPage, type ExportedRecord } from './records';
import type { Session } from './session';

export type ExportedBrain = { records: ExportedRecord[]; counts: Record<ExportRecordKind, number> };
export type KindCounts = Record<ExportRecordKind, number>;
export type ExportTally = { announced: KindCounts; received: KindCounts };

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

function countsOfRecords({ records }: { records: ExportedRecord[] }): KindCounts {
  return Object.fromEntries(
    Object.values(ExportRecordKind).map((kind) => [kind, records.filter((record) => record.record === kind).length]),
  ) as KindCounts;
}

function addCounts({ left, right }: { left: KindCounts; right: KindCounts }): KindCounts {
  return Object.fromEntries(Object.values(ExportRecordKind).map((kind) => [kind, left[kind] + right[kind]])) as KindCounts;
}

function sumOf({ counts }: { counts: KindCounts }): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

export function tallyAfter({ tally, page }: { tally: ExportTally | null; page: ExportedPage }): ExportTally {
  const received = countsOfRecords({ records: page.records });
  if (tally === null) {
    if (page.counts === null) throw new Error('Server sent no totals on the first page');
    return { announced: page.counts, received };
  }
  return { announced: tally.announced, received: addCounts({ left: tally.received, right: received }) };
}

export function tallyOf({ pages }: { pages: ExportedPage[] }): ExportTally | null {
  return pages.reduce<ExportTally | null>((tally, page) => tallyAfter({ tally, page }), null);
}

export function assertWithinAnnounced({ tally }: { tally: ExportTally }): void {
  const excessKinds = Object.values(ExportRecordKind).filter((kind) => tally.received[kind] > tally.announced[kind]);
  if (excessKinds.length > 0) {
    throw new Error(`Export received more records of a kind than the server announced: ${excessKinds.join(', ')}`);
  }
}

export function receivedOf({ tally }: { tally: ExportTally | null }): number {
  return tally === null ? 0 : sumOf({ counts: tally.received });
}

export function progressStateOf({ phase, tally, alreadyDone }: { phase: string; tally: ExportTally; alreadyDone: number }): ProgressState {
  return {
    phase,
    unit: ProgressUnit.Records,
    done: sumOf({ counts: tally.received }),
    total: sumOf({ counts: tally.announced }),
    alreadyDone,
  };
}
