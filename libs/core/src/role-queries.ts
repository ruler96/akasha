import type { MediaType } from './contract';

export type ReadableSourceRow = {
  sourceId: string;
  title: string;
  box: string;
  mediaType: MediaType;
  originalDate: string | null;
  occurredAt: string | null;
  ingestedAt: string;
  url: string | null;
  supersededBy: string | null;
  partOfSourceId: string | null;
  partIndex: number | null;
  injectionSuspected: number;
  text: string | null;
};

export type SourceMediaRow = { sha256: string; mime: string; size: number };

export function searchRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Search rate limit reached; try again in ${retryAfterSeconds} seconds`;
}
