import { DATABASE_FALSE, HIDDEN_OWNER_NAME } from './constants';
import type { GrantScope } from './boxes';
import type { AgentRole, Domain, MediaType, Sensitivity } from './contract';
import type { MediaExtractionAction } from './media-extraction';
import { CommitmentStatus, EnrichmentStatus, FactStatus, type AuditedTable } from './graph-enums';
import { scopeClause, scopeCondition } from './graph-queries';
import type { SqlParameter, SqlStatement } from './sql-database';
import type { Tool } from './tool';

const ROLE_FACT_COLUMNS = `f.id AS id, f.predicate AS predicate, f.object_text AS object, f.valid_from AS validFrom,
  f.valid_to AS validTo, f.status AS status, f.source_id AS sourceId, f.domain AS domain, f.sensitivity AS sensitivity`;

export function entityByAliasStatement({ scope, normalizedAlias }: { scope: GrantScope; normalizedAlias: string }): SqlStatement {
  const aliasScope = scopeClause({ scope, prefix: 'a.' });
  const entityScope = scopeClause({ scope, prefix: 'e.' });
  return {
    sql: `SELECT DISTINCT e.id AS entityId, e.canonical_name AS name, e.kind AS kind, e.domain AS domain, e.sensitivity AS sensitivity, e.box_id AS boxId
      FROM entity_aliases a JOIN entities e ON e.id = a.entity_id
      WHERE a.normalized_alias = ?${aliasScope.sql}${entityScope.sql}`,
    params: [normalizedAlias, ...aliasScope.params, ...entityScope.params],
  };
}

export function entitiesInScopeStatement({ scope }: { scope: GrantScope }): SqlStatement {
  const filter = scopeCondition({ scope, prefix: 'e.' });
  return {
    sql: `SELECT e.id AS entityId, e.canonical_name AS name, e.kind AS kind, e.domain AS domain, e.sensitivity AS sensitivity, e.box_id AS boxId
      FROM entities e WHERE ${filter.sql}`,
    params: filter.params,
  };
}

export function roleTimelineStatement({ scope, entityId, limit }: { scope: GrantScope; entityId: number; limit: number }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS} FROM facts f
      WHERE f.subject_entity_id = ? AND f.status <> ?${filter.sql}
      ORDER BY f.valid_from, f.id LIMIT ?`,
    params: [entityId, FactStatus.Rejected, ...filter.params, limit],
  };
}

export function roleCurrentFactsStatement({
  scope,
  entityId,
  limit,
}: {
  scope: GrantScope;
  entityId: number;
  limit: number;
}): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS} FROM facts f
      WHERE f.subject_entity_id = ? AND f.status = ? AND f.valid_to IS NULL${filter.sql}
      ORDER BY f.valid_from, f.id LIMIT ?`,
    params: [entityId, FactStatus.Accepted, ...filter.params, limit],
  };
}

export function roleOpenCommitmentsStatement({
  scope,
  entityId,
  from,
  until,
  limit,
}: {
  scope: GrantScope;
  entityId: number | undefined;
  from: string;
  until: string;
  limit: number;
}): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'c.' });
  const ownerScope = scopeCondition({ scope, prefix: 'o.' });
  const ownerFilter: { sql: string; params: SqlParameter[] } =
    entityId === undefined ? { sql: '', params: [] } : { sql: ' AND c.owner_entity_id = ?', params: [entityId] };
  return {
    sql: `SELECT c.id AS id, CASE WHEN ${ownerScope.sql} THEN o.canonical_name ELSE ? END AS owner, c.description AS description, c.due_date AS dueDate,
        c.status AS status, c.source_id AS sourceId, c.domain AS domain, c.sensitivity AS sensitivity
      FROM commitments c JOIN entities o ON o.id = c.owner_entity_id
      WHERE c.status = ? AND c.due_date >= ? AND c.due_date <= ?${ownerFilter.sql}${filter.sql}
      ORDER BY c.due_date, c.id LIMIT ?`,
    params: [...ownerScope.params, HIDDEN_OWNER_NAME, CommitmentStatus.Open, from, until, ...ownerFilter.params, ...filter.params, limit],
  };
}

export function roleSourceStatement({ scope, sourceId }: { scope: GrantScope; sourceId: string }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 's.' });
  return {
    sql: `SELECT s.id AS id, s.media_type AS mediaType, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId
      FROM sources s WHERE s.id = ?${filter.sql}`,
    params: [sourceId, ...filter.params],
  };
}

export type ReadableSourceRow = {
  sourceId: string;
  title: string;
  box: string;
  mediaType: MediaType;
  originalDate: string | null;
  occurredAt: string | null;
  ingestedAt: string;
  url: string | null;
  supersededBy: string | null;
  partOfSourceId: string | null;
  partIndex: number | null;
  injectionSuspected: number;
  text: string | null;
};

