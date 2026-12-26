import type { BenchmarkStrategy } from '../constants';
import type { ScoringSummary } from './scoring.types';
import type { ClassificationResult } from './classification.types';

export type RulesBaselineReport = {
  strategy: BenchmarkStrategy;
  model: null;
  items: number;
  batchSize: null;
  calls: number;
  totalDurationMs: number;
  averageDurationPerItemMs: number;
  averageDurationPerCallMs: null;
  tokenUsage: null;
  tokensPerItem: null;
  reportedListCostUsd: null;
  computedListCostUsd: number;
  listCostPerThousandItemsUsd: number;
  batchApiCostPerThousandItemsUsd: number;
  outputFailures: never[];
  rawOutputs: { ids: string[]; text: null }[];
  metrics: ScoringSummary;
  predictions: ClassificationResult[];
};
