import {
  MergeOrigin,
  MovedTable,
  MoveAction,
  ReservationReason,
  RUNTIME_MERGE_MIGRATION_RUN,
  ReviewState,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';

type Merge = { survivorEntityId: number; mergedEntityId: number; mergeOrigin: MergeOrigin; reviewState: ReviewState; at: string };

const NAME_COLUMNS = 'id, entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id';
const ALIAS_COLUMNS = 'id, normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id';
const EVIDENCE_COLUMNS = 'id, source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id';
const FACT_COLUMNS =
  'id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id';
const COMMITMENT_COLUMNS = 'id, owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id';
const EDGE_COLUMNS =
  'id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin';

const EDGE_JSON_COLUMNS = EDGE_COLUMNS.split(', ');
const REDIRECT_COLUMNS = ['from_entity_id', 'to_entity_id', 'merge_origin', 'review_state', 'migration_run', 'created_at'];
const EDGE_ORIGIN_COLUMNS = ['id', 'edge_id', 'source_id', 'window_index', 'window_sha256'];
const COLUMN_TABLE_PAIRS: { movedTable: MovedTable; table: string; column: string }[] = [
  { movedTable: MovedTable.EntityNames, table: 'entity_names', column: 'entity_id' },
  { movedTable: MovedTable.EntityAliases, table: 'entity_aliases_unified', column: 'entity_id' },
  { movedTable: MovedTable.Evidence, table: 'evidence_unified', column: 'entity_id' },
  { movedTable: MovedTable.Facts, table: 'facts_unified', column: 'subject_entity_id' },
  { movedTable: MovedTable.Facts, table: 'facts_unified', column: 'object_entity_id' },
  { movedTable: MovedTable.Commitments, table: 'commitments_unified', column: 'owner_entity_id' },
  { movedTable: MovedTable.Edges, table: 'edges_unified', column: 'from_entity_id' },
  { movedTable: MovedTable.Edges, table: 'edges_unified', column: 'to_entity_id' },
];

function jsonOf({ alias, columns }: { alias: string; columns: string[] }): string {
  return `json_object(${columns.map((column) => `'${column}', ${alias}.${column}`).join(', ')})`;
}

function ledgerStatement({ select, params }: { select: string; params: SqlParameter[] }): SqlStatement {
  return {
    sql: `INSERT INTO entity_merge_moves (from_entity_id, moved_table, moved_row_id, moved_column, action, before_json, box_id) ${select}`,
    params,
  };
}

function redirectStatement({ survivorEntityId, mergedEntityId, mergeOrigin, reviewState, at }: Merge): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    params: [mergedEntityId, survivorEntityId, mergeOrigin, reviewState, RUNTIME_MERGE_MIGRATION_RUN, at],
  };
}

function entityLedgerStatement({ mergedEntityId }: { mergedEntityId: number }): SqlStatement {
  return ledgerStatement({
    select: `SELECT ?, '${MovedTable.Entities}', e.id, 'id', '${MoveAction.Removed}', ${jsonOf({ alias: 'e', columns: ['id', 'created_at'] })},
      (SELECT MIN(n.box_id) FROM entity_names n WHERE n.entity_id = e.id)
      FROM entities_unified e WHERE e.id = ?`,
    params: [mergedEntityId, mergedEntityId],
  });
}

