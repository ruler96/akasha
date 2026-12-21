import { z } from 'zod';
import { AgentRole } from './contract';
import type { GrantScope } from './boxes';
import type { SqlDatabase, SqlStatement } from './sql-database';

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

type ExportRow = Record<string, unknown> & { position: number };
type ExportMarks = Record<ExportRecordKind, number>;
type ExportCursor = { record: ExportRecordKind; position: number; marks: ExportMarks };
type ExportTable = { table: string; from: string; columns: string };

const EXPORT_ORDER = Object.values(ExportRecordKind);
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

const EXPORT_TABLES: Record<ExportRecordKind, ExportTable> = {
  [ExportRecordKind.Box]: {
    table: 'boxes',
    from: 'boxes t',
    columns: `t.id AS id, t.slug AS slug, t.name AS name, t.description AS description, t.domain AS domain, t.sensitivity AS sensitivity,
      t.restricted AS restricted, t.created_at AS createdAt, t.archived_at AS archivedAt`,
  },
  [ExportRecordKind.Source]: {
    table: 'sources',
    from: 'sources t LEFT JOIN enrichment_queue q ON q.source_id = t.id',
    columns: `t.id AS id, t.media_type AS mediaType, t.content_hash AS contentHash, t.r2_key AS storageKey, t.ingested_at AS ingestedAt,
      t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId, t.injection_suspected AS injectionSuspected, t.title AS title,
      t.occurred_at AS occurredAt, t.url AS url, t.intake_model AS intakeModel, t.divergences AS divergences,
      t.original_date AS originalDate, t.external_reference AS externalReference, t.superseded_by AS supersededBy,
      t.part_of_source_id AS partOfSourceId, t.part_index AS partIndex,
      q.text AS text, q.status AS queueStatus, q.queued_at AS queuedAt`,
  },
  [ExportRecordKind.Evidence]: {
    table: 'evidence',
    from: 'evidence t',
    columns: `t.id AS id, t.source_id AS sourceId, t.kind AS evidenceKind, t.quote AS quote, t.span_start AS spanStart, t.span_end AS spanEnd,
      t.entity_id AS entityId, t.iso_date AS isoDate, t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Entity]: {
    table: 'entities',
    from: 'entities t',
    columns: `t.id AS id, t.canonical_name AS canonicalName, t.kind AS entityKind, t.origin_source_id AS originSourceId,
      t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Alias]: {
    table: 'entity_aliases',
    from: 'entity_aliases t',
    columns: `t.normalized_alias AS normalizedAlias, t.alias AS alias, t.entity_id AS entityId, t.origin_source_id AS originSourceId,
      t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.IdentityLink]: {
    table: 'identity_links',
    from: 'identity_links t',
    columns: 't.entity_a_id AS entityAId, t.entity_b_id AS entityBId, t.confirmed_at AS confirmedAt',
  },
  [ExportRecordKind.Fact]: {
    table: 'facts',
    from: 'facts t',
    columns: `t.id AS id, t.subject_entity_id AS subjectEntityId, t.predicate AS predicate, t.object_text AS objectText,
      t.object_entity_id AS objectEntityId, t.valid_from AS validFrom, t.valid_to AS validTo, t.superseded_by AS supersededBy,
      t.confidence AS confidence, t.origin_model AS originModel, t.status AS status, t.source_id AS sourceId, t.evidence_id AS evidenceId,
      t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Edge]: {
    table: 'edges',
    from: 'edges t',
    columns: `t.id AS id, t.from_entity_id AS fromEntityId, t.to_entity_id AS toEntityId, t.relation AS relation, t.label AS label,
      t.valid_from AS validFrom, t.valid_to AS validTo, t.confidence AS confidence, t.origin_model AS originModel, t.status AS status,
      t.evidence AS evidence, t.source_id AS sourceId, t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Commitment]: {
    table: 'commitments',
    from: 'commitments t',
    columns: `t.id AS id, t.owner_entity_id AS ownerEntityId, t.description AS description, t.due_date AS dueDate, t.status AS status,
      t.source_id AS sourceId, t.evidence_id AS evidenceId, t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.SourceMedia]: {
    table: 'source_media',
    from: 'source_media t JOIN media m ON m.sha256 = t.sha256',
    columns: 't.source_id AS sourceId, t.sha256 AS sha256, m.mime AS mime, m.size AS size',
  },
  [ExportRecordKind.MediaJob]: {
    table: 'media_jobs',
    from: 'media_jobs t',
    columns: `t.source_id AS sourceId, t.sha256 AS sha256, t.status AS status, t.attempts AS attempts, t.last_error AS lastError,
      t.extracted_characters AS extractedCharacters, t.held_text AS heldText, t.held_decision AS heldDecision,
      t.next_attempt_at AS nextAttemptAt, t.updated_at AS updatedAt`,
  },
  [ExportRecordKind.MediaPreparation]: {
    table: 'media_preparations',
    from: 'media_preparations t',
    columns: `t.original_sha256 AS originalSha256, t.status AS status, t.attempts AS attempts, t.uploaded_bytes AS uploadedBytes,
      t.next_attempt_at AS nextAttemptAt, t.last_error AS lastError, t.rendered_by AS renderedBy, t.updated_at AS updatedAt`,
  },
  [ExportRecordKind.MediaRendition]: {
    table: 'media_renditions',
    from: 'media_renditions t',
    columns: 't.original_sha256 AS originalSha256, t.rendition_sha256 AS renditionSha256',
  },
  [ExportRecordKind.Handoff]: {
    table: 'handoffs',
    from: 'handoffs t',
    columns: `t.id AS id, t.title AS title, t.goal AS goal, t.current_state AS currentState, t.decisions AS decisions,
      t.next_steps AS nextSteps, t.open_questions AS openQuestions, t.source_ids AS sourceIds, t.model AS model,
      t.target_hint AS targetHint, t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId,
      t.injection_suspected AS injectionSuspected, t.created_at AS createdAt, t.closed_at AS closedAt`,
  },
  [ExportRecordKind.HandoffPickup]: {
    table: 'handoff_pickups',
    from: 'handoff_pickups t',
    columns: 't.id AS id, t.handoff_id AS handoffId, t.model AS model, t.picked_up_at AS pickedUpAt',
  },
};

