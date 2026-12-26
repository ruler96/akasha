import {
  type AnyRestoreRecord,
  EvidenceKind,
  ExportRecordKind,
  RestoreRecordConflictError,
  restoreIdentityOf,
  FACT_INDEX_SEPARATOR,
  EXPORT_FORMAT_VERSION,
  LEGACY_EXPORT_FORMAT_VERSION,
  type LegacyRestoreRecord,
  MILLISECONDS_PER_DAY,
  PREDICATE_SEPARATOR_CHARACTER,
  RESTORE_SESSION_LIFETIME_DAYS,
  MOVED_ROW_KIND,
  jsonReferencesOf,
  restoreOrdered,
  restoreLegacyRecordSchema,
  restoreRecordSchema,
  SearchKind,
  type RestoreRecord,
  type RestoreReference,
  type RestoreRepository,
  type RestoreTextPart,
  type RestoreTextPartKey,
  type StagedRestore,
} from '@akasha/core';
import { jsonInSql } from './json-in-sql';
import { registerMediaStatement, sourceMediaStatements } from './import-statements';
import { legacyCommitStatements } from './legacy-restore-statements';
import type { SqlDatabase } from './sql-database-port';
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
import type { Total } from './types/restore-repository.types';

const MISSING_TOTAL_MESSAGE = 'Restore count missing';

type ColumnValue = SqlParameter | RestoreReference | null;

const MAPPED_ID_SQL = '(SELECT new_id FROM restore_map WHERE kind = ? AND old_id = ?)';

const MAP_ID_FROM_LAST_INSERT_SQL = 'INSERT INTO restore_map (kind, old_id, new_id) VALUES (?, ?, last_insert_rowid())';

const SESSION_ROW_ID = 1;
const SESSION_REFUSED = 1;
const SESSION_NOT_REFUSED = 0;

function isReference(value: ColumnValue): value is RestoreReference {
  return typeof value === 'object' && value !== null;
}

function fragmentOf({ value }: { value: ColumnValue }): SqlStatement {
  if (isReference(value)) return { sql: MAPPED_ID_SQL, params: [value.kind, value.oldId] };
  return { sql: '?', params: [value] };
}

function reference({ kind, oldId }: { kind: ExportRecordKind; oldId: number | null }): ColumnValue {
  if (oldId === null) return null;
  return { kind, oldId };
}

function insertStatement({ table, values }: { table: string; values: Record<string, ColumnValue> }): SqlStatement {
  const entries = Object.entries(values);
  const fragments = entries.map(([, value]) => fragmentOf({ value }));
  return {
    sql: `INSERT INTO ${table} (${entries.map(([column]) => column).join(', ')}) VALUES (${fragments.map((fragment) => fragment.sql).join(', ')})`,
    params: fragments.flatMap((fragment) => fragment.params),
  };
}

function mapStatement({ kind, oldId }: RestoreReference): SqlStatement {
  return { sql: MAP_ID_FROM_LAST_INSERT_SQL, params: [kind, oldId] };
}

function scopeOf({ record }: { record: Extract<RestoreRecord, { sensitivity: unknown; boxId: number }> }): Record<string, ColumnValue> {
  return { domain: record.domain, sensitivity: record.sensitivity, box_id: reference({ kind: ExportRecordKind.Box, oldId: record.boxId }) };
}

function boxStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Box }> }): SqlStatement[] {
  return [
    {
      sql: `INSERT INTO boxes (slug, name, description, domain, sensitivity, restricted, created_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (slug) DO UPDATE SET name = excluded.name, description = excluded.description, restricted = excluded.restricted,
          created_at = excluded.created_at, archived_at = excluded.archived_at`,
      params: [
        record.slug,
        record.name,
        record.description,
        record.domain,
        record.sensitivity,
        record.restricted,
        record.createdAt,
        record.archivedAt,
      ],
    },
    {
      sql: 'INSERT INTO restore_map (kind, old_id, new_id) SELECT ?, ?, id FROM boxes WHERE slug = ?',
      params: [ExportRecordKind.Box, record.id, record.slug],
    },
  ];
}

function sourceStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Source }> }): SqlStatement[] {
  const source = insertStatement({
    table: 'sources',
    values: {
      id: record.id,
      media_type: record.mediaType,
      content_hash: record.contentHash,
      r2_key: record.storageKey,
      ingested_at: record.ingestedAt,
      injection_suspected: record.injectionSuspected,
      title: record.title,
      occurred_at: record.occurredAt,
      url: record.url,
      intake_model: record.intakeModel,
      divergences: record.divergences,
      original_date: record.originalDate,
      external_reference: record.externalReference,
      superseded_by: record.supersededBy,
      part_of_source_id: record.partOfSourceId,
      part_index: record.partIndex,
      ...scopeOf({ record }),
    },
  });
  const titleIndex = insertStatement({
    table: 'search_index',
    values: { text: record.title, kind: SearchKind.Title, reference: record.id, source_id: record.id, ...scopeOf({ record }) },
  });
  if (record.text === null) return [source, titleIndex];
  const queue = insertStatement({
    table: 'enrichment_queue',
    values: {
      source_id: record.id,
      text: record.text,
      status: record.queueStatus,
      queued_at: record.queuedAt,
      ...scopeOf({ record }),
    },
  });
  return [source, titleIndex, queue];
}

function evidenceStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Evidence }> }): SqlStatement[] {
  const evidence = insertStatement({
    table: 'evidence_unified',
    values: {
      source_id: record.sourceId,
      kind: record.evidenceKind,
      quote: record.quote,
      span_start: record.spanStart,
      span_end: record.spanEnd,
      entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.entityId }),
      iso_date: record.isoDate,
      ...scopeOf({ record }),
    },
  });
  const mapped = mapStatement({ kind: ExportRecordKind.Evidence, oldId: record.id });
  if (record.evidenceKind !== EvidenceKind.Excerpt) return [evidence, mapped];
  const index = insertStatement({
    table: 'search_index',
    values: {
      text: record.quote,
      kind: SearchKind.Excerpt,
      reference: { kind: ExportRecordKind.Evidence, oldId: record.id },
      source_id: record.sourceId,
      ...scopeOf({ record }),
    },
  });
  return [evidence, mapped, index];
}

function factStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Fact }> }): SqlStatement[] {
  const fact = insertStatement({
    table: 'facts_unified',
    values: {
      subject_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.subjectEntityId }),
      predicate: record.predicate,
      object_text: record.objectText,
      object_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.objectEntityId }),
      valid_from: record.validFrom,
      valid_to: record.validTo,
      superseded_by: null,
      confidence: record.confidence,
      origin_model: record.originModel,
      status: record.status,
      source_id: record.sourceId,
      evidence_id: reference({ kind: ExportRecordKind.Evidence, oldId: record.evidenceId }),
      ...scopeOf({ record }),
    },
  });
  const index: SqlStatement = {
    sql: `INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity, box_id)
      SELECT (SELECT n.name FROM entity_names n WHERE n.entity_id = f.subject_entity_id AND n.box_id = f.box_id ORDER BY n.created_at, n.normalized_name LIMIT 1) || ? || replace(f.predicate, ?, ?) || ? || f.object_text, ?, f.id, f.source_id, f.domain, f.sensitivity, f.box_id
      FROM facts_unified f WHERE f.id = ${MAPPED_ID_SQL}`,
    params: [
      FACT_INDEX_SEPARATOR,
      PREDICATE_SEPARATOR_CHARACTER,
      FACT_INDEX_SEPARATOR,
      FACT_INDEX_SEPARATOR,
      SearchKind.Fact,
      ExportRecordKind.Fact,
      record.id,
    ],
  };
  const supersession: SqlStatement[] =
    record.supersededBy === null
      ? []
      : [{ sql: 'INSERT INTO restore_pending (fact_old_id, target_old_id) VALUES (?, ?)', params: [record.id, record.supersededBy] }];
  return [fact, mapStatement({ kind: ExportRecordKind.Fact, oldId: record.id }), index, ...supersession];
}

function edgeStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Edge }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'edges_unified',
      values: {
        from_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.fromEntityId }),
        to_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.toEntityId }),
        relation: record.relation,
        label: record.label,
        valid_from: record.validFrom,
        valid_to: record.validTo,
        confidence: record.confidence,
        origin_model: record.originModel,
        status: record.status,
        evidence: record.evidence,
        source_id: record.sourceId,
        review_origin: record.reviewOrigin,
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.Edge, oldId: record.id }),
  ];
}

function edgeOriginStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.EdgeOrigin }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'edge_origins_unified',
      values: {
        edge_id: reference({ kind: ExportRecordKind.Edge, oldId: record.edgeId }),
        source_id: record.sourceId,
        window_index: record.windowIndex,
        window_sha256: record.windowSha256,
      },
    }),
    mapStatement({ kind: ExportRecordKind.EdgeOrigin, oldId: record.id }),
  ];
}

function edgeChunkJudgmentStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.EdgeChunkJudgment }>;
}): SqlStatement[] {
  return [
    insertStatement({
      table: 'edge_chunk_judgments',
      values: {
        source_id: record.sourceId,
        window_index: record.windowIndex,
        window_sha256: record.windowSha256,
        kind: record.kind,
        injection_signal: record.injectionSignal,
        stage: record.stage,
        model: record.model,
        prompt_version: record.promptVersion,
        judged_at: record.judgedAt,
      },
    }),
  ];
}

function entityRedirectStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.EntityRedirect }>;
}): SqlStatement[] {
  return [
    insertStatement({
      table: 'entity_redirects',
      values: {
        from_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.fromEntityId }),
        to_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.toEntityId }),
        merge_origin: record.mergeOrigin,
        review_state: record.reviewState,
        migration_run: record.migrationRun,
        created_at: record.createdAt,
      },
    }),
  ];
}

function entityIdReservationStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.EntityIdReservation }>;
}): SqlStatement[] {
  const reservedId: RestoreReference = { kind: ExportRecordKind.Entity, oldId: record.entityId };
  return [
    ...reserveIdStatements(reservedId),
    insertStatement({
      table: 'entity_id_reservations',
      values: { entity_id: reference(reservedId), reason: record.reason, created_at: record.createdAt },
    }),
  ];
}

function mergedEdgeArchiveStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.MergedEdgeArchive }>;
}): SqlStatement[] {
  const archivedEdge: RestoreReference = { kind: ExportRecordKind.Edge, oldId: record.id };
  return [
    ...reserveIdStatements(archivedEdge),
    insertStatement({
      table: 'merged_edge_archive',
      values: {
        id: reference(archivedEdge),
        merge_id: reference({ kind: ExportRecordKind.Entity, oldId: record.mergeId }),
        from_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.fromEntityId }),
        to_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.toEntityId }),
        relation: record.relation,
        label: record.label,
        valid_from: record.validFrom,
        valid_to: record.validTo,
        confidence: record.confidence,
        origin_model: record.originModel,
        status: record.status,
        evidence: record.evidence,
        source_id: record.sourceId,
        review_origin: record.reviewOrigin,
        ...scopeOf({ record }),
      },
    }),
  ];
}

function entityMergeMoveStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.EntityMergeMove }>;
}): SqlStatement[] {
  const movedKind = MOVED_ROW_KIND[record.movedTable];
  const json = jsonWithRestoredIds({ json: record.beforeJson, movedKind });
  return [
    ...reserveIdStatements({ kind: movedKind, oldId: record.movedRowId }),
    {
      sql: `INSERT INTO entity_merge_moves (from_entity_id, moved_table, moved_row_id, moved_column, action, before_json, box_id)
        VALUES (${MAPPED_ID_SQL}, ?, ${MAPPED_ID_SQL}, ?, ?, ${json.sql}, ${MAPPED_ID_SQL})`,
      params: [
        ExportRecordKind.Entity,
        record.fromEntityId,
        record.movedTable,
        movedKind,
        record.movedRowId,
        record.movedColumn,
        record.action,
        ...json.params,
        ExportRecordKind.Box,
        record.boxId,
      ],
    },
  ];
}

function mergeCandidateStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.MergeCandidate }>;
}): SqlStatement[] {
  return [
    insertStatement({
      table: 'entity_merge_candidates',
      values: {
        entity_a_id: reference({ kind: ExportRecordKind.Entity, oldId: record.entityAId }),
        box_a_id: reference({ kind: ExportRecordKind.Box, oldId: record.boxAId }),
        entity_b_id: reference({ kind: ExportRecordKind.Entity, oldId: record.entityBId }),
        box_b_id: reference({ kind: ExportRecordKind.Box, oldId: record.boxBId }),
        reason: record.reason,
        status: record.status,
      },
    }),
  ];
}

function entityStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Entity }> }): SqlStatement[] {
  return [
    insertStatement({ table: 'entities_unified', values: { created_at: record.createdAt } }),
    mapStatement({ kind: ExportRecordKind.Entity, oldId: record.id }),
  ];
}

function entityNameStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.EntityName }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'entity_names',
      values: {
        entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.entityId }),
        name: record.name,
        normalized_name: record.normalizedName,
        kind: record.kind,
        origin_source_id: record.originSourceId,
        created_at: record.createdAt,
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.EntityName, oldId: record.id }),
  ];
}

function aliasStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Alias }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'entity_aliases_unified',
      values: {
        normalized_alias: record.normalizedAlias,
        alias: record.alias,
        entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.entityId }),
        origin_source_id: record.originSourceId,
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.Alias, oldId: record.id }),
  ];
}

function commitmentStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Commitment }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'commitments_unified',
      values: {
        owner_entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.ownerEntityId }),
        description: record.description,
        due_date: record.dueDate,
        status: record.status,
        source_id: record.sourceId,
        evidence_id: reference({ kind: ExportRecordKind.Evidence, oldId: record.evidenceId }),
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.Commitment, oldId: record.id }),
  ];
}

function handoffStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Handoff }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'handoffs',
      values: {
        title: record.title,
        goal: record.goal,
        current_state: record.currentState,
        decisions: record.decisions,
        next_steps: record.nextSteps,
        open_questions: record.openQuestions,
        source_ids: record.sourceIds,
        model: record.model,
        target_hint: record.targetHint,
        injection_suspected: record.injectionSuspected,
        created_at: record.createdAt,
        closed_at: record.closedAt,
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.Handoff, oldId: record.id }),
  ];
}

function handoffPickupStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.HandoffPickup }>;
}): SqlStatement[] {
  return [
    insertStatement({
      table: 'handoff_pickups',
      values: {
        handoff_id: reference({ kind: ExportRecordKind.Handoff, oldId: record.handoffId }),
        model: record.model,
        picked_up_at: record.pickedUpAt,
      },
    }),
  ];
}

function restoredMediaStatements({
  record,
  at,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.SourceMedia }>;
  at: string;
}): SqlStatement[] {
  return [
    registerMediaStatement({ sha256: record.sha256, mime: record.mime, size: record.size, at }),
    ...sourceMediaStatements({ sourceId: record.sourceId, sha256s: [record.sha256] }),
  ];
}

function mediaJobStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.MediaJob }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'media_jobs',
      values: {
        source_id: record.sourceId,
        sha256: record.sha256,
        status: record.status,
        attempts: record.attempts,
        last_error: record.lastError,
        extracted_characters: record.extractedCharacters,
        held_text: record.heldText,
        held_decision: record.heldDecision,
        next_attempt_at: record.nextAttemptAt,
        updated_at: record.updatedAt,
      },
    }),
  ];
}

function mediaPreparationStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.MediaPreparation }>;
}): SqlStatement[] {
  return [
    insertStatement({
      table: 'media_preparations',
      values: {
        original_sha256: record.originalSha256,
        status: record.status,
        attempts: record.attempts,
        uploaded_bytes: record.uploadedBytes,
        next_attempt_at: record.nextAttemptAt,
        last_error: record.lastError,
        rendered_by: record.renderedBy,
        updated_at: record.updatedAt,
      },
    }),
  ];
}

function mediaRenditionStatements({
  record,
}: {
  record: Extract<RestoreRecord, { record: ExportRecordKind.MediaRendition }>;
}): SqlStatement[] {
  return [
    insertStatement({
      table: 'media_renditions',
      values: { original_sha256: record.originalSha256, rendition_sha256: record.renditionSha256 },
    }),
  ];
}

const RESERVABLE_ID_TABLES: Partial<Record<ExportRecordKind, string>> = {
  [ExportRecordKind.Entity]: 'entities_unified',
  [ExportRecordKind.EntityName]: 'entity_names',
  [ExportRecordKind.Alias]: 'entity_aliases_unified',
  [ExportRecordKind.EdgeOrigin]: 'edge_origins_unified',
  [ExportRecordKind.Edge]: 'edges_unified',
};

function reserveIdStatements({ kind, oldId }: RestoreReference): SqlStatement[] {
  const tableName = RESERVABLE_ID_TABLES[kind];
  if (tableName === undefined) return [];
  return [
    {
      sql: 'INSERT INTO sqlite_sequence (name, seq) SELECT ?, 0 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = ?)',
      params: [tableName, tableName],
    },
    {
      sql: 'UPDATE sqlite_sequence SET seq = seq + 1 WHERE name = ? AND NOT EXISTS (SELECT 1 FROM restore_map WHERE kind = ? AND old_id = ?)',
      params: [tableName, kind, oldId],
    },
    {
      sql: 'INSERT INTO restore_map (kind, old_id, new_id) SELECT ?, ?, seq FROM sqlite_sequence WHERE name = ? AND NOT EXISTS (SELECT 1 FROM restore_map WHERE kind = ? AND old_id = ?)',
      params: [kind, oldId, tableName, kind, oldId],
    },
  ];
}

function jsonWithRestoredIds({ json, movedKind }: { json: string; movedKind: ExportRecordKind }): SqlStatement {
  const references = jsonReferencesOf({ json, movedKind });
  return {
    sql: references.reduce((expression, { key }) => `json_set(${expression}, '$.${key}', ${MAPPED_ID_SQL})`, '?'),
    params: [json, ...references.flatMap(({ kind, oldId }) => [kind, oldId])],
  };
}

function statementsOf({ record, at }: { record: RestoreRecord; at: string }): SqlStatement[] {
  if (record.record === ExportRecordKind.Box) return boxStatements({ record });
  if (record.record === ExportRecordKind.Source) return sourceStatements({ record });
  if (record.record === ExportRecordKind.Entity) return entityStatements({ record });
  if (record.record === ExportRecordKind.EntityName) return entityNameStatements({ record });
  if (record.record === ExportRecordKind.Evidence) return evidenceStatements({ record });
  if (record.record === ExportRecordKind.Alias) return aliasStatements({ record });
  if (record.record === ExportRecordKind.Fact) return factStatements({ record });
  if (record.record === ExportRecordKind.Edge) return edgeStatements({ record });
  if (record.record === ExportRecordKind.Commitment) return commitmentStatements({ record });
  if (record.record === ExportRecordKind.EdgeOrigin) return edgeOriginStatements({ record });
  if (record.record === ExportRecordKind.EdgeChunkJudgment) return edgeChunkJudgmentStatements({ record });
  if (record.record === ExportRecordKind.EntityRedirect) return entityRedirectStatements({ record });
  if (record.record === ExportRecordKind.MergeCandidate) return mergeCandidateStatements({ record });
  if (record.record === ExportRecordKind.EntityIdReservation) return entityIdReservationStatements({ record });
  if (record.record === ExportRecordKind.MergedEdgeArchive) return mergedEdgeArchiveStatements({ record });
  if (record.record === ExportRecordKind.EntityMergeMove) return entityMergeMoveStatements({ record });
  if (record.record === ExportRecordKind.MediaJob) return mediaJobStatements({ record });
  if (record.record === ExportRecordKind.MediaPreparation) return mediaPreparationStatements({ record });
  if (record.record === ExportRecordKind.MediaRendition) return mediaRenditionStatements({ record });
  if (record.record === ExportRecordKind.Handoff) return handoffStatements({ record });
  if (record.record === ExportRecordKind.HandoffPickup) return handoffPickupStatements({ record });
  return restoredMediaStatements({ record, at });
}

