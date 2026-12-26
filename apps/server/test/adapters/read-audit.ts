import type { SqlDatabase } from '@akasha/core';
import type { ReadAuditEntry, ReadAuditPort } from '../read-audit-port';

export function sqlReadAuditOf({ database }: { database: SqlDatabase }): ReadAuditPort {
  return {
    latestEntries: ({ limit }) =>
      database.all<ReadAuditEntry>({ sql: 'SELECT tool, count FROM read_audit ORDER BY id DESC LIMIT ?', params: [limit] }),
    latestEntriesOfTool: ({ tool, limit }) =>
      database.all<ReadAuditEntry>({
        sql: 'SELECT tool, count FROM read_audit WHERE tool = ? ORDER BY id DESC LIMIT ?',
        params: [tool, limit],
      }),
    entriesOfTool: ({ tool }) => database.all<ReadAuditEntry>({ sql: 'SELECT tool, count FROM read_audit WHERE tool = ?', params: [tool] }),
    everyRow: () => database.all<Record<string, unknown>>({ sql: 'SELECT * FROM read_audit', params: [] }),
  };
}
