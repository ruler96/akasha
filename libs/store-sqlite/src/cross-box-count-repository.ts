import type { CrossBoxCountRepository, CrossBoxCounts } from '@akasha/core';
import type { SqlDatabase } from './sql-database-port';
import { crossBoxCountsStatement } from './cross-box-count-statements';

export function sqlCrossBoxCountRepository({ database }: { database: SqlDatabase }): CrossBoxCountRepository {
  return {
    counts: async () => {
      const row = await database.first<CrossBoxCounts>(crossBoxCountsStatement());
      if (row === null) throw new Error('Cross-box count returned no row');
      return row;
    },
  };
}
