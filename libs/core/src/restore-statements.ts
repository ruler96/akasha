import { EvidenceKind, SearchKind } from './graph-enums';
import { registerMediaStatement, sourceMediaStatements } from './import-statements';
import { FACT_INDEX_SEPARATOR, PREDICATE_SEPARATOR_CHARACTER } from './constants';
import { ExportRecordKind } from './export-records';
import type { RestoreRecord } from './restore-records';
import type { SqlParameter, SqlStatement } from './sql-database';

export type RestoreReference = { kind: ExportRecordKind; oldId: number };

type ColumnValue = SqlParameter | RestoreReference | null;

const RESTORE_ORDER = [
  ExportRecordKind.Box,
  ExportRecordKind.Source,
  ExportRecordKind.Entity,
  ExportRecordKind.Evidence,
  ExportRecordKind.Alias,
  ExportRecordKind.IdentityLink,
  ExportRecordKind.Fact,
  ExportRecordKind.Edge,
  ExportRecordKind.Commitment,
  ExportRecordKind.SourceMedia,
  ExportRecordKind.MediaJob,
  ExportRecordKind.MediaPreparation,
  ExportRecordKind.MediaRendition,
  ExportRecordKind.Handoff,
  ExportRecordKind.HandoffPickup,
];
const MAPPED_ID_SQL = '(SELECT new_id FROM restore_map WHERE kind = ? AND old_id = ?)';
const MAP_ID_FROM_LAST_INSERT_SQL = 'INSERT INTO restore_map (kind, old_id, new_id) VALUES (?, ?, last_insert_rowid())';
const SESSION_ROW_ID = 1;
const MAPPED_KINDS = [
  ExportRecordKind.Box,
  ExportRecordKind.Entity,
  ExportRecordKind.Evidence,
  ExportRecordKind.Fact,
  ExportRecordKind.Edge,
  ExportRecordKind.Commitment,
  ExportRecordKind.Handoff,
];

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

