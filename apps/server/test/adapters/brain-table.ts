import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BrainTablePort } from '../brain-table-port';

export function sqlBrainTableOf({ database }: { database: SqlDatabase }): BrainTablePort {
  return {
    countRows: async ({ table }) => {
      const row = await database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] });
      if (row === null) throw new Error(`Count unavailable for ${table}`);
      return row.total;
    },
  };
}