function assertOwner({ scope }: { scope: GrantScope }): void {
  if (scope.role !== AgentRole.Owner) throw new Error(EXPORT_OWNER_ONLY_MESSAGE);
}

export function exportRowsStatement({
  scope,
  record,
  afterPosition,
  throughPosition,
  limit,
}: {
  scope: GrantScope;
  record: ExportRecordKind;
  afterPosition: number;
  throughPosition: number;
  limit: number;
}): SqlStatement {
  assertOwner({ scope });
  const { from, columns } = EXPORT_TABLES[record];
  return {
    sql: `SELECT t.rowid AS position, ${columns} FROM ${from} WHERE t.rowid > ? AND t.rowid <= ? ORDER BY t.rowid LIMIT ?`,
    params: [afterPosition, throughPosition, limit],
  };
}

export function exportCountStatement({
  scope,
  record,
  throughPosition,
}: {
  scope: GrantScope;
  record: ExportRecordKind;
  throughPosition: number;
}): SqlStatement {
  assertOwner({ scope });
  return {
    sql: `SELECT COUNT(*) AS total FROM ${EXPORT_TABLES[record].from} WHERE t.rowid <= ?`,
    params: [throughPosition],
  };
}

export function exportMarkStatement({ scope, record }: { scope: GrantScope; record: ExportRecordKind }): SqlStatement {
  assertOwner({ scope });
  return { sql: `SELECT COALESCE(MAX(t.rowid), 0) AS mark FROM ${EXPORT_TABLES[record].table} t`, params: [] };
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

async function exportMarks({ database, scope }: { database: SqlDatabase; scope: GrantScope }): Promise<ExportMarks> {
  const marks = await Promise.all(
    EXPORT_ORDER.map(async (record) => {
      const row = await database.first<{ mark: number }>(exportMarkStatement({ scope, record }));
      if (row === null) throw new Error(`Mark missing: ${record}`);
      return [record, row.mark] as const;
    }),
  );
  return Object.fromEntries(marks) as ExportMarks;
}

async function exportCounts({
  database,
  scope,
  marks,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  marks: ExportMarks;
}): Promise<ExportCounts> {
  const totals = await Promise.all(
    EXPORT_ORDER.map(async (record) => {
      const row = await database.first<{ total: number }>(exportCountStatement({ scope, record, throughPosition: marks[record] }));
      if (row === null) throw new Error(`Count missing: ${record}`);
      return [record, row.total] as const;
    }),
  );
  return Object.fromEntries(totals) as ExportCounts;
}

async function gather({
  database,
  scope,
  start,
  limit,
  byteBudget,
  gathered,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  start: ExportCursor;
  limit: number;
  byteBudget: number;
  gathered: ExportRecord[];
}): Promise<{ records: ExportRecord[]; next: ExportCursor | null }> {
  const remaining = limit - gathered.length;
  const rows = await database.all<ExportRow>(
    exportRowsStatement({
      scope,
      record: start.record,
      afterPosition: start.position,
      throughPosition: start.marks[start.record],
      limit: remaining + 1,
    }),
  );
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
    database,
    scope,
    start: nextStart,
    limit,
    byteBudget: byteBudget - taken.map((row) => sizeOf({ row })).reduce((sum, size) => sum + size, 0),
    gathered: records,
  });
}

export async function exportPage({
  database,
  scope,
  cursor,
  limit,
  byteBudget,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  cursor: string | null;
  limit: number;
  byteBudget: number;
}): Promise<ExportPage> {
  assertOwner({ scope });
  if (cursor === null) {
    const marks = await exportMarks({ database, scope });
    const counts = await exportCounts({ database, scope, marks });
    const start = { record: FIRST_EXPORT_RECORD, position: 0, marks };
    const { records, next } = await gather({ database, scope, start, limit, byteBudget, gathered: [] });
    return pageOf({ records, next, counts });
  }
  const { records, next } = await gather({
    database,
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
