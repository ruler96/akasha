import {
  EDGE_SPEND_PROVIDER,
  EDGE_STATUS_FAILURE_LIMIT,
  EdgeJobState,
  dayOf,
  sqlSpendLedger,
  type Clock,
  type SqlDatabase,
} from '@akasha/core';
import { edgeJobCountsStatement, failedEdgeJobsStatement } from './edge-job-statements';
import { EdgeExtractorState } from './enums';

type EdgeFailure = { sourceId: string; lastError: string };

export type EdgeExtractionStatus = {
  edgeExtractor: EdgeExtractorState;
  countByState: Record<EdgeJobState, number>;
  spendTodayUsd: number;
  failures: EdgeFailure[];
};

export async function edgeExtractionStatusOf({
  database,
  isConfigured,
  clock,
}: {
  database: SqlDatabase;
  isConfigured: boolean;
  clock: Clock;
}): Promise<EdgeExtractionStatus> {
  const counts = await database.all<{ state: EdgeJobState; count: number }>(edgeJobCountsStatement());
  const failures = await database.all<EdgeFailure>(failedEdgeJobsStatement({ limit: EDGE_STATUS_FAILURE_LIMIT }));
  const spendTodayUsd = await sqlSpendLedger({ database }).spentOn({
    provider: EDGE_SPEND_PROVIDER,
    day: dayOf({ milliseconds: clock.now() }),
  });
  return {
    edgeExtractor: isConfigured ? EdgeExtractorState.Configured : EdgeExtractorState.NotConfigured,
    countByState: Object.fromEntries(
      Object.values(EdgeJobState).map((state) => [
        state,
        counts.filter((row) => row.state === state).reduce((total, row) => total + row.count, 0),
      ]),
    ) as Record<EdgeJobState, number>,
    spendTodayUsd,
    failures,
  };
}
