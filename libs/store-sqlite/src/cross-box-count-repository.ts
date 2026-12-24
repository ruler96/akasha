import type { CrossBoxCountRepository, CrossBoxCounts, SqlDatabase } from '@akasha/core';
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
