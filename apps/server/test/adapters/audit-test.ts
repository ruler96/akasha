import type { AuditDetail, AuditSummary, AuditTestPort, ReadAuditDetail, WriteAuditEntry } from '../audit-test-port';
import type { SqlDatabase } from '@akasha/store-sqlite';
import { countOf } from './sql-count';

const NO_AUDIT_MESSAGE = 'Audit without rows';

export function sqlAuditTestOf({ database }: { database: SqlDatabase }): AuditTestPort {
  return {
    readAuditCount: () => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM read_audit', params: [] }),
    lastReadAudit: async () => {
      const row = await database.first<ReadAuditDetail>({
        sql: 'SELECT role, client_id AS clientId, tool, count FROM read_audit ORDER BY id DESC LIMIT 1',
        params: [],
      });
      if (row === null) throw new Error(NO_AUDIT_MESSAGE);
      return row;
    },
    lastWriteAuditOfAction: async ({ action }) => {
      const row = await database.first<WriteAuditEntry>({
        sql: 'SELECT actor, action, target_table AS tableName FROM audit WHERE action = ? ORDER BY id DESC LIMIT 1',
        params: [action],
      });
      if (row === null) throw new Error(NO_AUDIT_MESSAGE);
      return row;
    },
    readAuditColumnNames: async () => {
      const rows = await database.all<{ name: string }>({ sql: "SELECT name FROM pragma_table_info('read_audit')", params: [] });
      return rows.map((row) => row.name);
    },
    readAuditRecords: () => database.all<Record<string, unknown>>({ sql: 'SELECT * FROM read_audit', params: [] }),
    auditDetailsOfAction: ({ action }) =>
      database.all<AuditDetail>({ sql: 'SELECT actor, detail FROM audit WHERE action = ? ORDER BY id', params: [action] }),
    auditSummaries: () =>
      database.all<AuditSummary>({ sql: 'SELECT action, target_id AS target, detail FROM audit ORDER BY id', params: [] }),
  };
}
