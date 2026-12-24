import { z } from 'zod';
import { AgentRole } from './contract';
import type { GrantScope } from './boxes';

export enum ExportFormatKind {
  Format = 'format',
}

export enum ExportRecordKind {
  Box = 'box',
  Source = 'source',
  Evidence = 'evidence',
  Entity = 'entity',
  EntityName = 'entity_name',
  Alias = 'alias',
  Fact = 'fact',
  Edge = 'edge',
  EdgeOrigin = 'edge_origin',
  EdgeChunkJudgment = 'edge_chunk_judgment',
  Commitment = 'commitment',
  SourceMedia = 'source_media',
  MediaJob = 'media_job',
  MediaPreparation = 'media_preparation',
  MediaRendition = 'media_rendition',
  Handoff = 'handoff',
  HandoffPickup = 'handoff_pickup',
  HandoffAttachment = 'handoff_attachment',
  EntityIdReservation = 'entity_id_reservation',
  EntityRedirect = 'entity_redirect',
  MergeCandidate = 'merge_candidate',
  MergedEdgeArchive = 'merged_edge_archive',
  EntityMergeMove = 'entity_merge_move',
}

export type ExportRecord = { record: ExportRecordKind } & Record<string, unknown>;
export type ExportCounts = Record<ExportRecordKind, number>;
export type ExportPage = { records: ExportRecord[]; nextCursor: string | null; counts: ExportCounts | null };
export type ExportRow = Record<string, unknown> & { position: number };
export type ExportMarks = Record<ExportRecordKind, number>;
type ExportCursor = { record: ExportRecordKind; position: number; marks: ExportMarks; textOffset: number };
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
const EXPORT_ROW_BATCH_SIZE = 50;
const EXPORT_OWNER_ONLY_MESSAGE = 'Export is owner only';
const EXPORT_CURSOR_MESSAGE = 'Invalid export cursor';
const EXPORT_RECORD_TOO_LARGE_MESSAGE = 'A record is too large to export within one page';
const EXPORT_PARTS_ORDER_MESSAGE = 'Export text parts are out of order';
const EXPORT_PARTS_INCOMPLETE_MESSAGE = 'Export text parts are incomplete';
const EXPORT_PARTS_MALFORMED_MESSAGE = 'Export text part has no text';
const HIGH_SURROGATE_MIN = 0xd800;
const HIGH_SURROGATE_MAX = 0xdbff;
const exportMarkSchema = z.number().int().nonnegative();
const exportCursorFieldsSchema = z.object({
  record: z.enum(ExportRecordKind),
  position: exportMarkSchema,
  marks: z.record(z.enum(ExportRecordKind), exportMarkSchema),
});
const exportCursorSchema = exportCursorFieldsSchema.extend({ textOffset: exportMarkSchema });
const legacyExportCursorWithoutTextPartSchema = exportCursorFieldsSchema.transform((legacyCursor) => ({
  ...legacyCursor,
  textOffset: 0,
}));
export const textPartSchema = z.object({ field: z.string(), offset: exportMarkSchema, length: exportMarkSchema });
export type ExportTextPart = z.infer<typeof textPartSchema>;
const textEncoder = new TextEncoder();

function assertOwner({ scope }: { scope: GrantScope }): void {
  if (scope.role !== AgentRole.Owner) throw new Error(EXPORT_OWNER_ONLY_MESSAGE);
}

function encodeExportCursor({ cursor }: { cursor: ExportCursor }): string {
  return btoa(JSON.stringify(cursor));
}

export function decodeExportCursor({ cursor }: { cursor: string }): ExportCursor {
  try {
    return z.union([exportCursorSchema, legacyExportCursorWithoutTextPartSchema]).parse(JSON.parse(atob(cursor)));
  } catch {
    throw new Error(EXPORT_CURSOR_MESSAGE);
  }
}

function recordOf({ record, row }: { record: ExportRecordKind; row: ExportRow }): ExportRecord {
  const { position, ...fields } = row;
  return { record, ...fields };
}

function wireBytesOf({ record }: { record: ExportRecord }): number {
  return textEncoder.encode(JSON.stringify(JSON.stringify(record))).length;
}

type LongestText = { field: string; text: string };

function longestTextOf({ row }: { row: ExportRow }): LongestText | null {
  const texts = Object.entries(row)
    .filter(([key, value]) => key !== 'position' && typeof value === 'string')
    .map(([field, value]) => ({ field, text: String(value) }));
  if (texts.length === 0) return null;
  return texts.reduce((longest, candidate) => (candidate.text.length > longest.text.length ? candidate : longest));
}

