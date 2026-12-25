import type { EdgeExtractorState, EdgeSpendLimit } from '../enums';
import type { EdgeJobState, EdgeJobFailure, Sensitivity } from '@akasha/core';

export type EdgeExtractionStatus = {
  edgeExtractor: EdgeExtractorState;
  countByState: Record<EdgeJobState, number>;
  spendTodayUsd: number;
  spendTotalUsd: number;
  spendLimit: EdgeSpendLimit;
  failures: EdgeJobFailure[];
  ceiling: Sensitivity;
};