function namesStatements({ survivorEntityId, mergedEntityId }: { survivorEntityId: number; mergedEntityId: number }): SqlStatement[] {
  const survivorInBoxOf = (row: string): string =>
    `EXISTS (SELECT 1 FROM entity_names c WHERE c.entity_id = ? AND c.box_id = ${row}.box_id)`;
  const survivorInBox = survivorInBoxOf('n');
  const sameNameInBox = `EXISTS (SELECT 1 FROM entity_names c WHERE c.entity_id = ? AND c.box_id = n.box_id AND c.normalized_name = n.normalized_name)`;
  const aliasInBox = `EXISTS (SELECT 1 FROM entity_aliases_unified c WHERE c.entity_id = ? AND c.box_id = n.box_id AND c.normalized_alias = n.normalized_name)`;
  const survivorParams = [survivorEntityId, survivorEntityId, survivorEntityId];
  const insertedCondition = `(${survivorInBox} AND NOT ${sameNameInBox} AND NOT ${aliasInBox})`;
  return [
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.EntityNames}', n.id, 'entity_id', '${MoveAction.Removed}', ${jsonOf({ alias: 'n', columns: NAME_COLUMNS.split(', ') })}, n.box_id
        FROM entity_names n WHERE n.entity_id = ? AND ${survivorInBox}`,
      params: [mergedEntityId, mergedEntityId, survivorEntityId],
    }),
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.EntityAliases}', n.id, 'entity_id', '${MoveAction.InsertedRow}',
        json_object('normalized_alias', n.normalized_name, 'box_id', n.box_id), n.box_id
        FROM entity_names n WHERE n.entity_id = ? AND ${insertedCondition}`,
      params: [mergedEntityId, mergedEntityId, ...survivorParams],
    }),
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.EntityNames}', n.id, 'entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'n', columns: NAME_COLUMNS.split(', ') })}, n.box_id
        FROM entity_names n WHERE n.entity_id = ? AND NOT ${survivorInBox}`,
      params: [mergedEntityId, mergedEntityId, survivorEntityId],
    }),
    {
      sql: `INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
        SELECT n.normalized_name, n.name, ?, n.origin_source_id, n.domain, n.sensitivity, n.box_id FROM entity_names n
        WHERE n.entity_id = ? AND ${insertedCondition}`,
      params: [survivorEntityId, mergedEntityId, ...survivorParams],
    },
    {
      sql: `DELETE FROM entity_names WHERE entity_id = ? AND ${survivorInBoxOf('entity_names')}`,
      params: [mergedEntityId, survivorEntityId],
    },
    { sql: 'UPDATE entity_names SET entity_id = ? WHERE entity_id = ?', params: [survivorEntityId, mergedEntityId] },
    {
      sql: `UPDATE entity_merge_moves SET moved_row_id = (SELECT a.id FROM entity_aliases_unified a
        WHERE a.entity_id = ? AND a.box_id = entity_merge_moves.box_id AND a.normalized_alias = json_extract(entity_merge_moves.before_json, '$.normalized_alias'))
        WHERE from_entity_id = ? AND action = ?`,
      params: [survivorEntityId, mergedEntityId, MoveAction.InsertedRow],
    },
  ];
}

function aliasesStatements({ survivorEntityId, mergedEntityId }: { survivorEntityId: number; mergedEntityId: number }): SqlStatement[] {
  const conflict = `EXISTS (SELECT 1 FROM entity_aliases_unified c WHERE c.entity_id = ? AND c.box_id = entity_aliases_unified.box_id AND c.normalized_alias = entity_aliases_unified.normalized_alias)`;
  return [
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.EntityAliases}', a.id, 'entity_id',
        CASE WHEN EXISTS (SELECT 1 FROM entity_aliases_unified c WHERE c.entity_id = ? AND c.box_id = a.box_id AND c.normalized_alias = a.normalized_alias) THEN '${MoveAction.Removed}' ELSE '${MoveAction.Repointed}' END,
        ${jsonOf({ alias: 'a', columns: ALIAS_COLUMNS.split(', ') })}, a.box_id
        FROM entity_aliases_unified a WHERE a.entity_id = ?`,
      params: [mergedEntityId, survivorEntityId, mergedEntityId],
    }),
    { sql: `DELETE FROM entity_aliases_unified WHERE entity_id = ? AND ${conflict}`, params: [mergedEntityId, survivorEntityId] },
    { sql: 'UPDATE entity_aliases_unified SET entity_id = ? WHERE entity_id = ?', params: [survivorEntityId, mergedEntityId] },
  ];
}

