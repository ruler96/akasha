import type { AgentRole } from './contract';
import { CommitmentStatus, EvidenceKind, FactStatus, SearchKind, TermMatch } from './graph-enums';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import type { SqlParameter, SqlStatement } from './sql-database';
import { quoteFtsTerms } from './text';

const FACT_COLUMNS = `id, subject_entity_id AS subjectEntityId, predicate, object_text AS objectText, valid_from AS validFrom,
  valid_to AS validTo, status, source_id AS sourceId, domain, sensitivity`;

function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

export function scopeCondition({ role, prefix }: { role: AgentRole; prefix: string }): SqlStatement {
  const domains = domainsAllowedFor({ role });
  const sensitivities = sensitivitiesAllowedFor({ role });
  return {
    sql: `${prefix}domain IN (${placeholders({ values: domains })}) AND ${prefix}sensitivity IN (${placeholders({ values: sensitivities })})`,
    params: [...domains, ...sensitivities],
  };
}

export function scopeClause({ role, prefix }: { role: AgentRole; prefix: string }): SqlStatement {
  const condition = scopeCondition({ role, prefix });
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

export function pathsStatement({
  entityId,
  depth,
  limit,
  role,
}: {
  entityId: number;
  depth: number;
  limit: number;
  role?: AgentRole;
}): SqlStatement {
  const scope = role === undefined ? { sql: '', params: [] } : scopeClause({ role, prefix: 'a.' });
  return {
    sql: `WITH RECURSIVE walk (entity_id, depth, trail) AS (
        SELECT CAST(? AS INTEGER), 0, ',' || CAST(? AS INTEGER) || ','
        UNION ALL
        SELECT a.to_entity_id, p.depth + 1, p.trail || a.to_entity_id || ','
        FROM walk p JOIN edges a ON a.from_entity_id = p.entity_id
        WHERE p.depth < ? AND instr(p.trail, ',' || a.to_entity_id || ',') = 0${scope.sql}
      )
      SELECT entity_id AS entityId, MIN(depth) AS depth FROM walk
      WHERE depth > 0 GROUP BY entity_id ORDER BY depth, entity_id LIMIT ?`,
    params: [entityId, entityId, depth, ...scope.params, limit],
  };
}

export function searchStatement({
  terms,
  match,
  kind,
  role,
  limit,
}: {
  terms: string[];
  match: TermMatch;
  kind?: SearchKind;
  role?: AgentRole;
  limit: number;
}): SqlStatement {
  if (terms.length === 0) throw new Error('Search without terms');
  const kindFilter = kind === undefined ? { sql: '', params: [] } : { sql: ' AND kind = ?', params: [kind] };
  const scope = role === undefined ? { sql: '', params: [] } : scopeClause({ role, prefix: '' });
  return {
    sql: `SELECT kind, reference, source_id AS sourceId, domain, sensitivity, text
      FROM search_index WHERE search_index MATCH ?${kindFilter.sql}${scope.sql} ORDER BY rank LIMIT ?`,
    params: [quoteFtsTerms({ terms, match }), ...kindFilter.params, ...scope.params, limit],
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
  return { sql: 'SELECT canonical_name AS canonicalName, domain, sensitivity FROM entities WHERE id = ?', params: [entityId] };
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
