import { HIDDEN_OWNER_NAME } from './constants';
import type { AgentRole, Domain, Sensitivity } from './contract';
import { CommitmentStatus, EnrichmentStatus, FactStatus, type AuditedTable } from './graph-enums';
import { scopeClause, scopeCondition } from './graph-queries';
import type { SqlParameter, SqlStatement } from './sql-database';
import type { Tool } from './tool';

const ROLE_FACT_COLUMNS = `f.id AS id, f.predicate AS predicate, f.object_text AS object, f.valid_from AS validFrom,
  f.valid_to AS validTo, f.status AS status, f.source_id AS sourceId, f.domain AS domain, f.sensitivity AS sensitivity`;

export function entityByAliasStatement({ role, normalizedAlias }: { role: AgentRole; normalizedAlias: string }): SqlStatement {
  const aliasScope = scopeClause({ role, prefix: 'a.' });
  const entityScope = scopeClause({ role, prefix: 'e.' });
  return {
    sql: `SELECT DISTINCT e.id AS entityId, e.canonical_name AS name, e.kind AS kind, e.domain AS domain, e.sensitivity AS sensitivity
      FROM entity_aliases a JOIN entities e ON e.id = a.entity_id
      WHERE a.normalized_alias = ?${aliasScope.sql}${entityScope.sql}`,
    params: [normalizedAlias, ...aliasScope.params, ...entityScope.params],
  };
}

export function entitiesInScopeStatement({ role }: { role: AgentRole }): SqlStatement {
  const scope = scopeCondition({ role, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS entityId, e.canonical_name AS name, e.kind AS kind, e.domain AS domain, e.sensitivity AS sensitivity
      FROM entities e WHERE ${scope.sql}`,
    params: scope.params,
  };
}

export function roleTimelineStatement({ role, entityId, limit }: { role: AgentRole; entityId: number; limit: number }): SqlStatement {
  const scope = scopeClause({ role, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS} FROM facts f
      WHERE f.subject_entity_id = ? AND f.status <> ?${scope.sql}
      ORDER BY f.valid_from, f.id LIMIT ?`,
    params: [entityId, FactStatus.Rejected, ...scope.params, limit],
  };
}

export function roleCurrentFactsStatement({ role, entityId, limit }: { role: AgentRole; entityId: number; limit: number }): SqlStatement {
  const scope = scopeClause({ role, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS} FROM facts f
      WHERE f.subject_entity_id = ? AND f.status = ? AND f.valid_to IS NULL${scope.sql}
      ORDER BY f.valid_from, f.id LIMIT ?`,
    params: [entityId, FactStatus.Accepted, ...scope.params, limit],
  };
}

export function roleOpenCommitmentsStatement({
  role,
  entityId,
  from,
  until,
  limit,
}: {
  role: AgentRole;
  entityId: number | undefined;
  from: string;
  until: string;
  limit: number;
}): SqlStatement {
  const scope = scopeClause({ role, prefix: 'c.' });
  const ownerScope = scopeCondition({ role, prefix: 'o.' });
  const ownerFilter: { sql: string; params: SqlParameter[] } =
    entityId === undefined ? { sql: '', params: [] } : { sql: ' AND c.owner_entity_id = ?', params: [entityId] };
  return {
    sql: `SELECT c.id AS id, CASE WHEN ${ownerScope.sql} THEN o.canonical_name ELSE ? END AS owner, c.description AS description, c.due_date AS dueDate,
        c.status AS status, c.source_id AS sourceId, c.domain AS domain, c.sensitivity AS sensitivity
      FROM commitments c JOIN entities o ON o.id = c.owner_entity_id
      WHERE c.status = ? AND c.due_date >= ? AND c.due_date <= ?${ownerFilter.sql}${scope.sql}
      ORDER BY c.due_date, c.id LIMIT ?`,
    params: [...ownerScope.params, HIDDEN_OWNER_NAME, CommitmentStatus.Open, from, until, ...ownerFilter.params, ...scope.params, limit],
  };
}

export function roleSourceStatement({ role, sourceId }: { role: AgentRole; sourceId: string }): SqlStatement {
  const scope = scopeClause({ role, prefix: 's.' });
  return {
    sql: `SELECT s.id AS id, s.media_type AS mediaType, s.domain AS domain, s.sensitivity AS sensitivity
      FROM sources s WHERE s.id = ?${scope.sql}`,
    params: [sourceId, ...scope.params],
  };
}

export function sourceByHashStatement({
  contentHash,
  domain,
  sensitivity,
}: {
  contentHash: string;
  domain: Domain;
  sensitivity: Sensitivity;
}): SqlStatement {
  return {
    sql: 'SELECT id FROM sources WHERE content_hash = ? AND domain = ? AND sensitivity = ?',
    params: [contentHash, domain, sensitivity],
  };
}

export function roleQueueItemStatement({ role, sourceId }: { role: AgentRole; sourceId: string }): SqlStatement {
  const scope = scopeClause({ role, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId, q.status AS status, q.domain AS domain, q.sensitivity AS sensitivity
      FROM enrichment_queue q WHERE q.source_id = ?${scope.sql}`,
    params: [sourceId, ...scope.params],
  };
}

export function rolePendingStatement({ role, limit }: { role: AgentRole; limit: number }): SqlStatement {
  const scope = scopeClause({ role, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId, s.media_type AS mediaType, q.text AS text, q.queued_at AS queuedAt,
        q.domain AS domain, q.sensitivity AS sensitivity
      FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE q.status = ?${scope.sql}
      ORDER BY q.queued_at, q.source_id LIMIT ?`,
    params: [EnrichmentStatus.Pending, ...scope.params, limit],
  };
}

export function roleFactStatement({ role, factId }: { role: AgentRole; factId: number }): SqlStatement {
  const scope = scopeClause({ role, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS}, f.subject_entity_id AS entityId, f.superseded_by AS supersededBy
      FROM facts f WHERE f.id = ?${scope.sql}`,
    params: [factId, ...scope.params],
  };
}

export function readAuditStatement({
  role,
  clientId,
  tool,
  count,
  at,
}: {
  role: AgentRole;
  clientId: string;
  tool: Tool;
  count: number;
  at: string;
}): SqlStatement {
  return {
    sql: 'INSERT INTO read_audit (happened_at, role, client_id, tool, count) VALUES (?, ?, ?, ?, ?)',
    params: [at, role, clientId, tool, count],
  };
}

export function auditStatement({
  role,
  action,
  table,
  target,
  detail,
  domain,
  sensitivity,
  at,
}: {
  role: AgentRole;
  action: Tool;
  table: AuditedTable;
  target: string;
  detail: string;
  domain: Domain;
  sensitivity: Sensitivity;
  at: string;
}): SqlStatement {
  return {
    sql: 'INSERT INTO audit (happened_at, actor, action, target_table, target_id, detail, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    params: [at, role, action, table, target, detail, domain, sensitivity],
  };
}
