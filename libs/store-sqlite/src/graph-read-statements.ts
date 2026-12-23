import { rowScopeClauseSql } from './box-scope-sql';
import { edgeVisibilitySql } from './edge-visibility-sql';
import {
  ChunkKind,
  CommitmentStatus,
  EDGE_MERGE_CANDIDATE_LABEL,
  EvidenceKind,
  FactStatus,
  jsonInSql,
  type BoxScope,
  type RelationKind,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';

const FACT_COLUMNS = `id, subject_entity_id AS subjectEntityId, predicate, object_text AS objectText, valid_from AS validFrom,
  valid_to AS validTo, status, source_id AS sourceId, domain, sensitivity`;

function nameInBoxSql({ entityColumn, boxColumn }: { entityColumn: string; boxColumn: string }): string {
  return `(SELECT n.name FROM entity_names n WHERE n.entity_id = ${entityColumn} AND n.box_id = ${boxColumn} ORDER BY n.id LIMIT 1)`;
}

const EDGE_COLUMNS = `e.id AS id, e.from_entity_id AS fromEntityId, e.to_entity_id AS toEntityId,
  ${nameInBoxSql({ entityColumn: 'e.from_entity_id', boxColumn: 'e.box_id' })} AS fromName,
  ${nameInBoxSql({ entityColumn: 'e.to_entity_id', boxColumn: 'e.box_id' })} AS toName, e.relation AS relation, e.label AS label,
  e.valid_from AS validFrom, e.valid_to AS validTo, e.status AS status, e.review_origin AS reviewOrigin, e.confidence AS confidence,
  e.evidence AS evidence, e.source_id AS sourceId`;

const EDGE_JOINS = 'edges_unified e';
const OWNER_NAME_SQL = nameInBoxSql({ entityColumn: 'c.owner_entity_id', boxColumn: 'c.box_id' });

const NEXT_ENTITY_SQL = 'CASE WHEN a.from_entity_id = p.entity_id THEN a.to_entity_id ELSE a.from_entity_id END';

function activeEdgeCondition({ prefix }: { prefix: string }): string {
  return `${prefix}status = '${FactStatus.Accepted}' AND ${prefix}valid_from <= ? AND (${prefix}valid_to IS NULL OR ${prefix}valid_to > ?)`;
}

export function factByIdStatement({ factId }: { factId: number }): SqlStatement {
  return { sql: `SELECT ${FACT_COLUMNS} FROM facts_unified WHERE id = ?`, params: [factId] };
}

export function timelineStatement({ entityId, limit }: { entityId: number; limit: number }): SqlStatement {
  return {
    sql: `SELECT ${FACT_COLUMNS} FROM facts_unified WHERE subject_entity_id = ? ORDER BY valid_from, id LIMIT ?`,
    params: [entityId, limit],
  };
}

export function predicateVersionsStatement({
  entityId,
  predicate,
  limit,
}: {
  entityId: number;
  predicate: string;
  limit: number;
}): SqlStatement {
  return {
    sql: `SELECT ${FACT_COLUMNS} FROM facts_unified WHERE subject_entity_id = ? AND predicate = ? ORDER BY valid_from, id LIMIT ?`,
    params: [entityId, predicate, limit],
  };
}

export function truthAtStatement({ entityId, predicate, date }: { entityId: number; predicate: string; date: string }): SqlStatement {
  return {
    sql: `SELECT ${FACT_COLUMNS} FROM facts_unified
      WHERE subject_entity_id = ? AND predicate = ? AND status = '${FactStatus.Accepted}'
        AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
      ORDER BY valid_from DESC, id DESC LIMIT 1`,
    params: [entityId, predicate, date, date],
  };
}

export function openCommitmentsStatement({ dueFrom, dueUntil, limit }: { dueFrom: string; dueUntil: string; limit: number }): SqlStatement {
  return {
    sql: `SELECT c.id, ${OWNER_NAME_SQL} AS owner, c.description, c.due_date AS dueDate, c.status,
        c.source_id AS sourceId, c.domain, c.sensitivity
      FROM commitments_unified c
      WHERE c.status = '${CommitmentStatus.Open}' AND c.due_date >= ? AND c.due_date <= ?
      ORDER BY c.due_date, c.id LIMIT ?`,
    params: [dueFrom, dueUntil, limit],
  };
}

export function ownerCommitmentsStatement({
  entityId,
  dueFrom,
  dueUntil,
  limit,
}: {
  entityId: number;
  dueFrom: string;
  dueUntil: string;
  limit: number;
}): SqlStatement {
  return {
    sql: `SELECT c.id, ${OWNER_NAME_SQL} AS owner, c.description, c.due_date AS dueDate, c.status,
        c.source_id AS sourceId, c.domain, c.sensitivity
      FROM commitments_unified c
      WHERE c.owner_entity_id = ? AND c.status = '${CommitmentStatus.Open}' AND c.due_date >= ? AND c.due_date <= ?
      ORDER BY c.due_date, c.id LIMIT ?`,
    params: [entityId, dueFrom, dueUntil, limit],
  };
}

export function pathsStatement({
  entityId,
  depth,
  limit,
  boxId,
  asOf,
  targetEntityId,
  boxScope,
  ignoredChunkKinds,
}: {
  entityId: number;
  depth: number;
  limit: number;
  boxId: number;
  asOf: string;
  targetEntityId?: number;
  boxScope?: BoxScope;
  ignoredChunkKinds: ChunkKind[];
}): SqlStatement {
  const scopeFilter = boxScope === undefined ? { sql: '', params: [] } : rowScopeClauseSql({ boxScope, prefix: 'a.' });
  const visibilityFilter = edgeVisibilitySql({ prefix: 'a.', ignoredChunkKinds });
  const targetFilter: { sql: string; params: SqlParameter[] } =
    targetEntityId === undefined ? { sql: '', params: [] } : { sql: ' AND entity_id = ?', params: [targetEntityId] };
  return {
    sql: `WITH RECURSIVE walk (entity_id, depth, trail, edge_trail) AS (
        SELECT CAST(? AS INTEGER), 0, ',' || CAST(? AS INTEGER) || ',', ','
        UNION ALL
        SELECT ${NEXT_ENTITY_SQL}, p.depth + 1, p.trail || ${NEXT_ENTITY_SQL} || ',', p.edge_trail || a.id || ','
        FROM walk p JOIN edges_unified a ON a.from_entity_id = p.entity_id OR a.to_entity_id = p.entity_id
        WHERE p.depth < ? AND a.box_id = ? AND ${activeEdgeCondition({ prefix: 'a.' })}
          AND instr(p.trail, ',' || ${NEXT_ENTITY_SQL} || ',') = 0${scopeFilter.sql}${visibilityFilter.sql}
      )
      SELECT entity_id AS entityId, MIN(depth) AS depth, edge_trail AS edgeTrail FROM walk
      WHERE depth > 0${targetFilter.sql} GROUP BY entity_id ORDER BY depth, entity_id LIMIT ?`,
    params: [
      entityId,
      entityId,
      depth,
      boxId,
      asOf,
      asOf,
      ...scopeFilter.params,
      ...visibilityFilter.params,
      ...targetFilter.params,
      limit,
    ],
  };
}

export function neighborEdgesStatement({
  entityId,
  boxId,
  asOf,
  relation,
  limit,
  boxScope,
  ignoredChunkKinds,
}: {
  entityId: number;
  boxId: number | null;
  asOf: string;
  relation?: RelationKind;
  limit: number;
  boxScope: BoxScope;
  ignoredChunkKinds: ChunkKind[];
}): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  const visibilityFilter = edgeVisibilitySql({ prefix: 'e.', ignoredChunkKinds });
  const relationFilter: { sql: string; params: SqlParameter[] } =
    relation === undefined ? { sql: '', params: [] } : { sql: ' AND e.relation = ?', params: [relation] };
  const boxFilter = boxFilterOf({ boxId });
  return {
    sql: `SELECT ${EDGE_COLUMNS} FROM ${EDGE_JOINS}
      WHERE (e.from_entity_id = ? OR e.to_entity_id = ?)${boxFilter.sql} AND ${activeEdgeCondition({ prefix: 'e.' })}${relationFilter.sql}${scopeFilter.sql}${visibilityFilter.sql}
      ORDER BY e.valid_from, e.id LIMIT ?`,
    params: [
      entityId,
      entityId,
      ...boxFilter.params,
      asOf,
      asOf,
      ...relationFilter.params,
      ...scopeFilter.params,
      ...visibilityFilter.params,
      limit,
    ],
  };
}

