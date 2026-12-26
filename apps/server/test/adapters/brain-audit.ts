import type { SqlDatabase } from '@akasha/store-sqlite';
import type { AuditEntry, BrainAuditPort, ReadAuditEntry } from '../brain-audit-port';

export function sqlBrainAuditOf({ database }: { database: SqlDatabase }): BrainAuditPort {
  return {
    lastReadAudit: () => database.first<ReadAuditEntry>({ sql: 'SELECT tool, count FROM read_audit ORDER BY id DESC LIMIT 1', params: [] }),
    latestReadAuditsOfTool: ({ tool, limit }) =>
      database.all<ReadAuditEntry>({
        sql: 'SELECT tool, count FROM read_audit WHERE tool = ? ORDER BY id DESC LIMIT ?',
        params: [tool, limit],
      }),
    readAuditsOfTool: ({ tool }) =>
      database.all<ReadAuditEntry>({ sql: 'SELECT tool, count FROM read_audit WHERE tool = ?', params: [tool] }),
    everyReadAudit: () => database.all<Record<string, unknown>>({ sql: 'SELECT * FROM read_audit', params: [] }),
    auditEntries: ({ action }) =>
      database.all<AuditEntry>({ sql: 'SELECT actor, detail FROM audit WHERE action = ? ORDER BY id', params: [action] }),
  };
}