function repointStatements({ survivorEntityId, mergedEntityId }: { survivorEntityId: number; mergedEntityId: number }): SqlStatement[] {
  const evidenceLedger = ledgerStatement({
    select: `SELECT ?, '${MovedTable.Evidence}', ev.id, 'entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'ev', columns: EVIDENCE_COLUMNS.split(', ') })}, ev.box_id
      FROM evidence_unified ev WHERE ev.entity_id = ?`,
    params: [mergedEntityId, mergedEntityId],
  });
  const factLedgers = ['subject_entity_id', 'object_entity_id'].map((column) =>
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.Facts}', f.id, '${column}', '${MoveAction.Repointed}', ${jsonOf({ alias: 'f', columns: FACT_COLUMNS.split(', ') })}, f.box_id
        FROM facts_unified f WHERE f.${column} = ?`,
      params: [mergedEntityId, mergedEntityId],
    }),
  );
  const commitmentLedger = ledgerStatement({
    select: `SELECT ?, '${MovedTable.Commitments}', c.id, 'owner_entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'c', columns: COMMITMENT_COLUMNS.split(', ') })}, c.box_id
      FROM commitments_unified c WHERE c.owner_entity_id = ?`,
    params: [mergedEntityId, mergedEntityId],
  });
  return [
    evidenceLedger,
    ...factLedgers,
    commitmentLedger,
    { sql: 'UPDATE evidence_unified SET entity_id = ? WHERE entity_id = ?', params: [survivorEntityId, mergedEntityId] },
    { sql: 'UPDATE facts_unified SET subject_entity_id = ? WHERE subject_entity_id = ?', params: [survivorEntityId, mergedEntityId] },
    { sql: 'UPDATE facts_unified SET object_entity_id = ? WHERE object_entity_id = ?', params: [survivorEntityId, mergedEntityId] },
    { sql: 'UPDATE commitments_unified SET owner_entity_id = ? WHERE owner_entity_id = ?', params: [survivorEntityId, mergedEntityId] },
  ];
}

function removedEdgeCondition({ survivorEntityId, mergedEntityId }: { survivorEntityId: number; mergedEntityId: number }): {
  sql: string;
  params: SqlParameter[];
} {
  const newFrom = 'CASE WHEN e.from_entity_id = ? THEN ? ELSE e.from_entity_id END';
  const newTo = 'CASE WHEN e.to_entity_id = ? THEN ? ELSE e.to_entity_id END';
  const endpoints = [mergedEntityId, survivorEntityId];
  return {
    sql: `((${newFrom}) = (${newTo}) OR EXISTS (SELECT 1 FROM edges_unified x WHERE x.id <> e.id AND x.from_entity_id <> ? AND x.to_entity_id <> ?
      AND x.from_entity_id = (${newFrom}) AND x.to_entity_id = (${newTo}) AND x.relation = e.relation AND x.valid_from = e.valid_from AND x.box_id = e.box_id))`,
    params: [...endpoints, ...endpoints, mergedEntityId, mergedEntityId, ...endpoints, ...endpoints],
  };
}

function redirectChainStatements({
  survivorEntityId,
  mergedEntityId,
}: {
  survivorEntityId: number;
  mergedEntityId: number;
}): SqlStatement[] {
  return [
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.EntityRedirects}', r.from_entity_id, 'to_entity_id', '${MoveAction.Repointed}',
        ${jsonOf({ alias: 'r', columns: REDIRECT_COLUMNS })}, (SELECT MIN(n.box_id) FROM entity_names n WHERE n.entity_id = ?)
        FROM entity_redirects r WHERE r.to_entity_id = ?`,
      params: [mergedEntityId, mergedEntityId, mergedEntityId],
    }),
    { sql: 'UPDATE entity_redirects SET to_entity_id = ? WHERE to_entity_id = ?', params: [survivorEntityId, mergedEntityId] },
  ];
}

