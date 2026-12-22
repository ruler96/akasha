import {
  HARNESS_COUNT_MISSING_MESSAGE,
  type BoxCount,
  type HarnessReadModel,
  type ProposedCounts,
  type RecentFact,
  type SqlDatabase,
} from '@akasha/core';
import { firstRowOf } from './first-row';
import { boxCountsStatement, rolePendingCountStatement, roleProposedCountStatement, roleRecentFactsStatement } from './harness-statements';

export function sqlHarnessReadModel({ database }: { database: SqlDatabase }): HarnessReadModel {
  return {
    recentFacts: ({ scope, limit }) => database.all<RecentFact>(roleRecentFactsStatement({ scope, limit })),
    boxCounts: ({ scope }) => database.all<BoxCount>(boxCountsStatement({ scope })),
    pendingEnrichmentCount: async ({ scope }) => {
      const row = await firstRowOf<{ count: number }>({
        database,
        statement: rolePendingCountStatement({ scope }),
        message: HARNESS_COUNT_MISSING_MESSAGE,
      });
      return row.count;
    },
    proposedCounts: ({ scope }) =>
      firstRowOf<ProposedCounts>({ database, statement: roleProposedCountStatement({ scope }), message: HARNESS_COUNT_MISSING_MESSAGE }),
  };
}
