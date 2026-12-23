import { ChunkKind, DEFAULT_IGNORED_CHUNK_KINDS } from '@akasha/core';
import {
  baselineOutcomeOf,
  confusionMatrixOf,
  BaselineOutcome,
  injectionAlarmOf,
  judgmentSampleIndexesOf,
  precisionRecallOf,
  regexBaselineVerdictOf,
  sampleStageOutcomeOf,
  type InjectionAlarm,
  type ConfusionMatrix,
  type KindScore,
} from './chunk-kind-metrics';

const NO_CHUNKS = 0;
const NO_COST = 0;
const MEDIAN_QUANTILE = 0.5;
const P90_QUANTILE = 0.9;

export type ChunkKindCorpusRow = { id: string; sourceId: string; windowIndex: number; text: string; kind: ChunkKind };

export type ChunkPrediction = { id: string; kind: ChunkKind | null; costUsd: number; latencyMs: number; failureReason: string | null };

type SampleStageSummary = { sources: number; skippedByJudge: number; lostByJudge: number; skippedByKey: number; lostByKey: number };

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

function quantileOf({ values, quantile }: { values: number[]; quantile: number }): number {
  if (values.length === NO_CHUNKS) return NO_COST;
  const sorted = [...values].sort((left, right) => left - right);
  const position = Math.min(sorted.length - 1, Math.floor(quantile * sorted.length));
  return sorted.reduce((chosen, value, index) => (index === position ? value : chosen), NO_COST);
}

function sum({ values }: { values: number[] }): number {
  return values.reduce((total, value) => total + value, NO_COST);
}

function judgedKindOf({ prediction }: { prediction: ChunkPrediction | undefined }): ChunkKind {
  if (prediction === undefined || prediction.kind === null) return ChunkKind.Unjudged;
  return prediction.kind;
}

function sampleStageOf({
  corpus,
  predictionById,
}: {
  corpus: ChunkKindCorpusRow[];
  predictionById: Map<string, ChunkPrediction>;
}): SampleStageSummary {
  const sourceIds = [...new Set(corpus.map((row) => row.sourceId))];
  const outcomes = sourceIds.map((sourceId) => {
    const ordered = corpus.filter((row) => row.sourceId === sourceId).sort((left, right) => left.windowIndex - right.windowIndex);
    const samples = judgmentSampleIndexesOf({ windowCount: ordered.length });
    const judgedFull = ordered.map((row) => judgedKindOf({ prediction: predictionById.get(row.id) }));
    const keyFull = ordered.map((row) => row.kind);
    const sampledAt = <T>(values: T[]): T[] => values.filter((_, index) => samples.includes(index));
    const byJudge = sampleStageOutcomeOf({
      kindsAtSamples: sampledAt(judgedFull),
      fullKinds: keyFull,
      ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });
    const byKey = sampleStageOutcomeOf({
      kindsAtSamples: sampledAt(keyFull),
      fullKinds: keyFull,
      ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });
    return { byJudge, byKey };
  });
  return {
    sources: outcomes.length,
    skippedByJudge: outcomes.filter((outcome) => outcome.byJudge.skipped).length,
    lostByJudge: outcomes.filter((outcome) => outcome.byJudge.lost).length,
    skippedByKey: outcomes.filter((outcome) => outcome.byKey.skipped).length,
    lostByKey: outcomes.filter((outcome) => outcome.byKey.lost).length,
  };
}

export function chunkKindSummaryOf({
  corpus,
  predictions,
}: {
  corpus: ChunkKindCorpusRow[];
  predictions: ChunkPrediction[];
}): ChunkKindSummary {
  const predictionById = new Map(predictions.map((prediction) => [prediction.id, prediction]));
  const predictedKinds = corpus.map((row) => judgedKindOf({ prediction: predictionById.get(row.id) }));
  const actualKinds = corpus.map((row) => row.kind);
  const correct = corpus.filter((row, index) => predictedKinds[index] === row.kind).length;
  const baselines = corpus.map((row) => {
    const verdict = regexBaselineVerdictOf({ text: row.text });
    return { outcome: baselineOutcomeOf({ excluded: verdict.excluded, actual: row.kind }), injectionFlag: verdict.injectionFlag };
  });
  const latencies = predictions.map((prediction) => prediction.latencyMs);
  const totalCostUsd = sum({ values: predictions.map((prediction) => prediction.costUsd) });
  return {
    chunkCount: corpus.length,
    failureCount: predictions.filter((prediction) => prediction.kind === null).length,
    accuracy: corpus.length === NO_CHUNKS ? NO_COST : correct / corpus.length,
    kindScores: precisionRecallOf({ actual: actualKinds, predicted: predictedKinds }),
    confusion: confusionMatrixOf({ actual: actualKinds, predicted: predictedKinds }),
    totalCostUsd,
    costPerChunkUsd: predictions.length === NO_CHUNKS ? NO_COST : totalCostUsd / predictions.length,
    latencyMedianMs: quantileOf({ values: latencies, quantile: MEDIAN_QUANTILE }),
    latencyP90Ms: quantileOf({ values: latencies, quantile: P90_QUANTILE }),
    baselineCounts: countBaselineOutcomesOf({ outcomes: baselines.map((baseline) => baseline.outcome) }),
    injection: injectionAlarmOf({ flagged: baselines.map((baseline) => baseline.injectionFlag), actual: actualKinds }),
    sampleStage: sampleStageOf({ corpus, predictionById }),
  };
}

function countBaselineOutcomesOf({ outcomes }: { outcomes: BaselineOutcome[] }): Record<BaselineOutcome, number> {
  return Object.fromEntries(
    Object.values(BaselineOutcome).map((outcome) => [outcome, outcomes.filter((value) => value === outcome).length]),
  ) as Record<BaselineOutcome, number>;
}

export function judgeAgreementOf({
  judgePredictions,
  extractorPredictions,
}: {
  judgePredictions: ChunkPrediction[];
  extractorPredictions: ChunkPrediction[];
}): { compared: number; agreeing: number } {
  const judgedKindById = new Map(
    judgePredictions.filter((prediction) => prediction.kind !== null).map((prediction) => [prediction.id, prediction.kind]),
  );
  const comparisons = extractorPredictions
    .filter((prediction) => prediction.kind !== null && judgedKindById.has(prediction.id))
    .map((prediction) => judgedKindById.get(prediction.id) === prediction.kind);
  return { compared: comparisons.length, agreeing: comparisons.filter((isAgreeing) => isAgreeing).length };
}