export type SourceMediaRow = { sha256: string; mime: string; size: number };

export function readableSourceStatement({ scope, sourceId }: { scope: GrantScope; sourceId: string }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 's.' });
  const successorScope = scopeCondition({ scope, prefix: 'successor.' });
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title, b.slug AS box, s.media_type AS mediaType, s.original_date AS originalDate,
        s.occurred_at AS occurredAt, s.ingested_at AS ingestedAt, s.url AS url, s.injection_suspected AS injectionSuspected,
        (SELECT successor.id FROM sources successor WHERE successor.id = s.superseded_by AND ${successorScope.sql}) AS supersededBy,
        s.part_of_source_id AS partOfSourceId, s.part_index AS partIndex, q.text AS text
      FROM sources s JOIN boxes b ON b.id = s.box_id LEFT JOIN enrichment_queue q ON q.source_id = s.id
      WHERE s.id = ?${filter.sql}`,
    params: [...successorScope.params, sourceId, ...filter.params],
  };
}

export function sourceMediaStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT m.sha256 AS sha256, m.mime AS mime, m.size AS size
      FROM source_media sm JOIN media m ON m.sha256 = sm.sha256 WHERE sm.source_id = ? ORDER BY m.sha256`,
    params: [sourceId],
  };
}

export function sourceByHashStatement({ contentHash, boxId }: { contentHash: string; boxId: number }): SqlStatement {
  return { sql: 'SELECT id FROM sources WHERE content_hash = ? AND box_id = ?', params: [contentHash, boxId] };
}

export function roleQueueItemStatement({ scope, sourceId }: { scope: GrantScope; sourceId: string }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId, q.status AS status, q.domain AS domain, q.sensitivity AS sensitivity, q.box_id AS boxId
      FROM enrichment_queue q WHERE q.source_id = ?${filter.sql}`,
    params: [sourceId, ...filter.params],
  };
}

export function rolePendingStatement({ scope, limit }: { scope: GrantScope; limit: number }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId, s.media_type AS mediaType, q.text AS text, q.queued_at AS queuedAt,
        q.domain AS domain, q.sensitivity AS sensitivity
      FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE q.status = ? AND s.superseded_by IS NULL AND s.injection_suspected = ${DATABASE_FALSE}${filter.sql}
      ORDER BY q.queued_at, q.source_id LIMIT ?`,
    params: [EnrichmentStatus.Pending, ...filter.params, limit],
  };
}

export function roleQueuedSourcesStatement({
  scope,
  sourceIds,
  limit,
}: {
  scope: GrantScope;
  sourceIds: string[];
  limit: number;
}): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId FROM json_each(?) AS ids
      JOIN enrichment_queue q ON q.source_id = ids.value
      JOIN sources s ON s.id = q.source_id
      WHERE q.status = ? AND s.superseded_by IS NULL AND s.injection_suspected = ${DATABASE_FALSE}${filter.sql}
      ORDER BY ids.key LIMIT ?`,
    params: [JSON.stringify(sourceIds), EnrichmentStatus.Pending, ...filter.params, limit],
  };
}

export function roleRecentSourcesStatement({ scope, boxId, limit }: { scope: GrantScope; boxId: number; limit: number }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 's.' });
  return {
    sql: `SELECT s.title AS title, s.occurred_at AS occurredAt, s.ingested_at AS ingestedAt FROM sources s
      WHERE s.box_id = ? AND s.superseded_by IS NULL AND s.injection_suspected = ${DATABASE_FALSE}${filter.sql}
      ORDER BY s.ingested_at DESC, s.id DESC LIMIT ?`,
    params: [boxId, ...filter.params, limit],
  };
}

export function roleFactStatement({ scope, factId }: { scope: GrantScope; factId: number }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS}, f.subject_entity_id AS entityId, f.superseded_by AS supersededBy, f.box_id AS boxId
      FROM facts f WHERE f.id = ?${filter.sql}`,
    params: [factId, ...filter.params],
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

export function recentReadsStatement({ tool, since, limit }: { tool: Tool; since: string; limit: number }): SqlStatement {
  return {
    sql: 'SELECT happened_at AS happenedAt FROM read_audit WHERE tool = ? AND happened_at >= ? ORDER BY happened_at LIMIT ?',
    params: [tool, since, limit],
  };
}

export function searchRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Search rate limit reached; try again in ${retryAfterSeconds} seconds`;
}

export function auditStatement({
  role,
  action,
  table,
  target,
  detail,
  domain,
  sensitivity,
  boxId,
  at,
}: {
  role: AgentRole;
  action: Tool | MediaExtractionAction;
  table: AuditedTable;
  target: string;
  detail: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  at: string;
}): SqlStatement {
  return {
    sql: 'INSERT INTO audit (happened_at, actor, action, target_table, target_id, detail, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    params: [at, role, action, table, target, detail, domain, sensitivity, boxId],
  };
}
