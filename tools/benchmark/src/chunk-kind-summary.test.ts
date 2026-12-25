import { describe, expect, it } from 'vitest';
import { ChunkKind } from '@akasha/core';
import { chunkKindSummaryOf, judgeAgreementOf } from './chunk-kind-summary';
import type { ChunkKindCorpusRow, ChunkPrediction } from './types/chunk-kind-summary.types';

const SAMPLE_CHUNK_COUNT = 5;

function sourceRowsOf({ sourceId, kinds }: { sourceId: string; kinds: ChunkKind[] }): ChunkKindCorpusRow[] {
  return kinds.map((kind, windowIndex) => ({ id: `${sourceId}:${windowIndex}`, sourceId, windowIndex, text: `${kind} text`, kind }));
}

function predictionOf({ id, kind }: { id: string; kind: ChunkKind | null }): ChunkPrediction {
  return { id, kind, costUsd: 0.001, latencyMs: 100, failureReason: kind === null ? 'malformed' : null };
}

describe('chunk kind summary', () => {
  it('reports accuracy, cost and the sample stage loss', () => {
    const rows = [
      ...sourceRowsOf({
        sourceId: 'a',
        kinds: [ChunkKind.Code, ChunkKind.PersonalNote, ChunkKind.Code, ChunkKind.Code, ChunkKind.Code],
      }),
    ];
    const predictions = [
      predictionOf({ id: 'a:0', kind: ChunkKind.Code }),
      predictionOf({ id: 'a:1', kind: ChunkKind.PersonalNote }),
      predictionOf({ id: 'a:2', kind: ChunkKind.Code }),
      predictionOf({ id: 'a:3', kind: ChunkKind.Code }),
      predictionOf({ id: 'a:4', kind: ChunkKind.Code }),
    ];
    const summary = chunkKindSummaryOf({ corpus: rows, predictions });
    expect(summary.accuracy).toBe(1);
    expect(summary.confusion[ChunkKind.Code][ChunkKind.Code]).toBe(4);
    expect(summary.totalCostUsd).toBeCloseTo(0.005);
    expect(summary.sampleStage).toEqual({ sources: 1, skippedByJudge: 1, lostByJudge: 1, skippedByKey: 1, lostByKey: 1 });
  });

  it('counts a failed judgment as unjudged, which the policy never ignores', () => {
    const rows = sourceRowsOf({
      sourceId: 'b',
      kinds: [ChunkKind.Template, ChunkKind.Template, ChunkKind.Template, ChunkKind.Template, ChunkKind.Template],
    });
    const predictions = [
      predictionOf({ id: 'b:0', kind: null }),
      predictionOf({ id: 'b:1', kind: ChunkKind.Template }),
      predictionOf({ id: 'b:2', kind: ChunkKind.Template }),
      predictionOf({ id: 'b:3', kind: ChunkKind.Template }),
      predictionOf({ id: 'b:4', kind: ChunkKind.Template }),
    ];
    const summary = chunkKindSummaryOf({ corpus: rows, predictions });
    expect(summary.failureCount).toBe(1);
    expect(summary.sampleStage.skippedByJudge).toBe(0);
  });

  it('keeps the chunk count and the sample size', () => {
    const rows = sourceRowsOf({
      sourceId: 'c',
      kinds: [ChunkKind.Legal, ChunkKind.Legal, ChunkKind.Legal, ChunkKind.Legal, ChunkKind.Legal],
    });
    const predictions = rows.map((row) => predictionOf({ id: row.id, kind: ChunkKind.Legal }));
    const summary = chunkKindSummaryOf({ corpus: rows, predictions });
    expect(summary.chunkCount).toBe(SAMPLE_CHUNK_COUNT);
    expect(summary.sampleStage.sources).toBe(1);
  });
});

describe('judgeAgreementOf', () => {
  it('compares only chunks where both the judge and the extractor produced a kind', () => {
    const judgePredictions = [
      predictionOf({ id: 'a', kind: ChunkKind.Code }),
      predictionOf({ id: 'b', kind: ChunkKind.Conversation }),
      predictionOf({ id: 'c', kind: null }),
    ];
    const extractorPredictions = [
      predictionOf({ id: 'a', kind: ChunkKind.Code }),
      predictionOf({ id: 'b', kind: ChunkKind.Legal }),
      predictionOf({ id: 'c', kind: ChunkKind.Legal }),
      predictionOf({ id: 'd', kind: null }),
    ];

    expect(judgeAgreementOf({ judgePredictions, extractorPredictions })).toEqual({ compared: 2, agreeing: 1 });
  });
});