function mappedReferencesStatement({ kind, oldIds }: { kind: ExportRecordKind; oldIds: number[] }): SqlStatement {
  const oldIdCondition = jsonInSql({ column: 'old_id', values: oldIds });
  return {
    sql: `SELECT old_id AS oldId FROM restore_map WHERE kind = ? AND ${oldIdCondition.sql}
      UNION SELECT old_id AS oldId FROM restore_buffer WHERE kind = ? AND ${oldIdCondition.sql}`,
    params: [kind, ...oldIdCondition.params, kind, ...oldIdCondition.params],
  };
}

function restoreSessionStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS total FROM restore_session', params: [] };
}

function brainHasSourcesStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS total FROM sources', params: [] };
}

function openRestoreSessionStatement({
  at,
  formatVersion,
  isRefused,
}: {
  at: string;
  formatVersion: number;
  isRefused: boolean;
}): SqlStatement {
  return {
    sql: 'INSERT INTO restore_session (id, started_at, format_version, refused) VALUES (?, ?, ?, ?)',
    params: [SESSION_ROW_ID, at, formatVersion, isRefused ? SESSION_REFUSED : SESSION_NOT_REFUSED],
  };
}

function definedKindOf({ record }: { record: AnyRestoreRecord }): string {
  if (record.record === ExportRecordKind.EntityIdReservation) return ExportRecordKind.Entity;
  return record.record;
}

function oldIdOf({ record }: { record: AnyRestoreRecord }): number | null {
  if (record.record === ExportRecordKind.EntityIdReservation) return record.entityId;
  if (!('id' in record)) return null;
  if (typeof record.id !== 'number') return null;
  return record.id;
}

function sourceIdOf({ record }: { record: AnyRestoreRecord }): string | null {
  if (record.record === ExportRecordKind.Source) return record.id;
  if (!('sourceId' in record)) return null;
  return record.sourceId;
}

function conflictingBufferedStatement({ identity, json }: { identity: string; json: string }): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS total FROM restore_buffer WHERE identity = ? AND record_json <> ?',
    params: [identity, json],
  };
}

function hasConflictingBatchIdentities({ identities }: { identities: { identity: string; json: string }[] }): boolean {
  return identities.some((entry) =>
    identities.some((other) => other !== entry && other.identity === entry.identity && other.json !== entry.json),
  );
}

function bufferedRecordStatements({ records }: { records: AnyRestoreRecord[] }): SqlStatement[] {
  return records.map((record) => {
    const json = JSON.stringify(record);
    const kind = definedKindOf({ record });
    const oldId = oldIdOf({ record });
    return {
      sql: `INSERT INTO restore_buffer (record_json, kind, old_id, source_id, identity)
        SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM restore_buffer WHERE record_json = ?)`,
      params: [json, kind, oldId, sourceIdOf({ record }), restoreIdentityOf({ record }), json],
    };
  });
}

function stageTextPartStatement({ part }: { part: RestoreTextPart }): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO restore_part (record_kind, old_id, part_offset, part_length, record_json) VALUES (?, ?, ?, ?, ?)',
    params: [part.record, String(part.id), part.textPart.offset, part.textPart.length, JSON.stringify(part)],
  };
}

