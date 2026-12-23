import {
  EvidenceKind,
  EntityRole,
  ExportRecordKind,
  FACT_INDEX_SEPARATOR,
  LEGACY_STAGING_TABLE_NAMES,
  LIVE_LEGACY_TABLE_NAMES,
  LegacyExportRecordKind,
  type LegacyRestoreRecord,
  type LegacyTableNames,
  PREDICATE_SEPARATOR_CHARACTER,
  ReviewOrigin,
  SearchKind,
  type SqlParameter,
  type SqlStatement,
  unifiedEntitiesMigrationSql,
} from '@akasha/core';

type Scope = { domain: string; sensitivity: string; boxId: number };

const STAGED_KEYS: (keyof LegacyTableNames)[] = [
  'entities',
  'entityAliases',
  'evidence',
  'facts',
  'commitments',
  'edges',
  'edgeOrigins',
  'identityLinks',
];

const ALIAS_ID_SELECT_SQL = `${LIVE_LEGACY_TABLE_NAMES.entityAliasId} AS ${LEGACY_STAGING_TABLE_NAMES.entityAliasId}, `;

function stagingCopyStatement({ key }: { key: keyof LegacyTableNames }): SqlStatement {
  const idSelectSql = key === 'entityAliases' ? ALIAS_ID_SELECT_SQL : '';
  return {
    sql: `CREATE TABLE ${LEGACY_STAGING_TABLE_NAMES[key]} AS SELECT ${idSelectSql}* FROM ${LIVE_LEGACY_TABLE_NAMES[key]} WHERE 0`,
    params: [],
  };
}

function stagingCopyStatements(): SqlStatement[] {
  return STAGED_KEYS.map((key) => stagingCopyStatement({ key }));
}

