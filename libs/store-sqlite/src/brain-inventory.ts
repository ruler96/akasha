import type { SqlDatabase } from './sql-database-port';
import { BRAIN_INVENTORY_COUNT_MISSING_MESSAGE, type BrainInventory } from '@akasha/core';

export function sqlBrainInventory({ database }: { database: SqlDatabase }): BrainInventory {
  return {
    sourceCount: async () => {
      const row = await database.first<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM sources', params: [] });
      if (row === null) throw new Error(BRAIN_INVENTORY_COUNT_MISSING_MESSAGE);
      return row.count;
    },
    mediaSha256s: async () => {
      const rows = await database.all<{ sha256: string }>({ sql: 'SELECT sha256 FROM media', params: [] });
      return rows.map((row) => row.sha256);
    },
  };
}
