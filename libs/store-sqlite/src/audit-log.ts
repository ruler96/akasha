import { type AuditLog, type RecentRead } from '@akasha/core';
import { auditStatement, readAuditStatement, recentReadsStatement } from './audit-statements';
import type { SqlDatabase } from './sql-database-port';
import { sqlWriteOperation } from './unit-of-work';

export function sqlAuditLog({ database }: { database: SqlDatabase }): AuditLog {
  return {
    recordRead: ({ role, clientId, tool, count, at }) => database.run(readAuditStatement({ role, clientId, tool, count, at })),
    recentReads: ({ tool, since, limit }) => database.all<RecentRead>(recentReadsStatement({ tool, since, limit })),
    recordEntry: ({ entry }) => database.run(auditStatement(entry)),
    auditOperation: ({ entry }) => sqlWriteOperation({ statements: [auditStatement(entry)] }),
  };
}