function plainInsertStatement({ table, columns }: { table: string; columns: Record<string, SqlParameter> }): SqlStatement {
  const names = Object.keys(columns);
  return {
    sql: `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
    params: Object.values(columns),
  };
}

function scopedInsertStatement({
  table,
  columns,
  scope,
}: {
  table: string;
  columns: Record<string, SqlParameter>;
  scope: Scope;
}): SqlStatement {
  const names = Object.keys(columns);
  return {
    sql: `INSERT INTO ${table} (${[...names, 'domain', 'sensitivity', 'box_id'].join(', ')})
      VALUES (${[...names, 'domain', 'sensitivity'].map(() => '?').join(', ')}, (SELECT new_id FROM restore_map WHERE kind = ? AND old_id = ?))`,
    params: [...Object.values(columns), scope.domain, scope.sensitivity, ExportRecordKind.Box, scope.boxId],
  };
}

function selfMappedStatement({ kind, id }: { kind: ExportRecordKind; id: number }): SqlStatement {
  return { sql: 'INSERT INTO restore_map (kind, old_id, new_id) VALUES (?, ?, ?)', params: [kind, id, id] };
}

function stagedRecordStatements({ record }: { record: LegacyRestoreRecord }): SqlStatement[] {
  if (record.record === LegacyExportRecordKind.IdentityLink) {
    return [
      plainInsertStatement({
        table: LEGACY_STAGING_TABLE_NAMES.identityLinks,
        columns: {
          entity_a_id: Math.min(record.entityAId, record.entityBId),
          entity_b_id: Math.max(record.entityAId, record.entityBId),
          confirmed_at: record.confirmedAt,
        },
      }),
    ];
  }
  if (record.record === ExportRecordKind.Entity) {
    return [
      scopedInsertStatement({
        table: LEGACY_STAGING_TABLE_NAMES.entities,
        columns: {
          id: record.id,
          canonical_name: record.canonicalName,
          kind: record.entityKind,
          origin_source_id: record.originSourceId,
          role: EntityRole.None,
        },
        scope: record,
      }),
      selfMappedStatement({ kind: ExportRecordKind.Entity, id: record.id }),
    ];
  }
  if (record.record === ExportRecordKind.Evidence) {
    return [
      scopedInsertStatement({
        table: LEGACY_STAGING_TABLE_NAMES.evidence,
        columns: {
          id: record.id,
          source_id: record.sourceId,
          kind: record.evidenceKind,
          quote: record.quote,
          span_start: record.spanStart,
          span_end: record.spanEnd,
          entity_id: record.entityId,
          iso_date: record.isoDate,
        },
        scope: record,
      }),
      selfMappedStatement({ kind: ExportRecordKind.Evidence, id: record.id }),
    ];
  }
  if (record.record === ExportRecordKind.Fact) {
    return [
      scopedInsertStatement({
        table: LEGACY_STAGING_TABLE_NAMES.facts,
        columns: {
          id: record.id,
          subject_entity_id: record.subjectEntityId,
          predicate: record.predicate,
          object_text: record.objectText,
          object_entity_id: record.objectEntityId,
          valid_from: record.validFrom,
          valid_to: record.validTo,
          superseded_by: record.supersededBy,
          confidence: record.confidence,
          origin_model: record.originModel,
          status: record.status,
          source_id: record.sourceId,
          evidence_id: record.evidenceId,
        },
        scope: record,
      }),
      selfMappedStatement({ kind: ExportRecordKind.Fact, id: record.id }),
    ];
  }
  if (record.record === ExportRecordKind.Edge) {
    return [
      scopedInsertStatement({
        table: LEGACY_STAGING_TABLE_NAMES.edges,
        columns: {
          id: record.id,
          from_entity_id: record.fromEntityId,
          to_entity_id: record.toEntityId,
          relation: record.relation,
          label: record.label,
          valid_from: record.validFrom,
          valid_to: record.validTo,
          confidence: record.confidence,
          origin_model: record.originModel,
          status: record.status,
          evidence: record.evidence,
          source_id: record.sourceId,
          review_origin: ReviewOrigin.Owner,
        },
        scope: record,
      }),
      selfMappedStatement({ kind: ExportRecordKind.Edge, id: record.id }),
    ];
  }
  if (record.record === ExportRecordKind.Commitment) {
    return [
      scopedInsertStatement({
        table: LEGACY_STAGING_TABLE_NAMES.commitments,
        columns: {
          id: record.id,
          owner_entity_id: record.ownerEntityId,
          description: record.description,
          due_date: record.dueDate,
          status: record.status,
          source_id: record.sourceId,
          evidence_id: record.evidenceId,
        },
        scope: record,
      }),
      selfMappedStatement({ kind: ExportRecordKind.Commitment, id: record.id }),
    ];
  }
  return [];
}

function statementsOfScript(script: string): SqlStatement[] {
  return script
    .split(';\n')
    .map((statement) => statement.trim().replace(/;$/, ''))
    .filter((statement) => statement !== '')
    .map((sql) => ({ sql, params: [] }));
}

function searchIndexStatements(): SqlStatement[] {
  return [
    {
      sql: `INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity, box_id)
        SELECT quote, ?, id, source_id, domain, sensitivity, box_id FROM evidence_unified WHERE kind = ?`,
      params: [SearchKind.Excerpt, EvidenceKind.Excerpt],
    },
    {
      sql: `INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity, box_id)
        SELECT (SELECT n.name FROM entity_names n WHERE n.entity_id = f.subject_entity_id AND n.box_id = f.box_id
          ORDER BY n.created_at, n.normalized_name LIMIT 1) || ? || replace(f.predicate, ?, ?) || ? || f.object_text,
          ?, f.id, f.source_id, f.domain, f.sensitivity, f.box_id
        FROM facts_unified f`,
      params: [FACT_INDEX_SEPARATOR, PREDICATE_SEPARATOR_CHARACTER, FACT_INDEX_SEPARATOR, FACT_INDEX_SEPARATOR, SearchKind.Fact],
    },
  ];
}

function stagingDropStatements(): SqlStatement[] {
  return STAGED_KEYS.map((key) => ({ sql: `DROP TABLE ${LEGACY_STAGING_TABLE_NAMES[key]}`, params: [] }));
}

function aliasStatement({
  record,
  aliasId,
}: {
  record: Extract<LegacyRestoreRecord, { record: ExportRecordKind.Alias }>;
  aliasId: number;
}): SqlStatement {
  return scopedInsertStatement({
    table: LEGACY_STAGING_TABLE_NAMES.entityAliases,
    columns: {
      [LEGACY_STAGING_TABLE_NAMES.entityAliasId]: aliasId,
      normalized_alias: record.normalizedAlias,
      alias: record.alias,
      entity_id: record.entityId,
      origin_source_id: record.originSourceId,
    },
    scope: record,
  });
}

export function legacyCommitStatements({ records }: { records: LegacyRestoreRecord[] }): SqlStatement[] {
  const aliases = records.filter((record) => record.record === ExportRecordKind.Alias);
  return [
    ...stagingCopyStatements(),
    ...records.flatMap((record) =>
      record.record === ExportRecordKind.Alias
        ? [aliasStatement({ record, aliasId: aliases.indexOf(record) + 1 })]
        : stagedRecordStatements({ record }),
    ),
    ...statementsOfScript(unifiedEntitiesMigrationSql({ legacy: LEGACY_STAGING_TABLE_NAMES })),
    ...searchIndexStatements(),
    ...stagingDropStatements(),
  ];
}
