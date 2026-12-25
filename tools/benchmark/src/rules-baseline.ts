import type { Clock, GoldItem } from '@akasha/core';
import { BenchmarkStrategy, ZERO_COST_USD } from './constants';
import type { ClassificationResult } from './classification';
import { toInputItem } from './input';
import { round } from './round';
import { classifyByRules } from './rules';
import { scorePredictions, type ScoringSummary } from './scoring';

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

export function buildRulesBaselineReport({ golds, clock }: { golds: GoldItem[]; clock: Clock }): RulesBaselineReport {
  const startedAt = clock.now();
  const predictions = golds.map((gold) => classifyByRules({ item: toInputItem({ item: gold }) }));
  const totalDurationMs = clock.now() - startedAt;
  return {
    strategy: BenchmarkStrategy.Rules,
    model: null,
    items: golds.length,
    batchSize: null,
    calls: 0,
    totalDurationMs: round({ value: totalDurationMs }),
    averageDurationPerItemMs: round({ value: totalDurationMs / golds.length }),
    averageDurationPerCallMs: null,
    tokenUsage: null,
    tokensPerItem: null,
    reportedListCostUsd: null,
    computedListCostUsd: ZERO_COST_USD,
    listCostPerThousandItemsUsd: ZERO_COST_USD,
    batchApiCostPerThousandItemsUsd: ZERO_COST_USD,
    outputFailures: [],
    rawOutputs: predictions.map((prediction) => ({ ids: [prediction.id], text: null })),
    metrics: scorePredictions({ golds, predictionsById: new Map(predictions.map((prediction) => [prediction.id, prediction])) }),
    predictions,
  };
}
