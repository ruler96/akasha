import type { BenchmarkRow } from './model-benchmark.types';

type VerifierItem = { id: string; answers: Record<string, unknown>; invalid: boolean };

export type VerifierRun = { row: BenchmarkRow; items: VerifierItem[] };
