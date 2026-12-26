import {
  type ChainSource,
  type MovableSource,
  type MoveSource,
  type MoveTarget,
  type NewEdgeReview,
  type SourceMoveRepository,
  type BoxScope,
} from '@akasha/core';
import { jsonInSql } from './json-in-sql';
import { rowScopeClauseSql } from './box-scope-sql';
import { auditStatement } from './audit-statements';
import { ownBoxTextSql } from '../src/cross-box-origin-schema';
import type { SqlDatabase } from './sql-database-port';
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
import { nameReferencedSql, sourceReferencedSql } from './unified-name-sql';

const MOVED_ROW_TABLES = ['enrichment_queue', 'source_chunks'];
const UNIFIED_MOVED_ROW_TABLES = ['facts_unified', 'commitments_unified', 'evidence_unified'];
const EDGE_COPY_COLUMNS =
  'from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, valid_from_origin';
function targetColumns({ target }: { target: MoveTarget }): SqlParameter[] {
  return [target.domain, target.sensitivity, target.boxId];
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
  boxScope,
  sourceId,
  externalReference,
}: {
  boxScope: BoxScope;
  sourceId: string | null;
  externalReference: string | null;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 's.' });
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

function nameCopyStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const columns = targetColumns({ target });
  const referencedBySource = sourceReferencedSql({ entityColumn: 'entity_names.entity_id', sourceId: source.sourceId });
  return [
    {
      sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
        SELECT entity_id, name, normalized_name, kind, origin_source_id, created_at, ?, ?, ? FROM entity_names
        WHERE box_id = ? AND ${referencedBySource.sql}`,
      params: [...columns, source.fromBoxId, ...referencedBySource.params],
    },
  ];
}

const TOUCHED_EDGE_IDS_SQL = `SELECT e.id FROM edges_unified e WHERE e.box_id <> ? AND (e.source_id = ? OR e.id IN (SELECT edge_id FROM edge_origins_unified WHERE source_id = ?))`;

function edgeMoveStatements({
  source,
  target,
  newEdgeReview,
}: {
  source: MoveSource;
  target: MoveTarget;
  newEdgeReview: NewEdgeReview;
}): SqlStatement[] {
  const columns = targetColumns({ target });
  const touchedParams: SqlParameter[] = [target.boxId, source.sourceId, source.sourceId];
  const groupPairsSql = `SELECT DISTINCT e.id AS edgeId, s.box_id AS groupBoxId FROM edges_unified e
    JOIN edge_origins_unified o ON o.edge_id = e.id JOIN sources s ON s.id = o.source_id
    WHERE e.id IN (${TOUCHED_EDGE_IDS_SQL}) AND s.box_id <> e.box_id`;
  const inBoxOwnerSql = `SELECT o.source_id FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id
    WHERE o.edge_id = edges_unified.id AND s.box_id = edges_unified.box_id ORDER BY o.id LIMIT 1`;
  return [
    {
      sql: `UPDATE edges_unified SET domain = ?, sensitivity = ?, box_id = ?
        WHERE id IN (${TOUCHED_EDGE_IDS_SQL}) AND NOT EXISTS (SELECT 1 FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id WHERE o.edge_id = edges_unified.id AND s.box_id <> ?)`,
      params: [...columns, ...touchedParams, target.boxId],
    },
    {
      sql: `INSERT OR IGNORE INTO edges_unified (${EDGE_COPY_COLUMNS}, domain, sensitivity, box_id)
        SELECT e.from_entity_id, e.to_entity_id, e.relation, ${ownBoxTextSql({ column: 'label', groupBoxIdSql: 'p.groupBoxId' })}, e.valid_from,
          ${ownBoxTextSql({ column: 'valid_to', groupBoxIdSql: 'p.groupBoxId' })}, NULL, e.origin_model, ?,
          ${ownBoxTextSql({ column: 'evidence', groupBoxIdSql: 'p.groupBoxId' })},
          (SELECT o.source_id FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id WHERE o.edge_id = e.id AND s.box_id = p.groupBoxId ORDER BY o.id LIMIT 1),
          ?, e.valid_from_origin,
          (SELECT domain FROM boxes WHERE id = p.groupBoxId), (SELECT sensitivity FROM boxes WHERE id = p.groupBoxId), p.groupBoxId
        FROM (${groupPairsSql}) p JOIN edges_unified e ON e.id = p.edgeId`,
      params: [newEdgeReview.status, newEdgeReview.reviewOrigin, ...touchedParams],
    },
    {
      sql: `UPDATE edge_origins_unified SET edge_id = (SELECT t.id FROM edges_unified t JOIN edges_unified e ON e.id = edge_origins_unified.edge_id
          JOIN sources s ON s.id = edge_origins_unified.source_id
          WHERE t.box_id = s.box_id AND t.from_entity_id = e.from_entity_id AND t.to_entity_id = e.to_entity_id AND t.relation = e.relation AND t.valid_from = e.valid_from)
        WHERE edge_id IN (${TOUCHED_EDGE_IDS_SQL}) AND EXISTS (SELECT 1 FROM sources s JOIN edges_unified e ON e.id = edge_origins_unified.edge_id
          WHERE s.id = edge_origins_unified.source_id AND s.box_id <> e.box_id)`,
      params: touchedParams,
    },
    {
      sql: `UPDATE edges_unified SET source_id = (${inBoxOwnerSql})
        WHERE id IN (${TOUCHED_EDGE_IDS_SQL}) AND (SELECT s.box_id FROM sources s WHERE s.id = edges_unified.source_id) <> edges_unified.box_id
          AND EXISTS (SELECT 1 FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id WHERE o.edge_id = edges_unified.id AND s.box_id = edges_unified.box_id)`,
      params: touchedParams,
    },
    {
      sql: `DELETE FROM edges_unified WHERE id IN (${TOUCHED_EDGE_IDS_SQL}) AND NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.edge_id = edges_unified.id)`,
      params: touchedParams,
    },
  ];
}

function unifiedRowsStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const columns = targetColumns({ target });
  return [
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

function unnamedEndpointEdgeStatements({ source, target }: { source: MoveSource; target: MoveTarget }): SqlStatement[] {
  const namedInTarget = 'SELECT entity_id FROM entity_names WHERE box_id = ?';
  const unnamedEdgeIds = `SELECT id FROM edges_unified WHERE (source_id = ? OR id IN (SELECT edge_id FROM edge_origins_unified WHERE source_id = ?)) AND (from_entity_id NOT IN (${namedInTarget}) OR to_entity_id NOT IN (${namedInTarget}))`;
  const edgeParams: SqlParameter[] = [source.sourceId, source.sourceId, target.boxId, target.boxId];
  return [
    {
      sql: `DELETE FROM edge_origins_unified WHERE source_id = ? AND edge_id IN (${unnamedEdgeIds})`,
      params: [source.sourceId, ...edgeParams],
    },
    {
      sql: `UPDATE edges_unified SET source_id = (SELECT source_id FROM edge_origins_unified WHERE edge_id = edges_unified.id ORDER BY id LIMIT 1)
        WHERE source_id = ? AND id IN (${unnamedEdgeIds}) AND id IN (SELECT edge_id FROM edge_origins_unified)`,
      params: [source.sourceId, ...edgeParams],
    },
    { sql: `DELETE FROM edges_unified WHERE source_id = ? AND id IN (${unnamedEdgeIds})`, params: [source.sourceId, ...edgeParams] },
  ];
}

function moveSourcesStatements({
  sources,
  target,
  newEdgeReview,
}: {
  sources: MoveSource[];
  target: MoveTarget;
  newEdgeReview: NewEdgeReview;
}): SqlStatement[] {
  const fromBoxIds = [...new Set(sources.map((source) => source.fromBoxId))];
  return [
    ...sources.flatMap((source) => sourceRowsStatements({ source, target })),
    ...sources.flatMap((source) => nameCopyStatements({ source, target })),
    ...sources.flatMap((source) => unnamedEndpointEdgeStatements({ source, target })),
    ...sources.flatMap((source) => edgeMoveStatements({ source, target, newEdgeReview })),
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
    moveSources: ({ sources, target, audits, newEdgeReview }) =>
      database.transaction([...moveSourcesStatements({ sources, target, newEdgeReview }), ...audits.map((audit) => auditStatement(audit))]),
  };
}
