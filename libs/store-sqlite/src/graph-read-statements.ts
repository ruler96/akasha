import { boxScopeConditionSql, rowScopeClauseSql } from './box-scope-sql';
import { edgeVisibilitySql } from './edge-visibility-sql';
import {
  ChunkKind,
  CommitmentStatus,
  EDGE_MERGE_CANDIDATE_LABEL,
  EvidenceKind,
  FactStatus,
  HIDDEN_OWNER_NAME,
  jsonInSql,
  type BoxScope,
  type RelationKind,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';

const FACT_COLUMNS = `id, subject_entity_id AS subjectEntityId, predicate, object_text AS objectText, valid_from AS validFrom,
  valid_to AS validTo, status, source_id AS sourceId, domain, sensitivity`;

function edgeColumnsOf({ boxScope }: { boxScope: BoxScope }): { sql: string; params: SqlParameter[] } {
  const fromVisible = boxScopeConditionSql({ boxScope, prefix: 'f.' });
  const toVisible = boxScopeConditionSql({ boxScope, prefix: 't.' });
  return {
    sql: `e.id AS id, e.from_entity_id AS fromEntityId, e.to_entity_id AS toEntityId,
  CASE WHEN ${fromVisible.sql} THEN f.canonical_name ELSE ? END AS fromName,
  CASE WHEN ${toVisible.sql} THEN t.canonical_name ELSE ? END AS toName, e.relation AS relation, e.label AS label,
  e.valid_from AS validFrom, e.valid_to AS validTo, e.status AS status, e.review_origin AS reviewOrigin,
  e.confidence AS confidence, e.evidence AS evidence, e.source_id AS sourceId`,
    params: [...fromVisible.params, HIDDEN_OWNER_NAME, ...toVisible.params, HIDDEN_OWNER_NAME],
  };
}

const EDGE_JOINS = 'edges e JOIN entities f ON f.id = e.from_entity_id JOIN entities t ON t.id = e.to_entity_id';

const NEXT_ENTITY_SQL = 'CASE WHEN a.from_entity_id = p.entity_id THEN a.to_entity_id ELSE a.from_entity_id END';

function activeEdgeCondition({ prefix }: { prefix: string }): string {
  return `${prefix}status = '${FactStatus.Accepted}' AND ${prefix}valid_from <= ? AND (${prefix}valid_to IS NULL OR ${prefix}valid_to > ?)`;
}

export function factByIdStatement({ factId }: { factId: number }): SqlStatement {
  return { sql: `SELECT ${FACT_COLUMNS} FROM facts WHERE id = ?`, params: [factId] };
}

export function timelineStatement({ entityId, limit }: { entityId: number; limit: number }): SqlStatement {
  return {
    sql: `SELECT ${FACT_COLUMNS} FROM facts WHERE subject_entity_id = ? ORDER BY valid_from, id LIMIT ?`,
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
    sql: `SELECT ${FACT_COLUMNS} FROM facts WHERE subject_entity_id = ? AND predicate = ? ORDER BY valid_from, id LIMIT ?`,
    params: [entityId, predicate, limit],
  };
}

export function truthAtStatement({ entityId, predicate, date }: { entityId: number; predicate: string; date: string }): SqlStatement {
  return {
    sql: `SELECT ${FACT_COLUMNS} FROM facts
      WHERE subject_entity_id = ? AND predicate = ? AND status = '${FactStatus.Accepted}'
        AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
      ORDER BY valid_from DESC, id DESC LIMIT 1`,
    params: [entityId, predicate, date, date],
  };
}

export function openCommitmentsStatement({ dueFrom, dueUntil, limit }: { dueFrom: string; dueUntil: string; limit: number }): SqlStatement {
  return {
    sql: `SELECT c.id, o.canonical_name AS owner, c.description, c.due_date AS dueDate, c.status,
        c.source_id AS sourceId, c.domain, c.sensitivity
      FROM commitments c JOIN entities o ON o.id = c.owner_entity_id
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
    sql: `SELECT c.id, o.canonical_name AS owner, c.description, c.due_date AS dueDate, c.status,
        c.source_id AS sourceId, c.domain, c.sensitivity
      FROM commitments c JOIN entities o ON o.id = c.owner_entity_id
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
        FROM walk p JOIN edges a ON a.from_entity_id = p.entity_id OR a.to_entity_id = p.entity_id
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
  const columns = edgeColumnsOf({ boxScope });
  return {
    sql: `SELECT ${columns.sql} FROM ${EDGE_JOINS}
      WHERE (e.from_entity_id = ? OR e.to_entity_id = ?)${boxFilter.sql} AND ${activeEdgeCondition({ prefix: 'e.' })}${relationFilter.sql}${scopeFilter.sql}${visibilityFilter.sql}
      ORDER BY e.valid_from, e.id LIMIT ?`,
    params: [
      ...columns.params,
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
  const columns = edgeColumnsOf({ boxScope });
  return {
    sql: `SELECT ${columns.sql} FROM ${EDGE_JOINS}
      WHERE ((e.from_entity_id = ? AND e.to_entity_id = ?) OR (e.from_entity_id = ? AND e.to_entity_id = ?))${boxFilter.sql}
        AND e.status <> '${FactStatus.Rejected}'${scopeFilter.sql}${visibilityFilter.sql}
      ORDER BY e.valid_from, e.id LIMIT ?`,
    params: [
      ...columns.params,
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
  const columns = edgeColumnsOf({ boxScope });
  return {
    sql: `SELECT ${columns.sql} FROM ${EDGE_JOINS} WHERE ${edgeIdCondition.sql}${scopeFilter.sql}${visibilityFilter.sql}`,
    params: [...columns.params, ...edgeIdCondition.params, ...scopeFilter.params, ...visibilityFilter.params],
  };
}

export function edgeByIdStatement({ edgeId, boxScope }: { edgeId: number; boxScope: BoxScope }): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS id, e.status AS status, e.review_origin AS reviewOrigin, e.domain AS domain, e.sensitivity AS sensitivity, e.box_id AS boxId
      FROM edges e WHERE e.id = ?${scopeFilter.sql}`,
    params: [edgeId, ...scopeFilter.params],
  };
}

export function proposedEdgeIdsStatement({ limit, boxScope }: { limit: number; boxScope: BoxScope }): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS id FROM edges e WHERE e.status = ? AND e.label IS NOT ?${scopeFilter.sql} ORDER BY e.id LIMIT ?`,
    params: [FactStatus.Proposed, EDGE_MERGE_CANDIDATE_LABEL, ...scopeFilter.params, limit],
  };
}

export function identityLinksOfStatement({ entityId, boxScope }: { entityId: number; boxScope: BoxScope }): SqlStatement {
  const ownScope = rowScopeClauseSql({ boxScope, prefix: 's.' });
  const otherScope = rowScopeClauseSql({ boxScope, prefix: 'o.' });
  return {
    sql: `SELECT o.id AS entityId, o.canonical_name AS name, b.slug AS box
      FROM entities s JOIN identity_links l ON l.entity_a_id = s.id OR l.entity_b_id = s.id
        JOIN entities o ON o.id = CASE WHEN l.entity_a_id = s.id THEN l.entity_b_id ELSE l.entity_a_id END
        JOIN boxes b ON b.id = o.box_id
      WHERE s.id = ?${ownScope.sql}${otherScope.sql}
      ORDER BY o.id`,
    params: [entityId, ...ownScope.params, ...otherScope.params],
  };
}

export function commitmentByIdStatement({ commitmentId }: { commitmentId: number }): SqlStatement {
  return {
    sql: `SELECT c.id, o.canonical_name AS owner, c.description, c.due_date AS dueDate, c.status,
        c.source_id AS sourceId, c.domain, c.sensitivity
      FROM commitments c JOIN entities o ON o.id = c.owner_entity_id WHERE c.id = ?`,
    params: [commitmentId],
  };
}

export function mentionsStatement({ entityId, limit }: { entityId: number; limit: number }): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, quote, domain, sensitivity FROM evidence
      WHERE entity_id = ? AND kind = '${EvidenceKind.Mention}' ORDER BY id LIMIT ?`,
    params: [entityId, limit],
  };
}

export function sourcesWithDateStatement({ isoDate }: { isoDate: string }): SqlStatement {
  return {
    sql: `SELECT DISTINCT source_id AS sourceId FROM evidence WHERE kind = '${EvidenceKind.Date}' AND iso_date = ?`,
    params: [isoDate],
  };
}

export function sourceDatesStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT quote, iso_date AS isoDate FROM evidence WHERE source_id = ? AND kind = '${EvidenceKind.Date}' ORDER BY id`,
    params: [sourceId],
  };
}