function textPartRecordOf({
  record,
  row,
  field,
  text,
  offset,
  totalLength,
}: {
  record: ExportRecordKind;
  row: ExportRow;
  field: string;
  text: string;
  offset: number;
  totalLength: number;
}): ExportRecord {
  const whole = recordOf({ record, row });
  const isWhole = offset === 0 && text.length === totalLength;
  if (isWhole) return { ...whole, [field]: text };
  return { ...whole, [field]: text, textPart: { field, offset, length: totalLength } };
}

export function largestFittingEnd({ low, high, fits }: { low: number; high: number; fits: (end: number) => boolean }): number {
  if (low >= high) return low;
  const middle = Math.ceil((low + high) / 2);
  if (fits(middle)) return largestFittingEnd({ low: middle, high, fits });
  return largestFittingEnd({ low, high: middle - 1, fits });
}

export function isHighSurrogate({ code }: { code: number }): boolean {
  return code >= HIGH_SURROGATE_MIN && code <= HIGH_SURROGATE_MAX;
}

function fittingEndOf({
  record,
  row,
  field,
  text,
  offset,
  budget,
}: {
  record: ExportRecordKind;
  row: ExportRow;
  field: string;
  text: string;
  offset: number;
  budget: number;
}): number {
  const fits = (end: number): boolean =>
    wireBytesOf({
      record: textPartRecordOf({ record, row, field, text: text.slice(offset, end), offset, totalLength: text.length }),
    }) <= budget;
  const end = largestFittingEnd({ low: offset, high: text.length, fits });
  const splitsSurrogatePair = end > offset && end < text.length && isHighSurrogate({ code: text.charCodeAt(end - 1) });
  return splitsSurrogatePair ? end - 1 : end;
}

type Taken = { records: ExportRecord[]; bytes: number; isCut: boolean; position: number; textOffset: number };

function takeRowsOf({
  record,
  rows,
  start,
  byteBudget,
  isFreshPage,
}: {
  record: ExportRecordKind;
  rows: ExportRow[];
  start: ExportCursor;
  byteBudget: number;
  isFreshPage: boolean;
}): Taken {
  const initial: Taken = { records: [], bytes: 0, isCut: false, position: start.position, textOffset: start.textOffset };
  return rows.reduce<Taken>((taken, row, index) => {
    if (taken.isCut) return taken;
    const offset = index === 0 ? start.textOffset : 0;
    const longest = longestTextOf({ row });
    const whole =
      longest === null
        ? recordOf({ record, row })
        : textPartRecordOf({
            record,
            row,
            field: longest.field,
            text: longest.text.slice(offset),
            offset,
            totalLength: longest.text.length,
          });
    const wholeBytes = wireBytesOf({ record: whole });
    if (wholeBytes <= byteBudget - taken.bytes)
      return { ...taken, records: [...taken.records, whole], bytes: taken.bytes + wholeBytes, position: row.position, textOffset: 0 };
    const hasNoRoom = taken.records.length === 0 && isFreshPage;
    const cut = { ...taken, isCut: true };
    if (longest === null) {
      if (hasNoRoom) throw new Error(EXPORT_RECORD_TOO_LARGE_MESSAGE);
      return cut;
    }
    const { field, text } = longest;
    const end = fittingEndOf({ record, row, field, text, offset, budget: byteBudget - taken.bytes });
    if (end <= offset) {
      if (hasNoRoom) throw new Error(EXPORT_RECORD_TOO_LARGE_MESSAGE);
      return { ...cut, textOffset: offset };
    }
    const part = textPartRecordOf({ record, row, field, text: text.slice(offset, end), offset, totalLength: text.length });
    return { ...cut, records: [...taken.records, part], bytes: taken.bytes + wireBytesOf({ record: part }), textOffset: end };
  }, initial);
}

