import type { SqlDatabase } from '@akasha/store-sqlite';
import type { MediaJobInspectionPort } from '../media-job-inspection-port';

export function sqlMediaJobInspectionOf({ database }: { database: SqlDatabase }): MediaJobInspectionPort {
  return {
    jobStatus: async ({ sourceId }) => {
      const row = await database.first<{ status: string }>({
        sql: 'SELECT status FROM media_jobs WHERE source_id = ?',
        params: [sourceId],
      });
      return row === null ? null : row.status;
    },
  };
}
