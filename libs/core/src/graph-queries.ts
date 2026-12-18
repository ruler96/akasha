import { boxVisibility, type GrantScope } from './boxes';
import {
  SEARCH_LINES_PER_SOURCE,
  SEARCH_SNIPPET_CLOSING,
  SEARCH_SNIPPET_ELLIPSIS,
  SEARCH_SNIPPET_OPENING,
  SEARCH_SNIPPET_TOKENS,
} from './constants';
import type { RelationKind } from './contract';
import { CommitmentStatus, EvidenceKind, FactStatus, SearchKind, TermMatch } from './graph-enums';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import type { SqlParameter, SqlStatement } from './sql-database';
import { quoteFtsTerms } from './text';

const FACT_COLUMNS = `id, subject_entity_id AS subjectEntityId, predicate, object_text AS objectText, valid_from AS validFrom,
  valid_to AS validTo, status, source_id AS sourceId, domain, sensitivity`;

function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

export function scopeCondition({ scope, prefix }: { scope: GrantScope; prefix: string }): SqlStatement {
  const domains = domainsAllowedFor({ role: scope.role });
  const sensitivities = sensitivitiesAllowedFor({ role: scope.role });
  const visibility = boxVisibility({ scope, alias: 'visible_box.' });
  return {
    sql: `${prefix}domain IN (${placeholders({ values: domains })}) AND ${prefix}sensitivity IN (${placeholders({ values: sensitivities })})
      AND ${prefix}box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE ${visibility.sql})`,
    params: [...domains, ...sensitivities, ...visibility.params],
  };
}

export function scopeClause({ scope, prefix }: { scope: GrantScope; prefix: string }): SqlStatement {
  const condition = scopeCondition({ scope, prefix });
  return { sql: ` AND ${condition.sql}`, params: condition.params };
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

const EDGE_COLUMNS = `e.id AS id, e.from_entity_id AS fromEntityId, e.to_entity_id AS toEntityId, f.canonical_name AS fromName,
  t.canonical_name AS toName, e.relation AS relation, e.label AS label, e.valid_from AS validFrom, e.valid_to AS validTo,
  e.status AS status, e.confidence AS confidence, e.evidence AS evidence, e.source_id AS sourceId`;
const EDGE_JOINS = 'edges e JOIN entities f ON f.id = e.from_entity_id JOIN entities t ON t.id = e.to_entity_id';
const NEXT_ENTITY_SQL = 'CASE WHEN a.from_entity_id = p.entity_id THEN a.to_entity_id ELSE a.from_entity_id END';

function activeEdgeCondition({ prefix }: { prefix: string }): string {
  return `${prefix}status = '${FactStatus.Accepted}' AND ${prefix}valid_from <= ? AND (${prefix}valid_to IS NULL OR ${prefix}valid_to > ?)`;
}

export function pathsStatement({
  entityId,
  depth,
  limit,
  boxId,
  asOf,
  targetEntityId,
  scope,
}: {
  entityId: number;
  depth: number;
  limit: number;
  boxId: number;
  asOf: string;
  targetEntityId?: number;
  scope?: GrantScope;
}): SqlStatement {
  const scopeFilter = scope === undefined ? { sql: '', params: [] } : scopeClause({ scope, prefix: 'a.' });
  const targetFilter: { sql: string; params: SqlParameter[] } =
    targetEntityId === undefined ? { sql: '', params: [] } : { sql: ' AND entity_id = ?', params: [targetEntityId] };
  return {
    sql: `WITH RECURSIVE walk (entity_id, depth, trail, edge_trail) AS (
        SELECT CAST(? AS INTEGER), 0, ',' || CAST(? AS INTEGER) || ',', ','
        UNION ALL
        SELECT ${NEXT_ENTITY_SQL}, p.depth + 1, p.trail || ${NEXT_ENTITY_SQL} || ',', p.edge_trail || a.id || ','
        FROM walk p JOIN edges a ON a.from_entity_id = p.entity_id OR a.to_entity_id = p.entity_id
        WHERE p.depth < ? AND a.box_id = ? AND ${activeEdgeCondition({ prefix: 'a.' })}
          AND instr(p.trail, ',' || ${NEXT_ENTITY_SQL} || ',') = 0${scopeFilter.sql}
      )
      SELECT entity_id AS entityId, MIN(depth) AS depth, edge_trail AS edgeTrail FROM walk
      WHERE depth > 0${targetFilter.sql} GROUP BY entity_id ORDER BY depth, entity_id LIMIT ?`,
    params: [entityId, entityId, depth, boxId, asOf, asOf, ...scopeFilter.params, ...targetFilter.params, limit],
  };
}

export function neighborEdgesStatement({
  entityId,
  boxId,
  asOf,
  relation,
  limit,
  scope,
}: {
  entityId: number;
  boxId: number;
  asOf: string;
  relation?: RelationKind;
  limit: number;
  scope: GrantScope;
}): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'e.' });
  const relationFilter: { sql: string; params: SqlParameter[] } =
    relation === undefined ? { sql: '', params: [] } : { sql: ' AND e.relation = ?', params: [relation] };
  return {
    sql: `SELECT ${EDGE_COLUMNS} FROM ${EDGE_JOINS}
      WHERE (e.from_entity_id = ? OR e.to_entity_id = ?) AND e.box_id = ? AND ${activeEdgeCondition({ prefix: 'e.' })}${relationFilter.sql}${scopeFilter.sql}
      ORDER BY e.valid_from, e.id LIMIT ?`,
    params: [entityId, entityId, boxId, asOf, asOf, ...relationFilter.params, ...scopeFilter.params, limit],
  };
}