function boxFilterOf({ boxId }: { boxId: number | null }): { sql: string; params: SqlParameter[] } {
  return boxId === null ? { sql: '', params: [] } : { sql: ' AND e.box_id = ?', params: [boxId] };
}

export function edgesBetweenStatement({
  entityId,
  otherEntityId,
  boxId,
  limit,
  boxScope,
  ignoredChunkKinds,
}: {
  entityId: number;
  otherEntityId: number;
  boxId: number | null;
  limit: number;
  boxScope: BoxScope;
  ignoredChunkKinds: ChunkKind[];
}): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  const visibilityFilter = edgeVisibilitySql({ prefix: 'e.', ignoredChunkKinds });
  const boxFilter = boxFilterOf({ boxId });
  return {
    sql: `SELECT ${EDGE_COLUMNS} FROM ${EDGE_JOINS}
      WHERE ((e.from_entity_id = ? AND e.to_entity_id = ?) OR (e.from_entity_id = ? AND e.to_entity_id = ?))${boxFilter.sql}
        AND e.status <> '${FactStatus.Rejected}'${scopeFilter.sql}${visibilityFilter.sql}
      ORDER BY e.valid_from, e.id LIMIT ?`,
    params: [
      entityId,
      otherEntityId,
      otherEntityId,
      entityId,
      ...boxFilter.params,
      ...scopeFilter.params,
      ...visibilityFilter.params,
      limit,
    ],
  };
}

