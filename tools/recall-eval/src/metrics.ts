import { DEFAULT_LOCALE } from '@akasha/core';
import { FUSION_CONSTANT, RECALL_CUTOFFS } from './constants';
import type { CutoffRecall } from './types/metrics.types';

export type Metrics = { questions: number; recalls: CutoffRecall[]; meanReciprocalRank: number };

export function fuseRankings({ rankings }: { rankings: string[][] }): string[] {
  const scores = rankings.reduce((accumulated, ranking) => {
    ranking.forEach((sourceId, index) => {
      const current = accumulated.get(sourceId);
      const gain = 1 / (FUSION_CONSTANT + index + 1);
      accumulated.set(sourceId, current === undefined ? gain : current + gain);
    });
    return accumulated;
  }, new Map<string, number>());
  return [...scores.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], DEFAULT_LOCALE))
    .map(([sourceId]) => sourceId);
}

export function goldRankOf({ ranking, gold }: { ranking: string[]; gold: string[] }): number | null {
  const position = ranking.findIndex((sourceId) => gold.includes(sourceId));
  return position < 0 ? null : position + 1;
}

export type RankedQuestion = { ranking: string[]; gold: string[] };

export function recallAt({ ranking, gold, cutoff }: RankedQuestion & { cutoff: number }): number {
  return gold.filter((sourceId) => ranking.slice(0, cutoff).includes(sourceId)).length / gold.length;
}

export function reciprocalRankOf({ ranking, gold }: RankedQuestion): number {
  const rank = goldRankOf({ ranking, gold });
  return rank === null ? 0 : 1 / rank;
}

function mean({ values }: { values: number[] }): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function summarizeQuestions({ questions }: { questions: RankedQuestion[] }): Metrics {
  return {
    questions: questions.length,
    recalls: RECALL_CUTOFFS.map((cutoff) => ({
      cutoff,
      recall: mean({ values: questions.map((question) => recallAt({ ...question, cutoff })) }),
    })),
    meanReciprocalRank: mean({ values: questions.map((question) => reciprocalRankOf(question)) }),
  };
}