function scopeOf({ record }: { record: Extract<RestoreRecord, { boxId: number }> }): Record<string, ColumnValue> {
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
    table: 'evidence',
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
    table: 'facts',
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
      SELECT e.canonical_name || ? || replace(f.predicate, ?, ?) || ? || f.object_text, ?, f.id, f.source_id, f.domain, f.sensitivity, f.box_id
      FROM facts f JOIN entities e ON e.id = f.subject_entity_id WHERE f.id = ${MAPPED_ID_SQL}`,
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
      table: 'edges',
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
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.Edge, oldId: record.id }),
  ];
}

function entityStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Entity }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'entities',
      values: {
        canonical_name: record.canonicalName,
        kind: record.entityKind,
        origin_source_id: record.originSourceId,
        ...scopeOf({ record }),
      },
    }),
    mapStatement({ kind: ExportRecordKind.Entity, oldId: record.id }),
  ];
}

function aliasStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Alias }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'entity_aliases',
      values: {
        normalized_alias: record.normalizedAlias,
        alias: record.alias,
        entity_id: reference({ kind: ExportRecordKind.Entity, oldId: record.entityId }),
        origin_source_id: record.originSourceId,
        ...scopeOf({ record }),
      },
    }),
  ];
}

function identityLinkStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.IdentityLink }> }): SqlStatement[] {
  const first = fragmentOf({ value: { kind: ExportRecordKind.Entity, oldId: record.entityAId } });
  const second = fragmentOf({ value: { kind: ExportRecordKind.Entity, oldId: record.entityBId } });
  return [
    {
      sql: `INSERT INTO identity_links (entity_a_id, entity_b_id, confirmed_at) VALUES (MIN(${first.sql}, ${second.sql}), MAX(${first.sql}, ${second.sql}), ?)`,
      params: [...first.params, ...second.params, ...first.params, ...second.params, record.confirmedAt],
    },
  ];
}

function commitmentStatements({ record }: { record: Extract<RestoreRecord, { record: ExportRecordKind.Commitment }> }): SqlStatement[] {
  return [
    insertStatement({
      table: 'commitments',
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

function statementsOf({ record, at }: { record: RestoreRecord; at: string }): SqlStatement[] {
  if (record.record === ExportRecordKind.Box) return boxStatements({ record });
  if (record.record === ExportRecordKind.Source) return sourceStatements({ record });
  if (record.record === ExportRecordKind.Entity) return entityStatements({ record });
  if (record.record === ExportRecordKind.Evidence) return evidenceStatements({ record });
  if (record.record === ExportRecordKind.Alias) return aliasStatements({ record });
  if (record.record === ExportRecordKind.IdentityLink) return identityLinkStatements({ record });
  if (record.record === ExportRecordKind.Fact) return factStatements({ record });
  if (record.record === ExportRecordKind.Edge) return edgeStatements({ record });
  if (record.record === ExportRecordKind.Commitment) return commitmentStatements({ record });
  if (record.record === ExportRecordKind.MediaJob) return mediaJobStatements({ record });
  if (record.record === ExportRecordKind.MediaPreparation) return mediaPreparationStatements({ record });
  if (record.record === ExportRecordKind.MediaRendition) return mediaRenditionStatements({ record });
  if (record.record === ExportRecordKind.Handoff) return handoffStatements({ record });
  if (record.record === ExportRecordKind.HandoffPickup) return handoffPickupStatements({ record });
  return restoredMediaStatements({ record, at });
}

function boxReferenceOf({ record }: { record: Extract<RestoreRecord, { boxId: number }> }): RestoreReference {
  return { kind: ExportRecordKind.Box, oldId: record.boxId };
}

function entityReferences({ ids }: { ids: (number | null)[] }): RestoreReference[] {
  return ids.flatMap((oldId) => (oldId === null ? [] : [{ kind: ExportRecordKind.Entity, oldId }]));
}

function evidenceReferences({ ids }: { ids: (number | null)[] }): RestoreReference[] {
  return ids.flatMap((oldId) => (oldId === null ? [] : [{ kind: ExportRecordKind.Evidence, oldId }]));
}

function referencesOf({ record }: { record: RestoreRecord }): RestoreReference[] {
  if (
    record.record === ExportRecordKind.Box ||
    record.record === ExportRecordKind.SourceMedia ||
    record.record === ExportRecordKind.MediaJob ||
    record.record === ExportRecordKind.MediaPreparation ||
    record.record === ExportRecordKind.MediaRendition
  )
    return [];
  if (record.record === ExportRecordKind.IdentityLink) return entityReferences({ ids: [record.entityAId, record.entityBId] });
  if (record.record === ExportRecordKind.HandoffPickup) return [{ kind: ExportRecordKind.Handoff, oldId: record.handoffId }];
  const box = boxReferenceOf({ record });
  if (record.record === ExportRecordKind.Evidence) return [box, ...entityReferences({ ids: [record.entityId] })];
  if (record.record === ExportRecordKind.Alias) return [box, ...entityReferences({ ids: [record.entityId] })];
  if (record.record === ExportRecordKind.Fact) {
    return [
      box,
      ...entityReferences({ ids: [record.subjectEntityId, record.objectEntityId] }),
      ...evidenceReferences({ ids: [record.evidenceId] }),
    ];
  }
  if (record.record === ExportRecordKind.Edge) return [box, ...entityReferences({ ids: [record.fromEntityId, record.toEntityId] })];
  if (record.record === ExportRecordKind.Commitment) {
    return [box, ...entityReferences({ ids: [record.ownerEntityId] }), ...evidenceReferences({ ids: [record.evidenceId] })];
  }
  return [box];
}

function definitionOf({ record }: { record: RestoreRecord }): RestoreReference[] {
  const isMapped = MAPPED_KINDS.includes(record.record);
  if (!isMapped || !('id' in record) || typeof record.id !== 'number') return [];
  return [{ kind: record.record, oldId: record.id }];
}

function keyOf({ kind, oldId }: RestoreReference): string {
  return `${kind}:${oldId}`;
}

export function restoreOrdered({ records }: { records: RestoreRecord[] }): RestoreRecord[] {
  return RESTORE_ORDER.flatMap((kind) => records.filter((record) => record.record === kind));
}

export function restoreExternalReferences({ records }: { records: RestoreRecord[] }): RestoreReference[] {
  const defined = new Set(records.flatMap((record) => definitionOf({ record })).map((entry) => keyOf(entry)));
  const needed = new Map(
    records
      .flatMap((record) => referencesOf({ record }))
      .filter((entry) => !defined.has(keyOf(entry)))
      .map((entry) => [keyOf(entry), entry]),
  );
  return [...needed.values()];
}

export function mappedReferencesStatement({ kind, oldIds }: { kind: ExportRecordKind; oldIds: number[] }): SqlStatement {
  return {
    sql: `SELECT old_id AS oldId FROM restore_map WHERE kind = ? AND old_id IN (${oldIds.map(() => '?').join(', ')})`,
    params: [kind, ...oldIds],
  };
}

export function restoreSessionStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS total FROM restore_session', params: [] };
}

export function brainHasSourcesStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS total FROM sources', params: [] };
}

export function openRestoreSessionStatement({ at }: { at: string }): SqlStatement {
  return { sql: 'INSERT INTO restore_session (id, started_at) VALUES (?, ?)', params: [SESSION_ROW_ID, at] };
}

export function pendingSupersessionStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS total FROM restore_pending', params: [] };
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
      sql: `UPDATE facts SET superseded_by = (SELECT resolved.targetId FROM (${resolvedSupersessionsSql()}) resolved WHERE resolved.factId = facts.id)
        WHERE id IN (SELECT resolved.factId FROM (${resolvedSupersessionsSql()}) resolved)`,
      params: [...kinds, ...kinds],
    },
    {
      sql: 'DELETE FROM restore_pending WHERE target_old_id IN (SELECT old_id FROM restore_map WHERE kind = ?)',
      params: [ExportRecordKind.Fact],
    },
  ];
}

export function restoreBatchStatements({ records, at }: { records: RestoreRecord[]; at: string }): SqlStatement[] {
  return [...restoreOrdered({ records }).flatMap((record) => statementsOf({ record, at })), ...resolveSupersessionStatements()];
}

export function closeRestoreStatements(): SqlStatement[] {
  return ['restore_pending', 'restore_map', 'restore_session'].map((table) => ({ sql: `DELETE FROM ${table}`, params: [] }));
}
