import type { BenchmarkModel } from '../constants';

export type BenchmarkArguments = { runs: number; capUsd: number; only: BenchmarkModel[] | undefined };
