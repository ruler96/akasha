import {
  Tool,
  type RecentVerification,
  type UnverifiedSource,
  type VerificationRepository,
  type BoxScope,
  type SourceEligibility,
} from '@akasha/core';
import { jsonInSql } from './json-in-sql';
import {
  divergencesStatement,
  sourceVerificationRequestedStatement,
  sourceVerifiedStatement,
  verifiedSourceStatements,
} from './verification-statements';
import { rowScopeClauseSql } from './box-scope-sql';
import { sourceEligibilitySql } from './enrichment-eligibility-sql';
import type { SqlDatabase } from './sql-database-port';
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
import { sqlWriteOperation } from './unit-of-work';

export function unverifiedSourcesStatement({
  boxScope,
  boxSlug,
  sourceIds,
  afterSourceId,
  includeUnrecorded,
  sourceEligibility,
  limit,
}: {
  boxScope: BoxScope;
  boxSlug: string | null;
  sourceIds: string[];
  afterSourceId: string | null;
  includeUnrecorded: boolean;
  sourceEligibility: SourceEligibility;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 's.' });
  const conditions: SqlStatement[] = [
    ...(boxSlug === null ? [] : [{ sql: 'b.slug = ?', params: [boxSlug] }]),
    ...(sourceIds.length === 0 ? [] : [jsonInSql({ column: 's.id', values: sourceIds })]),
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
      WHERE ${pending}${sourceEligibilitySql({ rule: sourceEligibility, prefix: 's.' })}${filter.sql}${extra}
      ORDER BY s.id LIMIT ?`,
    params,
  };
}

function recentVerificationsStatement({ since, limit }: { since: string; limit: number }): SqlStatement {
  return {
    sql: 'SELECT happened_at AS happenedAt FROM audit WHERE action = ? AND happened_at >= ? ORDER BY happened_at LIMIT ?',
    params: [Tool.VerifySources, since, limit],
  };
}

export function sqlVerificationRepository({ database }: { database: SqlDatabase }): VerificationRepository {
  return {
    unverifiedSources: (request) => database.all<UnverifiedSource>(unverifiedSourcesStatement(request)),
    recentVerifications: ({ since, limit }) => database.all<RecentVerification>(recentVerificationsStatement({ since, limit })),
    requestedOperation: ({ sourceId, at }) => sqlWriteOperation({ statements: [sourceVerificationRequestedStatement({ sourceId, at })] }),
    verifiedOperation: ({ sourceId, at }) => sqlWriteOperation({ statements: [sourceVerifiedStatement({ sourceId, at })] }),
    flagOperation: ({ sourceId, divergences, injectionSuspected }) =>
      sqlWriteOperation({ statements: [divergencesStatement({ sourceId, divergences, injectionSuspected })] }),
    verifyOperation: ({ sourceId, divergences, injectionSuspected, at }) =>
      sqlWriteOperation({ statements: verifiedSourceStatements({ sourceId, divergences, injectionSuspected, at }) }),
  };
}
