import { callTool, type Fetcher, exportPageSchema, type ExportedPage, type ExportedRecord } from '@akasha/client';
import {
  completesTextPart,
  ExportRecordKind,
  joinExportTextParts,
  OUTPUT_TOO_LARGE_TEXT,
  Tool,
  OutputTextKey,
  type ExportFormat,
} from '@akasha/core';
import { EXPORT_MIN_PAGE_LIMIT, EXPORT_PAGE_LIMIT } from './constants';
import { ProgressUnit, type ProgressState } from './progress';
import type { Session } from './session';
import { CommandFailure } from './command-failure';

export type ExportedBrain = { format: ExportFormat; records: ExportedRecord[]; counts: Record<ExportRecordKind, number> };
const KIND_SEPARATOR = ', ';

type KindCounts = Record<ExportRecordKind, number>;
export type ExportTally = { announced: KindCounts; received: KindCounts };

type FetchedPage = { page: ExportedPage; limit: number };

function isOutputTooLarge({ error }: { error: unknown }): boolean {
  return error instanceof Error && error.message.endsWith(OUTPUT_TOO_LARGE_TEXT);
}

async function fetchExportPage({
  session,
  cursor,
  fetcher,
  limit,
}: {
  session: Session;
  cursor: string | null;
  fetcher: Fetcher;
  limit: number;
}): Promise<FetchedPage> {
  try {
    const page = await callTool({
      session,
      fetcher,
      name: Tool.ExportRecords,
      toolArguments: cursor === null ? { limit } : { cursor, limit },
      answer: exportPageSchema,
    });
    return { page, limit };
  } catch (error) {
    if (!isOutputTooLarge({ error }) || limit <= EXPORT_MIN_PAGE_LIMIT) throw error;
    return fetchExportPage({ session, cursor, fetcher, limit: Math.floor(limit / 2) });
  }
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
  if (last === undefined) return collectFrom({ session, fetcher, cursor: null, limit: EXPORT_PAGE_LIMIT, pages, onPage });
  if (last.nextCursor === null) return pages;
  return collectFrom({ session, fetcher, cursor: last.nextCursor, limit: EXPORT_PAGE_LIMIT, pages, onPage });
}

async function collectFrom({
  session,
  fetcher,
  cursor,
  limit,
  pages,
  onPage,
}: {
  session: Session;
  fetcher: Fetcher;
  cursor: string | null;
  limit: number;
  pages: ExportedPage[];
  onPage: (page: ExportedPage) => Promise<void>;
}): Promise<ExportedPage[]> {
  const fetched = await fetchExportPage({ session, cursor, fetcher, limit });
  await onPage(fetched.page);
  const collected = [...pages, fetched.page];
  if (fetched.page.nextCursor === null) return collected;
  return collectFrom({ session, fetcher, cursor: fetched.page.nextCursor, limit: fetched.limit, pages: collected, onPage });
}

export function brainOf({ pages }: { pages: ExportedPage[] }): ExportedBrain {
  const [first] = pages;
  if (first === undefined || first.counts === null) throw new CommandFailure({ key: OutputTextKey.ExportTotalsMissing, values: {} });
  if (first.format === undefined) throw new CommandFailure({ key: OutputTextKey.ExportFormatMissing, values: {} });
  return { format: first.format, records: joinExportTextParts({ records: pages.flatMap((page) => page.records) }), counts: first.counts };
}

function countsOfRecords({ records }: { records: ExportedRecord[] }): KindCounts {
  return Object.fromEntries(
    Object.values(ExportRecordKind).map((kind) => [
      kind,
      records.filter((record) => record.record === kind && completesTextPart({ record })).length,
    ]),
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
    if (page.counts === null) throw new CommandFailure({ key: OutputTextKey.ExportTotalsMissing, values: {} });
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
    throw new CommandFailure({ key: OutputTextKey.ExportExcessRecords, values: { kinds: excessKinds.join(KIND_SEPARATOR) } });
  }
}

export function receivedOf({ tally }: { tally: ExportTally | null }): number {
  return tally === null ? 0 : sumOf({ counts: tally.received });
}

export function progressStateOf({
  phase,
  tally,
  alreadyDone,
}: {
  phase: OutputTextKey;
  tally: ExportTally;
  alreadyDone: number;
}): ProgressState {
  return {
    phase,
    unit: ProgressUnit.Records,
    done: sumOf({ counts: tally.received }),
    total: sumOf({ counts: tally.announced }),
    alreadyDone,
  };
}
