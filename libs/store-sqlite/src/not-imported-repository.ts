import {
  type Domain,
  type GrantScope,
  type NotImportedRepository,
  type NotImportedRow,
  type Sensitivity,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';
import { scopeCondition } from './graph-queries';
import { auditStatement } from './audit-statements';

function recordNotImportedStatement({
  boxId,
  domain,
  sensitivity,
  sha256,
  name,
  mime,
  size,
  reason,
  detail,
  at,
}: {
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  sha256: string;
  name: string;
  mime: string;
  size: number;
  reason: string;
  detail: string | null;
  at: string;
}): SqlStatement {
  return {
    sql: `INSERT INTO not_imported (box_id, domain, sensitivity, sha256, name, mime, size, reason, detail, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (box_id, sha256) DO UPDATE SET name = excluded.name, mime = excluded.mime, size = excluded.size,
        reason = excluded.reason, detail = excluded.detail, recorded_at = excluded.recorded_at`,
    params: [boxId, domain, sensitivity, sha256, name, mime, size, reason, detail, at],
  };
}

function liveVisibleWhere({ scope, since }: { scope: GrantScope; since: string }): SqlStatement {
  const visibility = scopeCondition({ scope, prefix: 'n.' });
  return {
    sql: `n.recorded_at > ? AND NOT EXISTS (SELECT 1 FROM source_media m WHERE m.sha256 = n.sha256) AND ${visibility.sql}`,
    params: [since, ...visibility.params],
  };
}

function notImportedPageStatement({
  scope,
  since,
  limit,
  offset,
}: {
  scope: GrantScope;
  since: string;
  limit: number;
  offset: number;
}): SqlStatement {
  const where = liveVisibleWhere({ scope, since });
  return {
    sql: `SELECT b.slug AS box, n.name AS name, n.mime AS mime, n.size AS size, n.reason AS reason, n.detail AS detail, n.sha256 AS sha256, n.recorded_at AS recordedAt
      FROM not_imported n JOIN boxes b ON b.id = n.box_id
      WHERE ${where.sql} ORDER BY n.id DESC LIMIT ? OFFSET ?`,
    params: [...where.params, limit, offset],
  };
}

function notImportedCountStatement({ scope, since }: { scope: GrantScope; since: string }): SqlStatement {
  const where = liveVisibleWhere({ scope, since });
  return { sql: `SELECT COUNT(*) AS count FROM not_imported n WHERE ${where.sql}`, params: where.params };
}

function purgeExpiredNotImportedStatement({ since }: { since: string }): SqlStatement {
  return { sql: 'DELETE FROM not_imported WHERE recorded_at <= ?', params: [since] };
}

export function sqlNotImportedRepository({ database }: { database: SqlDatabase }): NotImportedRepository {
  return {
    recordNotImported: ({ entries, purgeSince }) =>
      database.transaction([
        purgeExpiredNotImportedStatement({ since: purgeSince }),
        ...entries.flatMap(({ record, audit }) => [recordNotImportedStatement(record), auditStatement(audit)]),
      ]),
    notImportedPage: ({ scope, since, limit, offset }) =>
      database.all<NotImportedRow>(notImportedPageStatement({ scope, since, limit, offset })),
    notImportedCount: async ({ scope, since }) => {
      const row = await database.first<{ count: number }>(notImportedCountStatement({ scope, since }));
      if (row === null) throw new Error('Not imported count returned no row');
      return row.count;
    },
  };
}