function edgeStatements({ survivorEntityId, mergedEntityId }: { survivorEntityId: number; mergedEntityId: number }): SqlStatement[] {
  const removed = removedEdgeCondition({ survivorEntityId, mergedEntityId });
  const ledgerOfRemoved = ledgerStatement({
    select: `SELECT ?, '${MovedTable.Edges}', e.id, CASE WHEN e.from_entity_id = ? THEN 'from_entity_id' ELSE 'to_entity_id' END, '${MoveAction.Removed}',
      ${jsonOf({ alias: 'e', columns: EDGE_JSON_COLUMNS })}, e.box_id
      FROM edges_unified e WHERE (e.from_entity_id = ? OR e.to_entity_id = ?) AND ${removed.sql}`,
    params: [mergedEntityId, mergedEntityId, mergedEntityId, mergedEntityId, ...removed.params],
  });
  const archive: SqlStatement = {
    sql: `INSERT INTO merged_edge_archive (id, merge_id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
      SELECT e.id, ?, e.from_entity_id, e.to_entity_id, e.relation, e.label, e.valid_from, e.valid_to, e.confidence, e.origin_model, e.status, e.evidence, e.source_id, e.review_origin, e.domain, e.sensitivity, e.box_id
      FROM edges_unified e WHERE (e.from_entity_id = ? OR e.to_entity_id = ?) AND ${removed.sql}`,
    params: [mergedEntityId, mergedEntityId, mergedEntityId, ...removed.params],
  };
  const removedIds = `SELECT e.id FROM edges_unified e WHERE (e.from_entity_id = ? OR e.to_entity_id = ?) AND ${removed.sql}`;
  const removedParams = [mergedEntityId, mergedEntityId, ...removed.params];
  const ledgerOfRepointed = ['from_entity_id', 'to_entity_id'].map((column) =>
    ledgerStatement({
      select: `SELECT ?, '${MovedTable.Edges}', e.id, '${column}', '${MoveAction.Repointed}', ${jsonOf({ alias: 'e', columns: EDGE_JSON_COLUMNS })}, e.box_id
        FROM edges_unified e WHERE e.${column} = ? AND e.id NOT IN (${removedIds})`,
      params: [mergedEntityId, mergedEntityId, ...removedParams],
    }),
  );
  const originsOfRemoved = ledgerStatement({
    select: `SELECT ?, '${MovedTable.EdgeOrigins}', o.id, 'edge_id', '${MoveAction.Removed}', ${jsonOf({ alias: 'o', columns: EDGE_ORIGIN_COLUMNS })}, e.box_id
      FROM edge_origins_unified o JOIN edges_unified e ON e.id = o.edge_id WHERE o.edge_id IN (${removedIds})`,
    params: [mergedEntityId, ...removedParams],
  });
  return [
    ledgerOfRemoved,
    archive,
    originsOfRemoved,
    { sql: `DELETE FROM edge_origins_unified WHERE edge_id IN (${removedIds})`, params: removedParams },
    { sql: `DELETE FROM edges_unified WHERE id IN (${removedIds})`, params: removedParams },
    ...ledgerOfRepointed,
    { sql: 'UPDATE edges_unified SET from_entity_id = ? WHERE from_entity_id = ?', params: [survivorEntityId, mergedEntityId] },
    { sql: 'UPDATE edges_unified SET to_entity_id = ? WHERE to_entity_id = ?', params: [survivorEntityId, mergedEntityId] },
  ];
}

export function mergeEntityStatements(request: Merge): SqlStatement[] {
  const { survivorEntityId, mergedEntityId, at } = request;
  return [
    redirectStatement(request),
    ...redirectChainStatements({ survivorEntityId, mergedEntityId }),
    entityLedgerStatement({ mergedEntityId }),
    ...namesStatements({ survivorEntityId, mergedEntityId }),
    ...aliasesStatements({ survivorEntityId, mergedEntityId }),
    ...repointStatements({ survivorEntityId, mergedEntityId }),
    ...edgeStatements({ survivorEntityId, mergedEntityId }),
    { sql: 'DELETE FROM entities_unified WHERE id = ?', params: [mergedEntityId] },
    {
      sql: 'INSERT OR IGNORE INTO entity_id_reservations (entity_id, reason, created_at) VALUES (?, ?, ?)',
      params: [mergedEntityId, ReservationReason.Merged, at],
    },
  ];
}

export function ownerMergeStatements({
  fromEntityId,
  intoEntityId,
  at,
}: {
  fromEntityId: number;
  intoEntityId: number;
  at: string;
}): SqlStatement[] {
  return mergeEntityStatements({
    survivorEntityId: intoEntityId,
    mergedEntityId: fromEntityId,
    mergeOrigin: MergeOrigin.OwnerApproved,
    reviewState: ReviewState.ReviewedByOwner,
    at,
  });
}

export function linkIdentityStatements({ entityAId, entityBId, at }: { entityAId: number; entityBId: number; at: string }): SqlStatement[] {
  return ownerMergeStatements({ fromEntityId: Math.max(entityAId, entityBId), intoEntityId: Math.min(entityAId, entityBId), at });
}