export function edgesBetweenStatement({
  entityId,
  otherEntityId,
  boxId,
  limit,
  scope,
}: {
  entityId: number;
  otherEntityId: number;
  boxId: number;
  limit: number;
  scope: GrantScope;
}): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'e.' });
  return {
    sql: `SELECT ${EDGE_COLUMNS} FROM ${EDGE_JOINS}
      WHERE ((e.from_entity_id = ? AND e.to_entity_id = ?) OR (e.from_entity_id = ? AND e.to_entity_id = ?))
        AND e.box_id = ? AND e.status <> '${FactStatus.Rejected}'${scopeFilter.sql}
      ORDER BY e.valid_from, e.id LIMIT ?`,
    params: [entityId, otherEntityId, otherEntityId, entityId, boxId, ...scopeFilter.params, limit],
  };
}

export function edgesByIdsStatement({ edgeIds, scope }: { edgeIds: number[]; scope: GrantScope }): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'e.' });
  return {
    sql: `SELECT ${EDGE_COLUMNS} FROM ${EDGE_JOINS} WHERE e.id IN (${placeholders({ values: edgeIds })})${scopeFilter.sql}`,
    params: [...edgeIds, ...scopeFilter.params],
  };
}

export function edgeByIdStatement({ edgeId, scope }: { edgeId: number; scope: GrantScope }): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS id, e.status AS status, e.domain AS domain, e.sensitivity AS sensitivity, e.box_id AS boxId
      FROM edges e WHERE e.id = ?${scopeFilter.sql}`,
    params: [edgeId, ...scopeFilter.params],
  };
}

export function identityLinksOfStatement({ entityId, scope }: { entityId: number; scope: GrantScope }): SqlStatement {
  const ownScope = scopeClause({ scope, prefix: 's.' });
  const otherScope = scopeClause({ scope, prefix: 'o.' });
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

export type SearchRow = {
  kind: SearchKind;
  reference: string | number;
  sourceId: string;
  snippet: string;
  position: number | null;
  score: number;
  title: string;
  box: string;
  originalDate: string | null;
  ingestedAt: string;
  injectionSuspected: number;
};

export function searchStatement({
  terms,
  match,
  prefixMinLength,
  kind,
  sourceIds,
  scope,
  limit,
}: {
  terms: string[];
  match: TermMatch;
  prefixMinLength?: number;
  kind?: SearchKind;
  sourceIds?: string[];
  scope?: GrantScope;
  limit: number;
}): SqlStatement {
  if (terms.length === 0) throw new Error('Search without terms');
  const kindFilter = kind === undefined ? { sql: '', params: [] } : { sql: ' AND si.kind = ?', params: [kind] };
  const sourceFilter: { sql: string; params: SqlParameter[] } =
    sourceIds === undefined
      ? { sql: '', params: [] }
      : { sql: ` AND si.source_id IN (${placeholders({ values: sourceIds })})`, params: sourceIds };
  const scopeFilter = scope === undefined ? { sql: '', params: [] } : scopeClause({ scope, prefix: 'si.' });
  return {
    sql: `WITH matched AS (
        SELECT si.kind AS kind, si.reference AS reference, si.source_id AS sourceId,
          snippet(search_index, 0, ?, ?, ?, ?) AS snippet, ev.span_start AS position, si.rank AS score
        FROM search_index si LEFT JOIN evidence ev ON si.kind = '${SearchKind.Excerpt}' AND ev.id = CAST(si.reference AS INTEGER)
        WHERE search_index MATCH ?${kindFilter.sql}${sourceFilter.sql}${scopeFilter.sql}
      ), ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY sourceId ORDER BY score) AS lineRank,
          MIN(score) OVER (PARTITION BY sourceId) AS sourceScore FROM matched
      ), ordered AS (
        SELECT *, DENSE_RANK() OVER (ORDER BY sourceScore, sourceId) AS sourceRank FROM ranked
      )
      SELECT o.kind AS kind, o.reference AS reference, o.sourceId AS sourceId, o.snippet AS snippet, o.position AS position,
        -o.sourceScore AS score, s.title AS title, b.slug AS box, s.original_date AS originalDate, s.ingested_at AS ingestedAt,
        s.injection_suspected AS injectionSuspected
      FROM ordered o JOIN sources s ON s.id = o.sourceId JOIN boxes b ON b.id = s.box_id
      WHERE o.lineRank <= ? AND o.sourceRank <= ? ORDER BY o.sourceRank, o.lineRank`,
    params: [
      SEARCH_SNIPPET_OPENING,
      SEARCH_SNIPPET_CLOSING,
      SEARCH_SNIPPET_ELLIPSIS,
      SEARCH_SNIPPET_TOKENS,
      quoteFtsTerms({ terms, match, prefixMinLength }),
      ...kindFilter.params,
      ...sourceFilter.params,
      ...scopeFilter.params,
      SEARCH_LINES_PER_SOURCE,
      limit,
    ],
  };
}

export type PassagePositionRow = { sourceId: string; position: number };

export function passagePositionsStatement({ term, scope, limit }: { term: string; scope: GrantScope; limit: number }): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'si.' });
  return {
    sql: `SELECT si.source_id AS sourceId, ev.span_start AS position
      FROM search_index si JOIN evidence ev ON ev.id = CAST(si.reference AS INTEGER)
      WHERE search_index MATCH ? AND si.kind = '${SearchKind.Excerpt}'${scopeFilter.sql} LIMIT ?`,
    params: [quoteFtsTerms({ terms: [term], match: TermMatch.All }), ...scopeFilter.params, limit],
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

export function entityNameStatement({ entityId }: { entityId: number }): SqlStatement {
  return { sql: 'SELECT canonical_name AS canonicalName FROM entities WHERE id = ?', params: [entityId] };
}

export function entityScopeStatement({ entityId }: { entityId: number }): SqlStatement {
  return {
    sql: 'SELECT canonical_name AS canonicalName, domain, sensitivity, box_id AS boxId FROM entities WHERE id = ?',
    params: [entityId],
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
