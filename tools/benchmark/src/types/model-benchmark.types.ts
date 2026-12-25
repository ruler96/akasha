import type { ModelOrigin } from '../constants';
import type { ScoringSummary } from './scoring.types';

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
