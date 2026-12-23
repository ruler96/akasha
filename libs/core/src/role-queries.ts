import { HIDDEN_OWNER_NAME } from './constants';
import type { GrantScope } from './boxes';
import type { AuditEntry } from './audit-log';
import type { MediaType } from './contract';
import { scopeClause, scopeCondition } from './graph-queries';
import type { SqlParameter, SqlStatement } from './sql-database';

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

export function sourceByHashStatement({ contentHash, boxId }: { contentHash: string; boxId: number }): SqlStatement {
  return { sql: 'SELECT id FROM sources WHERE content_hash = ? AND box_id = ?', params: [contentHash, boxId] };
}

export function searchRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Search rate limit reached; try again in ${retryAfterSeconds} seconds`;
}

export function auditStatement({ role, action, table, target, detail, domain, sensitivity, boxId, at }: AuditEntry): SqlStatement {
  return {
    sql: 'INSERT INTO audit (happened_at, actor, action, target_table, target_id, detail, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    params: [at, role, action, table, target, detail, domain, sensitivity, boxId],
  };
}
