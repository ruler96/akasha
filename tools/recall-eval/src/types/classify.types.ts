import type { z } from 'zod';
import type { FailureCause } from '../constants';
import type { scoreSchema } from '../classify';

export type Score = z.infer<typeof scoreSchema>;

export type ClassifiedQuestion = {
  id: string;
  category: string;
  score: number;
  cause: FailureCause;
  goldRank: number | null;
  opened: boolean;
  calls: number;
  searches: number;
  reads: number;
  queriesTried: number;
  queriesFullyInGoldText: number;
  wallSeconds: number;
  queries?: string[][];
};

export type ClassificationSummary = {
  failed: number;
  byCause: Record<string, number>;
  byCategory: Record<string, Record<string, number>>;
  meanCalls: number;
  meanWallSeconds: number;
};
