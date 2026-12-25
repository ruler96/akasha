import type { BatchResult } from '../classification';
import { type MicroMetrics, type ScoringSummary } from '../scoring';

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
