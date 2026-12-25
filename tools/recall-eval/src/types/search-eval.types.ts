import { type QuestionIndexCheck } from '../index-check';
import { type RankedQuestion } from '../metrics';

export type QuestionOutcome = { id: string; category: string; restricted: boolean; queries: number; goldRank: number | null; gold: number };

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

export type Entry = { outcome: QuestionOutcome; ranked: RankedQuestion };
