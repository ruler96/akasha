import type { AuditLog, RecentRead, SqlDatabase } from '@akasha/core';
import { readAuditStatement, recentReadsStatement } from './audit-statements';

export function sqlAuditLog({ database }: { database: SqlDatabase }): AuditLog {
  return {
    recordRead: ({ role, clientId, tool, count, at }) => database.run(readAuditStatement({ role, clientId, tool, count, at })),
    recentReads: ({ tool, since, limit }) => database.all<RecentRead>(recentReadsStatement({ tool, since, limit })),
  };
}
