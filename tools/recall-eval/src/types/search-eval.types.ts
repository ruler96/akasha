import type { Metrics, RankedQuestion } from './metrics.types';
import type { RestrictionGroup } from '../constants';
import type { QuestionIndexCheck } from './index-check.types';

type QuestionOutcome = { id: string; category: string; restricted: boolean; queries: number; goldRank: number | null; gold: number };
export type StrategyReport = {
  name: string;
  applicable: number;
  overall: Metrics;
  byCategory: Record<string, Metrics>;
  byRestriction: Record<RestrictionGroup, Metrics>;
  questions: QuestionOutcome[];
};
export type IndexReport = {
  questions: number;
  terms: number;
  termSourcePairs: number;
  inTextMatched: number;
  inTextMissed: number;
  inTextCapped: number;
  absentFromText: number;
  absentMatched: number;
  absentInflected: number;
  questionsWithMissedTerms: number;
  perQuestion: QuestionIndexCheck[];
};
export type EvalReport = {
  evaluated: number;
  withoutGold: number;
  strategies: StrategyReport[];
  index: IndexReport;
};

export type Entry = { outcome: QuestionOutcome; ranked: RankedQuestion };
