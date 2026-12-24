import {
  EXPORT_ORDER,
  ExportRecordKind,
  type ExportCounts,
  type ExportMarks,
  type ExportRepository,
  type ExportRow,
  type ExportRowsRequest,
  type GrantScope,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';

type ExportTable = { table: string; from: string; columns: string };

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
    table: 'evidence_unified',
    from: 'evidence_unified t',
    columns: `t.id AS id, t.source_id AS sourceId, t.kind AS evidenceKind, t.quote AS quote, t.span_start AS spanStart, t.span_end AS spanEnd,
      t.entity_id AS entityId, t.iso_date AS isoDate, t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Entity]: {
    table: 'entities_unified',
    from: 'entities_unified t',
    columns: 't.id AS id, t.created_at AS createdAt',
  },
  [ExportRecordKind.EntityName]: {
    table: 'entity_names',
    from: 'entity_names t',
    columns: `t.id AS id, t.entity_id AS entityId, t.name AS name, t.normalized_name AS normalizedName, t.kind AS kind,
      t.origin_source_id AS originSourceId, t.created_at AS createdAt, t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Alias]: {
    table: 'entity_aliases_unified',
    from: 'entity_aliases_unified t',
    columns: `t.id AS id, t.normalized_alias AS normalizedAlias, t.alias AS alias, t.entity_id AS entityId, t.origin_source_id AS originSourceId,
      t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Fact]: {
    table: 'facts_unified',
    from: 'facts_unified t',
    columns: `t.id AS id, t.subject_entity_id AS subjectEntityId, t.predicate AS predicate, t.object_text AS objectText,
      t.object_entity_id AS objectEntityId, t.valid_from AS validFrom, t.valid_to AS validTo, t.superseded_by AS supersededBy,
      t.confidence AS confidence, t.origin_model AS originModel, t.status AS status, t.source_id AS sourceId, t.evidence_id AS evidenceId,
      t.domain AS domain, t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.Edge]: {
    table: 'edges_unified',
    from: 'edges_unified t',
    columns: `t.id AS id, t.from_entity_id AS fromEntityId, t.to_entity_id AS toEntityId, t.relation AS relation, t.label AS label,
      t.valid_from AS validFrom, t.valid_to AS validTo, t.confidence AS confidence, t.origin_model AS originModel, t.status AS status,
      t.evidence AS evidence, t.source_id AS sourceId, t.review_origin AS reviewOrigin, t.domain AS domain, t.sensitivity AS sensitivity,
      t.box_id AS boxId`,
  },
  [ExportRecordKind.EdgeOrigin]: {
    table: 'edge_origins_unified',
    from: 'edge_origins_unified t',
    columns: 't.id AS id, t.edge_id AS edgeId, t.source_id AS sourceId, t.window_index AS windowIndex, t.window_sha256 AS windowSha256',
  },
  [ExportRecordKind.EdgeChunkJudgment]: {
    table: 'edge_chunk_judgments',
    from: 'edge_chunk_judgments t',
    columns: `t.source_id AS sourceId, t.window_index AS windowIndex, t.window_sha256 AS windowSha256, t.kind AS kind,
      t.injection_signal AS injectionSignal, t.stage AS stage, t.model AS model, t.prompt_version AS promptVersion, t.judged_at AS judgedAt`,
  },
  [ExportRecordKind.EntityRedirect]: {
    table: 'entity_redirects',
    from: 'entity_redirects t',
    columns: `t.from_entity_id AS fromEntityId, t.to_entity_id AS toEntityId, t.merge_origin AS mergeOrigin,
      t.review_state AS reviewState, t.migration_run AS migrationRun, t.created_at AS createdAt`,
  },
  [ExportRecordKind.MergeCandidate]: {
    table: 'entity_merge_candidates',
    from: 'entity_merge_candidates t',
    columns:
      't.entity_a_id AS entityAId, t.box_a_id AS boxAId, t.entity_b_id AS entityBId, t.box_b_id AS boxBId, t.reason AS reason, t.status AS status',
  },
  [ExportRecordKind.EntityIdReservation]: {
    table: 'entity_id_reservations',
    from: 'entity_id_reservations t',
    columns: 't.entity_id AS entityId, t.reason AS reason, t.created_at AS createdAt',
  },
  [ExportRecordKind.MergedEdgeArchive]: {
    table: 'merged_edge_archive',
    from: 'merged_edge_archive t',
    columns: `t.id AS id, t.merge_id AS mergeId, t.from_entity_id AS fromEntityId, t.to_entity_id AS toEntityId, t.relation AS relation,
      t.label AS label, t.valid_from AS validFrom, t.valid_to AS validTo, t.confidence AS confidence, t.origin_model AS originModel,
      t.status AS status, t.evidence AS evidence, t.source_id AS sourceId, t.review_origin AS reviewOrigin, t.domain AS domain,
      t.sensitivity AS sensitivity, t.box_id AS boxId`,
  },
  [ExportRecordKind.EntityMergeMove]: {
    table: 'entity_merge_moves',
    from: 'entity_merge_moves t',
    columns: `t.from_entity_id AS fromEntityId, t.moved_table AS movedTable, t.moved_row_id AS movedRowId, t.moved_column AS movedColumn,
      t.action AS action, t.before_json AS beforeJson, t.box_id AS boxId`,
  },
  [ExportRecordKind.Commitment]: {
    table: 'commitments_unified',
    from: 'commitments_unified t',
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
  [ExportRecordKind.HandoffAttachment]: {
    table: 'handoff_attachments',
    from: 'handoff_attachments t',
    columns: 't.id AS id, t.handoff_id AS handoffId, t.source_id AS sourceId',
  },
};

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
  const { from, columns } = EXPORT_TABLES[record];
  return {
    sql: `SELECT t.rowid AS position, ${columns} FROM ${from} WHERE t.rowid > ? AND t.rowid <= ? ORDER BY t.rowid LIMIT ?`,
    params: [afterPosition, throughPosition, limit],
  };
}

function exportCountStatement({
  scope,
  record,
  throughPosition,
}: {
  scope: GrantScope;
  record: ExportRecordKind;
  throughPosition: number;
}): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS total FROM ${EXPORT_TABLES[record].from} WHERE t.rowid <= ?`,
    params: [throughPosition],
  };
}

function exportMarkStatement({ scope, record }: { scope: GrantScope; record: ExportRecordKind }): SqlStatement {
  return { sql: `SELECT COALESCE(MAX(t.rowid), 0) AS mark FROM ${EXPORT_TABLES[record].table} t`, params: [] };
}

export function sqlExportRepository({ database }: { database: SqlDatabase }): ExportRepository {
  return {
    marks: async ({ scope }) => {
      const entries = await Promise.all(
        EXPORT_ORDER.map(async (record) => {
          const row = await database.first<{ mark: number }>(exportMarkStatement({ scope, record }));
          if (row === null) throw new Error(`Mark missing: ${record}`);
          return [record, row.mark] as const;
        }),
      );
      return Object.fromEntries(entries) as ExportMarks;
    },
    counts: async ({ scope, marks }) => {
      const totals = await Promise.all(
        EXPORT_ORDER.map(async (record) => {
          const row = await database.first<{ total: number }>(exportCountStatement({ scope, record, throughPosition: marks[record] }));
          if (row === null) throw new Error(`Count missing: ${record}`);
          return [record, row.total] as const;
        }),
      );
      return Object.fromEntries(totals) as ExportCounts;
    },
    rows: (request: ExportRowsRequest) => database.all<ExportRow>(exportRowsStatement(request)),
  };
}
