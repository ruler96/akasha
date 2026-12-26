import { HARNESS_COUNT_MISSING_MESSAGE, type BoxCount, type HarnessReadModel, type ProposedCounts, type RecentFact } from '@akasha/core';
import { firstRowOf } from './first-row';
import type { SqlDatabase } from './sql-database-port';
import { boxCountsStatement, rolePendingCountStatement, roleProposedCountStatement, roleRecentFactsStatement } from './harness-statements';

export function sqlHarnessReadModel({ database }: { database: SqlDatabase }): HarnessReadModel {
  return {
    recentFacts: ({ boxScope, limit }) => database.all<RecentFact>(roleRecentFactsStatement({ boxScope, limit })),
    boxCounts: ({ boxScope }) => database.all<BoxCount>(boxCountsStatement({ boxScope })),
    pendingEnrichmentCount: async ({ boxScope }) => {
      const row = await firstRowOf<{ count: number }>({
        database,
        statement: rolePendingCountStatement({ boxScope }),
        message: HARNESS_COUNT_MISSING_MESSAGE,
      });
      return row.count;
    },
    proposedCounts: ({ boxScope, ignoredChunkKinds }) =>
      firstRowOf<ProposedCounts>({
        database,
        statement: roleProposedCountStatement({ boxScope, ignoredChunkKinds }),
        message: HARNESS_COUNT_MISSING_MESSAGE,
      }),
  };
}