export function edgesByIdsStatement({
  edgeIds,
  boxScope,
  ignoredChunkKinds,
}: {
  edgeIds: number[];
  boxScope: BoxScope;
  ignoredChunkKinds: ChunkKind[];
}): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  const visibilityFilter = edgeVisibilitySql({ prefix: 'e.', ignoredChunkKinds });
  const edgeIdCondition = jsonInSql({ column: 'e.id', values: edgeIds });
  return {
    sql: `SELECT ${EDGE_COLUMNS} FROM ${EDGE_JOINS} WHERE ${edgeIdCondition.sql}${scopeFilter.sql}${visibilityFilter.sql}`,
    params: [...edgeIdCondition.params, ...scopeFilter.params, ...visibilityFilter.params],
  };
}

export function edgeByIdStatement({ edgeId, boxScope }: { edgeId: number; boxScope: BoxScope }): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS id, e.status AS status, e.review_origin AS reviewOrigin, e.domain AS domain, e.sensitivity AS sensitivity, e.box_id AS boxId
      FROM edges_unified e WHERE e.id = ?${scopeFilter.sql}`,
    params: [edgeId, ...scopeFilter.params],
  };
}

export function proposedEdgeIdsStatement({ limit, boxScope }: { limit: number; boxScope: BoxScope }): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS id FROM edges_unified e WHERE e.status = ? AND e.label IS NOT ?${scopeFilter.sql} ORDER BY e.id LIMIT ?`,
    params: [FactStatus.Proposed, EDGE_MERGE_CANDIDATE_LABEL, ...scopeFilter.params, limit],
  };
}

export function identityLinksOfStatement({ entityId, boxScope }: { entityId: number; boxScope: BoxScope }): SqlStatement {
  const ownScope = rowScopeClauseSql({ boxScope, prefix: 's.' });
  const otherScope = rowScopeClauseSql({ boxScope, prefix: 'o.' });
  return {
    sql: `SELECT o.entity_id AS entityId, MIN(o.name) AS name, b.slug AS box
      FROM entity_names s JOIN entity_names o ON o.entity_id = s.entity_id AND o.box_id <> s.box_id
        JOIN boxes b ON b.id = o.box_id
      WHERE s.entity_id = ?${ownScope.sql}${otherScope.sql}
      GROUP BY o.entity_id, o.box_id
      ORDER BY o.entity_id, o.box_id`,
    params: [entityId, ...ownScope.params, ...otherScope.params],
  };
}

export function commitmentByIdStatement({ commitmentId }: { commitmentId: number }): SqlStatement {
  return {
    sql: `SELECT c.id, ${OWNER_NAME_SQL} AS owner, c.description, c.due_date AS dueDate, c.status,
        c.source_id AS sourceId, c.domain, c.sensitivity
      FROM commitments_unified c WHERE c.id = ?`,
    params: [commitmentId],
  };
}

export function mentionsStatement({ entityId, limit }: { entityId: number; limit: number }): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, quote, domain, sensitivity FROM evidence_unified
      WHERE entity_id = ? AND kind = '${EvidenceKind.Mention}' ORDER BY id LIMIT ?`,
    params: [entityId, limit],
  };
}

export function sourcesWithDateStatement({ isoDate }: { isoDate: string }): SqlStatement {
  return {
    sql: `SELECT DISTINCT source_id AS sourceId FROM evidence_unified WHERE kind = '${EvidenceKind.Date}' AND iso_date = ?`,
    params: [isoDate],
  };
}

export function sourceDatesStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT quote, iso_date AS isoDate FROM evidence_unified WHERE source_id = ? AND kind = '${EvidenceKind.Date}' ORDER BY id`,
    params: [sourceId],
  };
}
