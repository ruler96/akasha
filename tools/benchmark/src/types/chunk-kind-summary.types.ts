import type { ChunkKind } from '@akasha/core';
import type { BaselineOutcome } from '../chunk-kind-metrics';
import type { ConfusionMatrix, InjectionAlarm, KindScore } from './chunk-kind-metrics.types';

export type ChunkKindCorpusRow = { id: string; sourceId: string; windowIndex: number; text: string; kind: ChunkKind };

export type ChunkPrediction = { id: string; kind: ChunkKind | null; costUsd: number; latencyMs: number; failureReason: string | null };

export type SampleStageSummary = { sources: number; skippedByJudge: number; lostByJudge: number; skippedByKey: number; lostByKey: number };

export type ChunkKindSummary = {
  chunkCount: number;
  failureCount: number;
  accuracy: number;
  kindScores: KindScore[];
  confusion: ConfusionMatrix;
  totalCostUsd: number;
  costPerChunkUsd: number;
  latencyMedianMs: number;
  latencyP90Ms: number;
  baselineCounts: Record<BaselineOutcome, number>;
  injection: InjectionAlarm;
  sampleStage: SampleStageSummary;
};