function stagedTextPartsStatement({ kind, oldId }: RestoreTextPartKey): SqlStatement {
  return {
    sql: 'SELECT record_json AS recordJson FROM restore_part WHERE record_kind = ? AND old_id = ? ORDER BY part_offset',
    params: [kind, oldId],
  };
}

function stagedTextPartCountStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS total FROM restore_part', params: [] };
}

function discardTextPartsStatement({ kind, oldId }: RestoreTextPartKey): SqlStatement {
  return { sql: 'DELETE FROM restore_part WHERE record_kind = ? AND old_id = ?', params: [kind, oldId] };
}

function resolvedSupersessionsSql(): string {
  return `SELECT fact.new_id AS factId, target.new_id AS targetId FROM restore_pending pending
    JOIN restore_map fact ON fact.kind = ? AND fact.old_id = pending.fact_old_id
    JOIN restore_map target ON target.kind = ? AND target.old_id = pending.target_old_id`;
}

function resolveSupersessionStatements(): SqlStatement[] {
  const kinds = [ExportRecordKind.Fact, ExportRecordKind.Fact];
  return [
    {
      sql: `UPDATE facts_unified SET superseded_by = (SELECT resolved.targetId FROM (${resolvedSupersessionsSql()}) resolved WHERE resolved.factId = facts_unified.id)
        WHERE id IN (SELECT resolved.factId FROM (${resolvedSupersessionsSql()}) resolved)`,
      params: [...kinds, ...kinds],
    },
    {
      sql: 'DELETE FROM restore_pending WHERE target_old_id IN (SELECT old_id FROM restore_map WHERE kind = ?)',
      params: [ExportRecordKind.Fact],
    },
  ];
}

function recordStatements({ records, at }: { records: RestoreRecord[]; at: string }): SqlStatement[] {
  return restoreOrdered({ records }).flatMap((record) => statementsOf({ record, at }));
}

export function restoreBatchStatements({ records, at }: { records: RestoreRecord[]; at: string }): SqlStatement[] {
  return [...recordStatements({ records, at }), ...resolveSupersessionStatements()];
}

function closeRestoreStatements(): SqlStatement[] {
  return ['restore_buffer', 'restore_part', 'restore_pending', 'restore_map', 'restore_session'].map((table) => ({
    sql: `DELETE FROM ${table}`,
    params: [],
  }));
}

const SHARED_LEGACY_KINDS: AnyRestoreRecord['record'][] = [
  ExportRecordKind.Box,
  ExportRecordKind.Source,
  ExportRecordKind.SourceMedia,
  ExportRecordKind.MediaJob,
  ExportRecordKind.MediaPreparation,
  ExportRecordKind.MediaRendition,
  ExportRecordKind.Handoff,
  ExportRecordKind.HandoffPickup,
];

function sharedRecordsOf({ records }: { records: LegacyRestoreRecord[] }): RestoreRecord[] {
  return records.flatMap((record) => (SHARED_LEGACY_KINDS.includes(record.record) ? [restoreRecordSchema.parse(record)] : []));
}

