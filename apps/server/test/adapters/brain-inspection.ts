import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BrainInspectionPort, EnrichmentQueueRow, ReadAuditRow } from '../brain-inspection-port';

export function sqlBrainInspectionOf({ database }: { database: SqlDatabase }): BrainInspectionPort {
  return {
    readAuditRows: ({ tools, role }) =>
      database.all<ReadAuditRow>({
        sql: `SELECT tool, count FROM read_audit WHERE tool IN (${tools.map(() => '?').join(', ')}) AND role = ? ORDER BY id`,
        params: [...tools, role],
      }),
    enrichmentQueueRows: ({ title }) =>
      database.all<EnrichmentQueueRow>({
        sql: 'SELECT q.source_id AS itemId, q.status AS status FROM enrichment_queue q JOIN sources s ON s.id = q.source_id WHERE s.title = ?',
        params: [title],
      }),
    backdateHandoff: async ({ handoffId, createdAt }) => {
      await database.run({ sql: 'UPDATE handoffs SET created_at = ? WHERE id = ?', params: [createdAt, handoffId] });
    },
  };
}
