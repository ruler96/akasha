import {
  auditStatement,
  jsonInSql,
  scopeClause,
  type ChainSource,
  type GrantScope,
  type MovableSource,
  type MoveSource,
  type MoveTarget,
  type SourceMoveRepository,
  type SqlDatabase,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';
import { nameReferencedSql, sourceReferencedSql } from './unified-name-sql';

const MOVED_ROW_TABLES = ['facts', 'edges', 'commitments', 'evidence', 'enrichment_queue', 'source_chunks'];
const UNIFIED_MOVED_ROW_TABLES = ['facts_unified', 'edges_unified', 'commitments_unified', 'evidence_unified'];
const ENTITY_REFERENCE_COLUMNS: [string, string][] = [
  ['facts', 'subject_entity_id'],
  ['facts', 'object_entity_id'],
  ['edges', 'from_entity_id'],
  ['edges', 'to_entity_id'],
  ['commitments', 'owner_entity_id'],
  ['evidence', 'entity_id'],
];
const TARGET_ENTITY_SQL = `(SELECT target.id FROM entities target JOIN entities original ON original.canonical_name = target.canonical_name
      WHERE original.id = @column AND target.box_id = ?)`;

function targetColumns({ target }: { target: MoveTarget }): SqlParameter[] {
  return [target.domain, target.sensitivity, target.boxId];
}

function boxReferenceParams({ boxId }: { boxId: number }): SqlParameter[] {
  return ENTITY_REFERENCE_COLUMNS.map(() => boxId);
}

function referencedBySourceSql({ idColumn }: { idColumn: string }): string {
  const conditions = ENTITY_REFERENCE_COLUMNS.map(
    ([table, column]) => `${idColumn} IN (SELECT ${column} FROM ${table} WHERE source_id = ?)`,
  );
  return `(${conditions.join(' OR ')})`;
}

function unreferencedByBoxSql({ idColumn }: { idColumn: string }): string {
  const conditions = ENTITY_REFERENCE_COLUMNS.map(
    ([table, column]) => `${idColumn} NOT IN (SELECT ${column} FROM ${table} WHERE box_id = ? AND ${column} IS NOT NULL)`,
  );
  return conditions.join(' AND ');
}

function sourceChainStatement({ sourceIds }: { sourceIds: string[] }): SqlStatement {
  const sourceIdCondition = jsonInSql({ column: 'id', values: sourceIds });
  return {
    sql: `WITH RECURSIVE chain (id) AS (
        SELECT id FROM sources WHERE ${sourceIdCondition.sql}
        UNION SELECT s.id FROM sources s JOIN chain c ON s.superseded_by = c.id
        UNION SELECT s.superseded_by FROM sources s JOIN chain c ON s.id = c.id WHERE s.superseded_by IS NOT NULL
      )
      SELECT s.id AS sourceId, s.box_id AS boxId, s.content_hash AS contentHash, s.external_reference AS externalReference, s.superseded_by AS supersededBy
      FROM sources s JOIN chain ON chain.id = s.id ORDER BY s.rowid`,
    params: sourceIdCondition.params,
  };
}

function movableSourceStatement({
  scope,
  sourceId,
  externalReference,
}: {
  scope: GrantScope;
  sourceId: string | null;
  externalReference: string | null;
}): SqlStatement {
  const filter = scopeClause({ scope, prefix: 's.' });
  const locator = sourceId === null ? 's.external_reference = ? AND s.superseded_by IS NULL' : 's.id = ?';
  return {
    sql: `SELECT s.id AS sourceId, s.box_id AS boxId FROM sources s WHERE ${locator}${filter.sql} ORDER BY s.rowid LIMIT 2`,
    params: [sourceId === null ? externalReference : sourceId, ...filter.params],
  };
}

function moveCollisionStatement({
  boxId,
  contentHash,
  externalReference,
}: {
  boxId: number;
  contentHash: string;
  externalReference: string | null;
}): SqlStatement {
  return {
    sql: `SELECT id FROM sources WHERE box_id = ? AND (content_hash = ? OR (external_reference IS NOT NULL AND external_reference = ? AND superseded_by IS NULL)) LIMIT 1`,
    params: [boxId, contentHash, externalReference],
  };
}

function sourceRowsStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const columns = targetColumns({ target });
  return [
    { sql: 'UPDATE sources SET domain = ?, sensitivity = ?, box_id = ? WHERE id = ?', params: [...columns, source.sourceId] },
    ...MOVED_ROW_TABLES.map((table) => ({
      sql: `UPDATE ${table} SET domain = ?, sensitivity = ?, box_id = ? WHERE source_id = ?`,
      params: [...columns, source.sourceId],
    })),
    { sql: 'UPDATE search_index SET domain = ?, sensitivity = ?, box_id = ? WHERE source_id = ?', params: [...columns, source.sourceId] },
  ];
}

function exclusiveEntitiesStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const columns = targetColumns({ target });
  const movable = `box_id = ? AND origin_source_id IN (SELECT id FROM sources WHERE box_id = ?)
      AND ${unreferencedByBoxSql({ idColumn: 'id' })}
      AND NOT EXISTS (SELECT 1 FROM entities clash WHERE clash.box_id = ? AND clash.canonical_name = entities.canonical_name)`;
  const movableParams: SqlParameter[] = [source.fromBoxId, target.boxId, ...boxReferenceParams({ boxId: source.fromBoxId }), target.boxId];
  return [
    { sql: `UPDATE entities SET domain = ?, sensitivity = ?, box_id = ? WHERE ${movable}`, params: [...columns, ...movableParams] },
    {
      sql: `UPDATE entity_aliases SET domain = ?, sensitivity = ?, box_id = ? WHERE box_id = ? AND entity_id IN (SELECT id FROM entities WHERE box_id = ?)`,
      params: [...columns, source.fromBoxId, target.boxId],
    },
  ];
}

function sharedEntitiesStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const columns = targetColumns({ target });
  const stillInOriginalBox = `SELECT entity_id FROM entity_names WHERE box_id = ?`;
  const copyAliasesScope = `entity_id IN (SELECT id FROM entities WHERE box_id = ? AND ${referencedBySourceSql({ idColumn: 'id' })})`;
  const referenceParams = ENTITY_REFERENCE_COLUMNS.map(() => source.sourceId);
  const repoint = ENTITY_REFERENCE_COLUMNS.map(([table, column]): SqlStatement => {
    const operator = table === 'edges' ? 'UPDATE OR IGNORE' : 'UPDATE';
    return {
      sql: `${operator} ${table} SET ${column} = ${TARGET_ENTITY_SQL.replace('@column', column)}
        WHERE source_id = ? AND ${column} IN (${stillInOriginalBox})`,
      params: [target.boxId, source.sourceId, source.fromBoxId],
    };
  });
  return [
    {
      sql: `INSERT OR IGNORE INTO entities (canonical_name, kind, origin_source_id, domain, sensitivity, box_id)
        SELECT canonical_name, kind, ?, ?, ?, ? FROM entities
        WHERE box_id = ? AND ${referencedBySourceSql({ idColumn: 'id' })}`,
      params: [source.sourceId, ...columns, source.fromBoxId, ...referenceParams],
    },
    {
      sql: `INSERT OR IGNORE INTO entity_aliases (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
        SELECT alias.normalized_alias, alias.alias, ${TARGET_ENTITY_SQL.replace('@column', 'alias.entity_id')}, alias.origin_source_id, ?, ?, ?
        FROM entity_aliases alias WHERE alias.origin_source_id = ? AND alias.${copyAliasesScope}`,
      params: [target.boxId, ...columns, source.sourceId, source.fromBoxId, ...referenceParams],
    },
    {
      sql: `DELETE FROM entity_aliases WHERE origin_source_id = ? AND ${copyAliasesScope}`,
      params: [source.sourceId, source.fromBoxId, ...referenceParams],
    },
    ...repoint,
    {
      sql: `DELETE FROM edge_origins_unified WHERE edge_id IN (SELECT id FROM edges_unified WHERE source_id = ? AND (from_entity_id IN (${stillInOriginalBox}) OR to_entity_id IN (${stillInOriginalBox})))`,
      params: [source.sourceId, source.fromBoxId, source.fromBoxId],
    },
    {
      sql: `DELETE FROM edges_unified WHERE source_id = ? AND (from_entity_id IN (${stillInOriginalBox}) OR to_entity_id IN (${stillInOriginalBox}))`,
      params: [source.sourceId, source.fromBoxId, source.fromBoxId],
    },
  ];
}