export function unmergeEntityStatements({ mergedEntityId }: { mergedEntityId: number }): SqlStatement[] {
  const undoGuard: SqlStatement = {
    sql: `UPDATE entity_merge_moves SET id = id WHERE from_entity_id = ? AND action IN (?, ?)`,
    params: [mergedEntityId, MoveAction.Repointed, MoveAction.InsertedRow],
  };
  const removedOf = (movedTable: MovedTable): string =>
    `SELECT before_json FROM entity_merge_moves WHERE from_entity_id = ${mergedEntityId} AND moved_table = '${movedTable}' AND action = '${MoveAction.Removed}'`;
  const repointed = COLUMN_TABLE_PAIRS.map(({ movedTable, table, column }) => ({
    sql: `UPDATE ${table} SET ${column} = ? WHERE id IN (SELECT moved_row_id FROM entity_merge_moves WHERE from_entity_id = ? AND moved_table = ? AND moved_column = ? AND action = ?)`,
    params: [mergedEntityId, mergedEntityId, movedTable, column, MoveAction.Repointed],
  }));
  return [
    undoGuard,
    {
      sql: 'DELETE FROM entity_aliases_unified WHERE id IN (SELECT moved_row_id FROM entity_merge_moves WHERE from_entity_id = ? AND moved_table = ? AND action = ?)',
      params: [mergedEntityId, MovedTable.EntityAliases, MoveAction.InsertedRow],
    },
    {
      sql: "INSERT INTO entities_unified (id, created_at) SELECT json_extract(before_json, '$.id'), json_extract(before_json, '$.created_at') FROM entity_merge_moves WHERE from_entity_id = ? AND moved_table = ? AND action = ?",
      params: [mergedEntityId, MovedTable.Entities, MoveAction.Removed],
    },
    {
      sql: `INSERT INTO entity_names (${NAME_COLUMNS}) SELECT ${NAME_COLUMNS.split(', ')
        .map((column) => `json_extract(before_json, '$.${column}')`)
        .join(', ')} FROM (${removedOf(MovedTable.EntityNames)})`,
      params: [],
    },
    {
      sql: `INSERT INTO entity_aliases_unified (${ALIAS_COLUMNS}) SELECT ${ALIAS_COLUMNS.split(', ')
        .map((column) => `json_extract(before_json, '$.${column}')`)
        .join(', ')} FROM (${removedOf(MovedTable.EntityAliases)})`,
      params: [],
    },
    {
      sql: `INSERT INTO edges_unified (${EDGE_COLUMNS}) SELECT ${EDGE_COLUMNS.split(', ').join(', ')} FROM merged_edge_archive WHERE merge_id = ?`,
      params: [mergedEntityId],
    },
    {
      sql: `INSERT INTO edge_origins_unified (${EDGE_ORIGIN_COLUMNS.join(', ')}) SELECT ${EDGE_ORIGIN_COLUMNS.map((column) => `json_extract(before_json, '$.${column}')`).join(', ')} FROM entity_merge_moves WHERE from_entity_id = ? AND moved_table = ? AND action = ?`,
      params: [mergedEntityId, MovedTable.EdgeOrigins, MoveAction.Removed],
    },
    {
      sql: 'UPDATE entity_redirects SET to_entity_id = ? WHERE from_entity_id IN (SELECT moved_row_id FROM entity_merge_moves WHERE from_entity_id = ? AND moved_table = ? AND action = ?)',
      params: [mergedEntityId, mergedEntityId, MovedTable.EntityRedirects, MoveAction.Repointed],
    },
    ...repointed,
    { sql: 'DELETE FROM merged_edge_archive WHERE merge_id = ?', params: [mergedEntityId] },
    { sql: 'DELETE FROM entity_merge_moves WHERE from_entity_id = ?', params: [mergedEntityId] },
    { sql: 'DELETE FROM entity_redirects WHERE from_entity_id = ?', params: [mergedEntityId] },
    { sql: 'DELETE FROM entity_id_reservations WHERE entity_id = ?', params: [mergedEntityId] },
  ];
}
