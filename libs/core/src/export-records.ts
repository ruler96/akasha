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
}

export type ExportRecord = { record: ExportRecordKind } & Record<string, unknown>;
export type ExportCounts = Record<ExportRecordKind, number>;
export type ExportPage = { records: ExportRecord[]; nextCursor: string | null; counts: ExportCounts | null };

type ExportRow = Record<string, unknown> & { position: number };
type ExportPosition = { record: ExportRecordKind; position: number };
type ExportTable = { table: string; from: string; columns: string };

const EXPORT_ORDER = Object.values(ExportRecordKind);
const FIRST_EXPORT_RECORD = ExportRecordKind.Box;
const EXPORT_OWNER_ONLY_MESSAGE = 'Export is owner only';
const EXPORT_CURSOR_MESSAGE = 'Invalid export cursor';
const exportPositionSchema = z.object({ record: z.enum(ExportRecordKind), position: z.number().int().nonnegative() });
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
};

function assertOwner({ scope }: { scope: GrantScope }): void {
  if (scope.role !== AgentRole.Owner) throw new Error(EXPORT_OWNER_ONLY_MESSAGE);
}

export function exportRowsStatement({
  scope,
  record,
  afterPosition,
  limit,
}: {
  scope: GrantScope;
  record: ExportRecordKind;
  afterPosition: number;
  limit: number;
}): SqlStatement {
  assertOwner({ scope });
  const { from, columns } = EXPORT_TABLES[record];
  return {
    sql: `SELECT t.rowid AS position, ${columns} FROM ${from} WHERE t.rowid > ? ORDER BY t.rowid LIMIT ?`,
    params: [afterPosition, limit],
  };
}

export function exportCountStatement({ scope, record }: { scope: GrantScope; record: ExportRecordKind }): SqlStatement {
  assertOwner({ scope });
  return { sql: `SELECT COUNT(*) AS total FROM ${EXPORT_TABLES[record].table}`, params: [] };
}

export function encodeExportCursor({ position }: { position: ExportPosition }): string {
  return btoa(JSON.stringify(position));
}

export function decodeExportCursor({ cursor }: { cursor: string }): ExportPosition {
  try {
    return exportPositionSchema.parse(JSON.parse(atob(cursor)));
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

async function exportCounts({ database, scope }: { database: SqlDatabase; scope: GrantScope }): Promise<ExportCounts> {
  const totals = await Promise.all(
    EXPORT_ORDER.map(async (record) => {
      const row = await database.first<{ total: number }>(exportCountStatement({ scope, record }));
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
  start: ExportPosition;
  limit: number;
  byteBudget: number;
  gathered: ExportRecord[];
}): Promise<{ records: ExportRecord[]; next: ExportPosition | null }> {
  const remaining = limit - gathered.length;
  const rows = await database.all<ExportRow>(
    exportRowsStatement({ scope, record: start.record, afterPosition: start.position, limit: remaining + 1 }),
  );
  const candidates = rows.slice(0, remaining);
  const fittingCount = countFitting({ rows: candidates, byteBudget, isFirstInPage: gathered.length === 0 });
  const taken = candidates.slice(0, fittingCount);
  const records = [...gathered, ...taken.map((row) => recordOf({ record: start.record, row }))];
  const lastTaken = taken.at(-1);
  const resumeAt = lastTaken === undefined ? start : { record: start.record, position: lastTaken.position };
  const isCutByBudget = fittingCount < candidates.length;
  const hasMoreInRecord = rows.length > remaining;
  if (isCutByBudget || hasMoreInRecord) return { records, next: resumeAt };
  const nextRecord = EXPORT_ORDER[EXPORT_ORDER.indexOf(start.record) + 1];
  if (nextRecord === undefined) return { records, next: null };
  const nextStart = { record: nextRecord, position: 0 };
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
  const start = cursor === null ? { record: FIRST_EXPORT_RECORD, position: 0 } : decodeExportCursor({ cursor });
  const counts = cursor === null ? await exportCounts({ database, scope }) : null;
  const { records, next } = await gather({ database, scope, start, limit, byteBudget, gathered: [] });
  return { records, nextCursor: next === null ? null : encodeExportCursor({ position: next }), counts };
}
