import type { GrantScope } from './boxes';
import { scopeClause } from './graph-queries';
import type { Domain, Sensitivity } from './contract';
import { Tool } from './tool';
import type { SqlParameter, SqlStatement } from './sql-database';

export type UnverifiedSource = {
  sourceId: string;
  text: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  divergences: string;
  injectionSuspected: number;
};

export function unverifiedSourcesStatement({
  scope,
  boxSlug,
  sourceIds,
  afterSourceId,
  includeUnrecorded,
  limit,
}: {
  scope: GrantScope;
  boxSlug: string | null;
  sourceIds: string[];
  afterSourceId: string | null;
  includeUnrecorded: boolean;
  limit: number;
}): SqlStatement {
  const filter = scopeClause({ scope, prefix: 's.' });
  const conditions: SqlStatement[] = [
    ...(boxSlug === null ? [] : [{ sql: 'b.slug = ?', params: [boxSlug] }]),
    ...(sourceIds.length === 0 ? [] : [{ sql: `s.id IN (${sourceIds.map(() => '?').join(', ')})`, params: sourceIds }]),
    ...(afterSourceId === null ? [] : [{ sql: 's.id > ?', params: [afterSourceId] }]),
  ];
  const pending = includeUnrecorded ? 'v.verified_at IS NULL' : 'v.requested_at IS NOT NULL AND v.verified_at IS NULL';
  const extra = conditions.map((condition) => ` AND ${condition.sql}`).join('');
  const params: SqlParameter[] = [...filter.params, ...conditions.flatMap((condition) => condition.params), limit];
  return {
    sql: `SELECT s.id AS sourceId, q.text AS text, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId,
        s.divergences AS divergences, s.injection_suspected AS injectionSuspected
      FROM sources s JOIN boxes b ON b.id = s.box_id JOIN enrichment_queue q ON q.source_id = s.id
        LEFT JOIN source_verification v ON v.source_id = s.id
      WHERE s.superseded_by IS NULL AND ${pending}${filter.sql}${extra}
      ORDER BY s.id LIMIT ?`,
    params,
  };
}

export function sourceVerificationRequestedStatement({ sourceId, at }: { sourceId: string; at: string }): SqlStatement {
  return { sql: 'INSERT INTO source_verification (source_id, requested_at) VALUES (?, ?)', params: [sourceId, at] };
}

export function sourceVerifiedStatement({ sourceId, at }: { sourceId: string; at: string }): SqlStatement {
  return {
    sql: 'INSERT INTO source_verification (source_id, requested_at, verified_at) VALUES (?, ?, ?) ON CONFLICT (source_id) DO UPDATE SET verified_at = excluded.verified_at',
    params: [sourceId, at, at],
  };
}

export function recentVerificationsStatement({ since, limit }: { since: string; limit: number }): SqlStatement {
  return {
    sql: 'SELECT happened_at AS happenedAt FROM audit WHERE action = ? AND happened_at >= ? ORDER BY happened_at LIMIT ?',
    params: [Tool.VerifySources, since, limit],
  };
}

export function verificationRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Verification rate limit reached; try again in ${retryAfterSeconds} seconds`;
}

export function verifiedSourceStatements({
  sourceId,
  divergences,
  injectionSuspected,
  at,
}: {
  sourceId: string;
  divergences: string[];
  injectionSuspected: boolean;
  at: string;
}): SqlStatement[] {
  return [
    {
      sql: 'UPDATE sources SET divergences = ?, injection_suspected = ? WHERE id = ?',
      params: [JSON.stringify(divergences), injectionSuspected ? 1 : 0, sourceId],
    },
    sourceVerifiedStatement({ sourceId, at }),
  ];
}