async function gather({
  repository,
  scope,
  start,
  limit,
  byteBudget,
  fullByteBudget,
  gathered,
}: {
  repository: ExportRepository;
  scope: GrantScope;
  start: ExportCursor;
  limit: number;
  byteBudget: number;
  fullByteBudget: number;
  gathered: ExportRecord[];
}): Promise<{ records: ExportRecord[]; next: ExportCursor | null }> {
  const remaining = limit - gathered.length;
  const batchSize = Math.min(remaining, EXPORT_ROW_BATCH_SIZE);
  const rows = await repository.rows({
    scope,
    record: start.record,
    afterPosition: start.position,
    throughPosition: start.marks[start.record],
    limit: batchSize + 1,
  });
  const taken = takeRowsOf({
    record: start.record,
    rows: rows.slice(0, batchSize),
    start,
    byteBudget,
    isFreshPage: gathered.length === 0 && byteBudget === fullByteBudget,
  });
  const records = [...gathered, ...taken.records];
  const resumeAt = { ...start, position: taken.position, textOffset: taken.textOffset };
  const hasMoreInRecord = rows.length > batchSize;
  if (taken.isCut) return { records, next: resumeAt };
  if (hasMoreInRecord && records.length < limit)
    return gather({ repository, scope, start: resumeAt, limit, byteBudget: byteBudget - taken.bytes, fullByteBudget, gathered: records });
  if (hasMoreInRecord) return { records, next: resumeAt };
  const nextRecord = EXPORT_ORDER[EXPORT_ORDER.indexOf(start.record) + 1];
  if (nextRecord === undefined) return { records, next: null };
  const nextStart = { record: nextRecord, position: 0, marks: start.marks, textOffset: 0 };
  const isPageFull = records.length >= limit;
  if (isPageFull) return { records, next: nextStart };
  return gather({
    repository,
    scope,
    start: nextStart,
    limit,
    byteBudget: byteBudget - taken.bytes,
    fullByteBudget,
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
    const start = { record: FIRST_EXPORT_RECORD, position: 0, marks, textOffset: 0 };
    const { records, next } = await gather({ repository, scope, start, limit, byteBudget, fullByteBudget: byteBudget, gathered: [] });
    return pageOf({ records, next, counts });
  }
  const { records, next } = await gather({
    repository,
    scope,
    start: decodeExportCursor({ cursor }),
    limit,
    byteBudget,
    fullByteBudget: byteBudget,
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

export function textPartOf({ record }: { record: ExportRecord }): ExportTextPart | null {
  if (record.textPart === undefined) return null;
  return textPartSchema.parse(record.textPart);
}

function textFieldOf({ record, field }: { record: ExportRecord; field: string }): string {
  const text = record[field];
  if (typeof text !== 'string') throw new Error(EXPORT_PARTS_MALFORMED_MESSAGE);
  return text;
}

export function completesTextPart({ record }: { record: ExportRecord }): boolean {
  const part = textPartOf({ record });
  if (part === null) return true;
  return part.offset + textFieldOf({ record, field: part.field }).length === part.length;
}

function withoutTextPart({ record }: { record: ExportRecord }): ExportRecord {
  const { textPart, ...fields } = record;
  return fields;
}

type PendingRecord = { record: ExportRecord; field: string; length: number };
type JoinState = { whole: ExportRecord[]; pending: PendingRecord | null };

function withPart({
  state,
  record,
  field,
  length,
  text,
}: {
  state: JoinState;
  record: ExportRecord;
  field: string;
  length: number;
  text: string;
}): JoinState {
  const updated = { ...record, [field]: text };
  if (text.length === length) return { whole: [...state.whole, updated], pending: null };
  return { whole: state.whole, pending: { record: updated, field, length } };
}

function joinedPart({ state, record, part }: { state: JoinState; record: ExportRecord; part: ExportTextPart }): JoinState {
  const partText = textFieldOf({ record, field: part.field });
  if (part.offset === 0) {
    if (state.pending !== null) throw new Error(EXPORT_PARTS_INCOMPLETE_MESSAGE);
    return withPart({ state, record: withoutTextPart({ record }), field: part.field, length: part.length, text: partText });
  }
  if (state.pending === null || textFieldOf({ record: state.pending.record, field: part.field }).length !== part.offset)
    throw new Error(EXPORT_PARTS_ORDER_MESSAGE);
  const text = textFieldOf({ record: state.pending.record, field: part.field }) + partText;
  return withPart({
    state: { whole: state.whole, pending: null },
    record: state.pending.record,
    field: part.field,
    length: part.length,
    text,
  });
}

export function joinExportTextParts<Kind extends ExportRecord>({ records }: { records: Kind[] }): Kind[] {
  const joined = records.reduce<JoinState>(
    (state, record) => {
      const part = textPartOf({ record });
      if (part === null) {
        if (state.pending !== null) throw new Error(EXPORT_PARTS_INCOMPLETE_MESSAGE);
        return { whole: [...state.whole, record], pending: null };
      }
      return joinedPart({ state, record, part });
    },
    { whole: [], pending: null },
  );
  if (joined.pending !== null) throw new Error(EXPORT_PARTS_INCOMPLETE_MESSAGE);
  return joined.whole as Kind[];
}
