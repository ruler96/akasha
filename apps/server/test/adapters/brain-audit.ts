import type { SqlDatabase, SqlParameter } from '@akasha/store-sqlite';
import type { AuditAction, AuditEntry, BrainAuditPort, ReadAuditEntry } from '../brain-audit-port';

export function sqlBrainAuditOf({ database }: { database: SqlDatabase }): BrainAuditPort {
  async function total({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<number> {
    const [row] = await database.all<{ total: number }>({ sql, params });
    if (row === undefined) throw new Error('Count unavailable');
    return row.total;
  }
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
    auditCountOfAction: ({ action }) => total({ sql: 'SELECT COUNT(*) AS total FROM audit WHERE action = ?', params: [action] }),
    auditOfAction: ({ action }) =>
      database.all<AuditAction>({ sql: 'SELECT actor, action, detail FROM audit WHERE action = ?', params: [action] }),
    auditDetailsOfTarget: ({ targetId }) =>
      database.all<{ detail: string }>({ sql: 'SELECT detail FROM audit WHERE target_id = ? ORDER BY id', params: [targetId] }),
    backdateAuditOfAction: async ({ action, happenedAt }) => {
      await database.run({ sql: 'UPDATE audit SET happened_at = ? WHERE action = ?', params: [happenedAt, action] });
    },
  };
}
