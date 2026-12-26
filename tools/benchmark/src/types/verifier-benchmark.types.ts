import type { BenchmarkRow } from './model-benchmark.types';

type VerifierItem = { id: string; answers: Record<string, unknown>; invalid: boolean };
export type VerifierRun = { row: BenchmarkRow; items: VerifierItem[] };

import type { ClassificationResult } from './classification.types';

export type ExecutedItem = {
  id: string;
  prediction: ClassificationResult | null;
  answers: Record<string, unknown>;
  durationMs: number;
  costUsd: number;
};
