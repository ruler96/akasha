import type { RehearsalMeasure } from './rehearsal-measure';

export type RehearsalRepository = {
  countOf({ measure }: { measure: RehearsalMeasure }): Promise<number>;
  windowedOriginsWithoutVersion(): Promise<number | null>;
  ownerIgnoredKindRows(): Promise<string[]>;
};
