import type { SqlDatabase } from '@akasha/core';
import type { AuditEntry, BrainAuditPort, ReadAuditEntry } from '../brain-audit-port';

export function sqlBrainAuditOf({ database }: { database: SqlDatabase }): BrainAuditPort {
  return {
    lastReadAudit: () => database.first<ReadAuditEntry>({ sql: 'SELECT tool, count FROM read_audit ORDER BY id DESC LIMIT 1', params: [] }),
    auditEntries: ({ action }) =>
      database.all<AuditEntry>({ sql: 'SELECT actor, detail FROM audit WHERE action = ? ORDER BY id', params: [action] }),
  };
}
