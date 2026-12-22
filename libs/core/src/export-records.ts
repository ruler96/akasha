import { z } from 'zod';
import { AgentRole } from './contract';
import type { GrantScope } from './boxes';

export enum ExportRecordKind {
  Box = 'box',
  Source = 'source',
  Evidence = 'evidence',
  Entity = 'entity',
  Alias = 'alias',
  IdentityLink = 'identity_link',
  Fact = 'fact',
  Edge = 'edge',
  Commitment = 'commitment',
  SourceMedia = 'source_media',
  MediaJob = 'media_job',
  MediaPreparation = 'media_preparation',
  MediaRendition = 'media_rendition',
  Handoff = 'handoff',
  HandoffPickup = 'handoff_pickup',
}

export type ExportRecord = { record: ExportRecordKind } & Record<string, unknown>;
export type ExportCounts = Record<ExportRecordKind, number>;
export type ExportPage = { records: ExportRecord[]; nextCursor: string | null; counts: ExportCounts | null };
export type ExportRow = Record<string, unknown> & { position: number };
export type ExportMarks = Record<ExportRecordKind, number>;
type ExportCursor = { record: ExportRecordKind; position: number; marks: ExportMarks };
export type ExportRowsRequest = {
  scope: GrantScope;
  record: ExportRecordKind;
  afterPosition: number;
  throughPosition: number;
  limit: number;
};

export type ExportRepository = {
  marks({ scope }: { scope: GrantScope }): Promise<ExportMarks>;
  counts({ scope, marks }: { scope: GrantScope; marks: ExportMarks }): Promise<ExportCounts>;
  rows(request: ExportRowsRequest): Promise<ExportRow[]>;
};

export const EXPORT_ORDER = Object.values(ExportRecordKind);
const FIRST_EXPORT_RECORD = ExportRecordKind.Box;
const EXPORT_OWNER_ONLY_MESSAGE = 'Export is owner only';
const EXPORT_CURSOR_MESSAGE = 'Invalid export cursor';
const exportMarkSchema = z.number().int().nonnegative();
const exportCursorSchema = z.object({
  record: z.enum(ExportRecordKind),
  position: exportMarkSchema,
  marks: z.record(z.enum(ExportRecordKind), exportMarkSchema),
});
const textEncoder = new TextEncoder();

function assertOwner({ scope }: { scope: GrantScope }): void {
  if (scope.role !== AgentRole.Owner) throw new Error(EXPORT_OWNER_ONLY_MESSAGE);
}

export function encodeExportCursor({ cursor }: { cursor: ExportCursor }): string {
  return btoa(JSON.stringify(cursor));
}

export function decodeExportCursor({ cursor }: { cursor: string }): ExportCursor {
  try {
    return exportCursorSchema.parse(JSON.parse(atob(cursor)));
  } catch {
    throw new Error(EXPORT_CURSOR_MESSAGE);
  }
}

function recordOf({ record, row }: { record: ExportRecordKind; row: ExportRow }): ExportRecord {
  const { position, ...fields } = row;
  return { record, ...fields };
}

function sizeOf({ row }: { row: ExportRow }): number {
  return textEncoder.encode(JSON.stringify(row)).length;
}

function countFitting({ rows, byteBudget, isFirstInPage }: { rows: ExportRow[]; byteBudget: number; isFirstInPage: boolean }): number {
  const sizes = rows.map((row) => sizeOf({ row }));
  const totals = sizes.map((_, index) => sizes.slice(0, index + 1).reduce((sum, size) => sum + size, 0));
  const fitting = totals.filter((total) => total <= byteBudget).length;
  const mustKeepOne = isFirstInPage && rows.length > 0;
  return mustKeepOne ? Math.max(fitting, 1) : fitting;
}

async function gather({
  repository,
  scope,
  start,
  limit,
  byteBudget,
  gathered,
}: {
  repository: ExportRepository;
  scope: GrantScope;
  start: ExportCursor;
  limit: number;
  byteBudget: number;
  gathered: ExportRecord[];
}): Promise<{ records: ExportRecord[]; next: ExportCursor | null }> {
  const remaining = limit - gathered.length;
  const rows = await repository.rows({
    scope,
    record: start.record,
    afterPosition: start.position,
    throughPosition: start.marks[start.record],
    limit: remaining + 1,
  });
  const candidates = rows.slice(0, remaining);
  const fittingCount = countFitting({ rows: candidates, byteBudget, isFirstInPage: gathered.length === 0 });
  const taken = candidates.slice(0, fittingCount);
  const records = [...gathered, ...taken.map((row) => recordOf({ record: start.record, row }))];
  const lastTaken = taken.at(-1);
  const resumeAt = lastTaken === undefined ? start : { ...start, position: lastTaken.position };
  const isCutByBudget = fittingCount < candidates.length;
  const hasMoreInRecord = rows.length > remaining;
  if (isCutByBudget || hasMoreInRecord) return { records, next: resumeAt };
  const nextRecord = EXPORT_ORDER[EXPORT_ORDER.indexOf(start.record) + 1];
  if (nextRecord === undefined) return { records, next: null };
  const nextStart = { record: nextRecord, position: 0, marks: start.marks };
  const isPageFull = records.length >= limit;
  if (isPageFull) return { records, next: nextStart };
  return gather({
    repository,
    scope,
    start: nextStart,
    limit,
    byteBudget: byteBudget - taken.map((row) => sizeOf({ row })).reduce((sum, size) => sum + size, 0),
    gathered: records,
  });
}

export async function exportPage({
  repository,
  scope,
  cursor,
  limit,
  byteBudget,
}: {
  repository: ExportRepository;
  scope: GrantScope;
  cursor: string | null;
  limit: number;
  byteBudget: number;
}): Promise<ExportPage> {
  assertOwner({ scope });
  if (cursor === null) {
    const marks = await repository.marks({ scope });
    const counts = await repository.counts({ scope, marks });
    const start = { record: FIRST_EXPORT_RECORD, position: 0, marks };
    const { records, next } = await gather({ repository, scope, start, limit, byteBudget, gathered: [] });
    return pageOf({ records, next, counts });
  }
  const { records, next } = await gather({
    repository,
    scope,
    start: decodeExportCursor({ cursor }),
    limit,
    byteBudget,
    gathered: [],
  });
  return pageOf({ records, next, counts: null });
}

function pageOf({
  records,
  next,
  counts,
}: {
  records: ExportRecord[];
  next: ExportCursor | null;
  counts: ExportCounts | null;
}): ExportPage {
  return { records, nextCursor: next === null ? null : encodeExportCursor({ cursor: next }), counts };
}