function orphanEntitiesStatements({ fromBoxId, toBoxId }: { fromBoxId: number; toBoxId: number }): SqlStatement[] {
  const orphan = `box_id = ? AND origin_source_id IN (SELECT id FROM sources WHERE box_id = ?)
    AND ${unreferencedByBoxSql({ idColumn: 'id' })}
    AND ${unreferencedByBoxSql({ idColumn: 'id' })}
    AND NOT EXISTS (SELECT 1 FROM identity_links WHERE entity_a_id = entities.id OR entity_b_id = entities.id)`;
  const params: SqlParameter[] = [
    fromBoxId,
    toBoxId,
    ...boxReferenceParams({ boxId: fromBoxId }),
    ...boxReferenceParams({ boxId: toBoxId }),
  ];
  return [
    { sql: `DELETE FROM entity_aliases WHERE entity_id IN (SELECT id FROM entities WHERE ${orphan})`, params },
    { sql: `DELETE FROM entities WHERE ${orphan}`, params },
  ];
}

function unifiedRowsStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const columns = targetColumns({ target });
  const referencedBySource = sourceReferencedSql({ entityColumn: 'entity_names.entity_id', sourceId: source.sourceId });
  return [
    {
      sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
        SELECT entity_id, name, normalized_name, kind, origin_source_id, created_at, ?, ?, ? FROM entity_names
        WHERE box_id = ? AND ${referencedBySource.sql}`,
      params: [...columns, source.fromBoxId, ...referencedBySource.params],
    },
    ...UNIFIED_MOVED_ROW_TABLES.map((table) => ({
      sql: `UPDATE ${table} SET domain = ?, sensitivity = ?, box_id = ? WHERE source_id = ?`,
      params: [...columns, source.sourceId],
    })),
    {
      sql: 'UPDATE OR IGNORE entity_aliases_unified SET domain = ?, sensitivity = ?, box_id = ? WHERE origin_source_id = ? AND box_id = ?',
      params: [...columns, source.sourceId, source.fromBoxId],
    },
    { sql: 'DELETE FROM entity_aliases_unified WHERE origin_source_id = ? AND box_id = ?', params: [source.sourceId, source.fromBoxId] },
  ];
}

function unreferencedNameStatements({ fromBoxId }: { fromBoxId: number }): SqlStatement[] {
  return [
    {
      sql: `DELETE FROM entity_names WHERE box_id = ? AND NOT ${nameReferencedSql({ entityColumn: 'entity_names.entity_id', boxColumn: 'entity_names.box_id' })}`,
      params: [fromBoxId],
    },
  ];
}

function moveSourcesStatements({ sources, target }: { sources: MoveSource[]; target: MoveTarget }): SqlStatement[] {
  const fromBoxIds = [...new Set(sources.map((source) => source.fromBoxId))];
  return [
    ...sources.flatMap((source) => sourceRowsStatements({ source, target })),
    ...sources.flatMap((source) => exclusiveEntitiesStatements({ source, target })),
    ...sources.flatMap((source) => sharedEntitiesStatements({ source, target })),
    ...fromBoxIds.flatMap((fromBoxId) => orphanEntitiesStatements({ fromBoxId, toBoxId: target.boxId })),
    ...sources.flatMap((source) => unifiedRowsStatements({ source, target })),
    ...fromBoxIds.flatMap((fromBoxId) => unreferencedNameStatements({ fromBoxId })),
  ];
}

export function sqlSourceMoveRepository({ database }: { database: SqlDatabase }): SourceMoveRepository {
  return {
    movableSources: async (request) => database.all<MovableSource>(movableSourceStatement(request)),
    sourceChain: async ({ sourceIds }) => database.all<ChainSource>(sourceChainStatement({ sourceIds })),
    collidingSource: ({ boxId, contentHash, externalReference }) =>
      database.first<{ id: string }>(moveCollisionStatement({ boxId, contentHash, externalReference })),
    moveSources: ({ sources, target, audits }) =>
      database.transaction([...moveSourcesStatements({ sources, target }), ...audits.map((audit) => auditStatement(audit))]),
  };
}
