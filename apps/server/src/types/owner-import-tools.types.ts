import { ImportOutcome, type RefusedMedia } from '@akasha/core';

export type ImportResult = {
  index: number;
  externalReference: string | null;
  outcome: ImportOutcome;
  sourceId: string | null;
  reason: string | null;
  suggestedBox: string | null;
  refusedMedia: RefusedMedia[];
};
