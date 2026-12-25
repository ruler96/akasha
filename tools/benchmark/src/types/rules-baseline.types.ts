import type { BenchmarkStrategy } from '../constants';
import type { ClassificationResult } from './classification.types';
import type { ScoringSummary } from './scoring.types';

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
