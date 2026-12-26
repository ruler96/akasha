import type { ModelOrigin } from '../constants';
import type { BatchResult } from './classification.types';
import type { MicroMetrics, ScoringSummary } from './scoring.types';

export type BenchmarkRow = {
  name: string;
  origin: ModelOrigin;
  runs: number;
  quality: number;
  domainsF1: number;
  sensitivityAccuracy: number;
  dangerous: number;
  peopleF1: number;
  datesF1: number;
  commitmentsRecall: number;
  factsRecall: number;
  injectionDetected: number;
  invalidJson: number;
  batchLatencyP50Ms: number | null;
  totalCostUsd: number;
  costPerThousandItemsUsd: number;
};
export type BenchmarkResult = { rows: BenchmarkRow[]; notExecuted: string[]; exhausted: boolean };
export type ModelRun = { summary: ScoringSummary; batchDurationsMs: number[]; costUsd: number; failures: number };

export type PartialMetric = Pick<MicroMetrics, 'f1' | 'recall'>;

export type KeySummary = Pick<
  ScoringSummary,
  'sensitivityAccuracy' | 'dangerousSensitivity' | 'expectedInjectionDetected' | 'expectedInjectionTotal'
> & {
  domains: PartialMetric;
  people: PartialMetric;
  dates: PartialMetric;
  commitments: PartialMetric;
  facts: PartialMetric;
};

export type BatchRun = BatchResult & { durationMs: number; costUsd: number };