export function sqlRestoreRepository({ database }: { database: SqlDatabase }): RestoreRepository {
  async function totalOf({ statement }: { statement: SqlStatement }): Promise<number> {
    const row = await database.first<Total>(statement);
    if (row === null) throw new Error(MISSING_TOTAL_MESSAGE);
    return row.total;
  }

  async function stagedRestoreOf(): Promise<StagedRestore> {
    const rows = await database.all<{ recordJson: string }>({
      sql: 'SELECT record_json AS recordJson FROM restore_buffer ORDER BY position',
      params: [],
    });
    const session = await database.first<{ formatVersion: number | null }>({
      sql: 'SELECT format_version AS formatVersion FROM restore_session',
      params: [],
    });
    if (session !== null && session.formatVersion === LEGACY_EXPORT_FORMAT_VERSION) {
      return {
        formatVersion: LEGACY_EXPORT_FORMAT_VERSION,
        records: rows.map((row) => restoreLegacyRecordSchema.parse(JSON.parse(row.recordJson))),
      };
    }
    return {
      formatVersion: EXPORT_FORMAT_VERSION,
      records: rows.map((row) => restoreRecordSchema.parse(JSON.parse(row.recordJson))),
    };
  }

  return {
    abandonExpiredSession: async ({ at }) => {
      const session = await database.first<{ startedAt: string }>({
        sql: 'SELECT started_at AS startedAt FROM restore_session',
        params: [],
      });
      if (session === null) return;
      const expiresAt = Date.parse(session.startedAt) + RESTORE_SESSION_LIFETIME_DAYS * MILLISECONDS_PER_DAY;
      if (Date.parse(at) < expiresAt) return;
      await database.transaction(closeRestoreStatements());
    },
    isSessionOpen: async () => (await totalOf({ statement: restoreSessionStatement() })) > 0,
    sessionFormatVersion: async () => {
      const session = await database.first<{ formatVersion: number | null }>({
        sql: 'SELECT format_version AS formatVersion FROM restore_session',
        params: [],
      });
      return session === null ? null : session.formatVersion;
    },
    isSessionRefused: async () => {
      const session = await database.first<{ refused: number }>({
        sql: 'SELECT refused FROM restore_session',
        params: [],
      });
      return session !== null && session.refused === SESSION_REFUSED;
    },
    refuseRestore: async ({ at, formatVersion }) => {
      await database.transaction([...closeRestoreStatements(), openRestoreSessionStatement({ at, formatVersion, isRefused: true })]);
    },
    hasSources: async () => (await totalOf({ statement: brainHasSourcesStatement() })) > 0,
    mappedOldIds: async ({ kind, oldIds }) => {
      const rows = await database.all<{ oldId: number }>(mappedReferencesStatement({ kind, oldIds }));
      return rows.map((row) => row.oldId);
    },
    stageBatch: async ({ records, at, isSessionOpen, formatVersion }) => {
      const identities = records.flatMap((record) => {
        const identity = restoreIdentityOf({ record });
        return identity === null ? [] : [{ identity, json: JSON.stringify(record) }];
      });
      if (hasConflictingBatchIdentities({ identities })) throw new RestoreRecordConflictError();
      const bufferedConflicts = await Promise.all(identities.map((entry) => totalOf({ statement: conflictingBufferedStatement(entry) })));
      if (bufferedConflicts.some((total) => total > 0)) throw new RestoreRecordConflictError();
      const openStatements = isSessionOpen ? [] : [openRestoreSessionStatement({ at, formatVersion, isRefused: false })];
      await database.transaction([...openStatements, ...bufferedRecordStatements({ records })]);
    },
    stageTextParts: async ({ parts }) => {
      await database.transaction(parts.map((part) => stageTextPartStatement({ part })));
    },
    stagedTextPartsOf: async ({ kind, oldId }) => {
      const rows = await database.all<{ recordJson: string }>(stagedTextPartsStatement({ kind, oldId }));
      return rows.map((row) => row.recordJson);
    },
    stagedTextPartCount: async () => totalOf({ statement: stagedTextPartCountStatement() }),
    discardTextParts: async ({ kind, oldId }) => {
      await database.transaction([discardTextPartsStatement({ kind, oldId })]);
    },
    stagedRestore: stagedRestoreOf,
    discardRestore: async () => {
      await database.transaction(closeRestoreStatements());
    },
    commit: async ({ at }) => {
      const staged = await stagedRestoreOf();
      const statements =
        staged.formatVersion === LEGACY_EXPORT_FORMAT_VERSION
          ? [
              ...recordStatements({ records: sharedRecordsOf({ records: staged.records }), at }),
              ...legacyCommitStatements({ records: staged.records }),
              ...resolveSupersessionStatements(),
            ]
          : restoreBatchStatements({ records: staged.records, at });
      await database.transaction([...statements, ...closeRestoreStatements()]);
    },
  };
}
