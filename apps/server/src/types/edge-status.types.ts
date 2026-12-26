import { EdgeJobState, type EdgeJobFailure, type Sensitivity } from '@akasha/core';
import { EdgeExtractorState, EdgeSpendLimit } from '../enums';

export type EdgeExtractionStatus = {
  edgeExtractor: EdgeExtractorState;
  countByState: Record<EdgeJobState, number>;
  spendTodayUsd: number;
  spendTotalUsd: number;
  spendLimit: EdgeSpendLimit;
  failures: EdgeJobFailure[];
  ceiling: Sensitivity;
};
