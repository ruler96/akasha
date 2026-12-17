import type { GrantScope } from './boxes';
import { scopeClause } from './graph-queries';
import type { Domain, Sensitivity } from './contract';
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
  limit,
}: {
  scope: GrantScope;
  boxSlug: string | null;
  sourceIds: string[];
  afterSourceId: string | null;
  limit: number;
}): SqlStatement {
  const filter = scopeClause({ scope, prefix: 's.' });
  const conditions: SqlStatement[] = [
    ...(boxSlug === null ? [] : [{ sql: 'b.slug = ?', params: [boxSlug] }]),
    ...(sourceIds.length === 0 ? [] : [{ sql: `s.id IN (${sourceIds.map(() => '?').join(', ')})`, params: sourceIds }]),
    ...(afterSourceId === null ? [] : [{ sql: 's.id > ?', params: [afterSourceId] }]),
  ];
  const extra = conditions.map((condition) => ` AND ${condition.sql}`).join('');
  const params: SqlParameter[] = [...filter.params, ...conditions.flatMap((condition) => condition.params), limit];
  return {
    sql: `SELECT s.id AS sourceId, q.text AS text, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId,
        s.divergences AS divergences, s.injection_suspected AS injectionSuspected
      FROM sources s JOIN boxes b ON b.id = s.box_id JOIN enrichment_queue q ON q.source_id = s.id
      WHERE s.superseded_by IS NULL AND NOT EXISTS (SELECT 1 FROM source_verification v WHERE v.source_id = s.id)${filter.sql}${extra}
      ORDER BY s.id LIMIT ?`,
    params,
  };
}

export function sourceVerifiedStatement({ sourceId, at }: { sourceId: string; at: string }): SqlStatement {
  return { sql: 'INSERT OR REPLACE INTO source_verification (source_id, verified_at) VALUES (?, ?)', params: [sourceId, at] };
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
