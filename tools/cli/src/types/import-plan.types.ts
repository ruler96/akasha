import type { MediaFile } from './media-file.types';

export type PreparedItem = {
  item: Record<string, unknown>;
  externalReference: string;
  contentHash: string;
  verify: boolean;
  textLength: number;
  mediaFiles: MediaFile[];
};
export type Preparation = { items: PreparedItem[] };

export type PlanProblem = { lineNumber: number; reason: unknown };

export type NumberedLine = { content: string; number: number };

export type LineOutcome = { prepared: PreparedItem | null; problem: PlanProblem | null };
