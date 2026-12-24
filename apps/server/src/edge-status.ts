import {
  EDGE_SPEND_PROVIDER,
  EDGE_STATUS_FAILURE_LIMIT,
  EdgeJobState,
  localDayOf,
  type Clock,
  type EdgeJobFailure,
  type EdgeJobRepository,
  type OwnerEdgeCeiling,
  type OwnerTimeZone,
  type Sensitivity,
  type SpendLedger,
} from '@akasha/core';
import { EdgeExtractorState, EdgeSpendLimit } from './enums';

export type EdgeExtractionStatus = {
  edgeExtractor: EdgeExtractorState;
  countByState: Record<EdgeJobState, number>;
  spendTodayUsd: number;
  spendTotalUsd: number;
  spendLimit: EdgeSpendLimit;
  failures: EdgeJobFailure[];
  ceiling: Sensitivity;
};

export async function edgeExtractionStatusOf({
  edgeJobs,
  isConfigured,
  clock,
  spendLedger,
  ownerTimeZone,
  ownerEdgeCeiling,
  totalSpendLimitUsd,
}: {
  edgeJobs: EdgeJobRepository;
  isConfigured: boolean;
  clock: Clock;
  spendLedger: SpendLedger;
  ownerTimeZone: OwnerTimeZone;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  totalSpendLimitUsd: number;
}): Promise<EdgeExtractionStatus> {
  const counts = await edgeJobs.countByState();
  const failures = await edgeJobs.failures({ limit: EDGE_STATUS_FAILURE_LIMIT });
  const spendTodayUsd = await spendLedger.spentOn({
    provider: EDGE_SPEND_PROVIDER,
    day: localDayOf({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() }),
  });
  const spendTotalUsd = await spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER });
  const countOf = (state: EdgeJobState): number => counts.filter((row) => row.state === state).reduce((total, row) => total + row.count, 0);
  return {
    edgeExtractor: isConfigured ? EdgeExtractorState.Configured : EdgeExtractorState.NotConfigured,
    countByState: {
      [EdgeJobState.Pending]: countOf(EdgeJobState.Pending),
      [EdgeJobState.Running]: countOf(EdgeJobState.Running),
      [EdgeJobState.Done]: countOf(EdgeJobState.Done),
      [EdgeJobState.JudgedSkipped]: countOf(EdgeJobState.JudgedSkipped),
      [EdgeJobState.Failed]: countOf(EdgeJobState.Failed),
    },
    spendTodayUsd,
    spendTotalUsd,
    spendLimit: spendTotalUsd >= totalSpendLimitUsd ? EdgeSpendLimit.TotalLimitReached : EdgeSpendLimit.Open,
    failures,
    ceiling: await ownerEdgeCeiling.current(),
  };
}
