import {
  EDGE_SPEND_PROVIDER,
  EDGE_STATUS_FAILURE_LIMIT,
  EdgeJobState,
  dayOf,
  type Clock,
  type SpendLedger,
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
  spendLedger,
}: {
  database: SqlDatabase;
  isConfigured: boolean;
  clock: Clock;
  spendLedger: SpendLedger;
}): Promise<EdgeExtractionStatus> {
  const counts = await database.all<{ state: EdgeJobState; count: number }>(edgeJobCountsStatement());
  const failures = await database.all<EdgeFailure>(failedEdgeJobsStatement({ limit: EDGE_STATUS_FAILURE_LIMIT }));
  const spendTodayUsd = await spendLedger.spentOn({
    provider: EDGE_SPEND_PROVIDER,
    day: dayOf({ milliseconds: clock.now() }),
  });
  const countOf = (state: EdgeJobState): number =>
    counts.filter((row) => row.state === state).reduce((total, row) => total + row.count, 0);
  return {
    edgeExtractor: isConfigured ? EdgeExtractorState.Configured : EdgeExtractorState.NotConfigured,
    countByState: {
      [EdgeJobState.Pending]: countOf(EdgeJobState.Pending),
      [EdgeJobState.Running]: countOf(EdgeJobState.Running),
      [EdgeJobState.Done]: countOf(EdgeJobState.Done),
      [EdgeJobState.Failed]: countOf(EdgeJobState.Failed),
    },
    spendTodayUsd,
    failures,
  };
}
