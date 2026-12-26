import type { Domain, Sensitivity } from '@akasha/core';

type QueuedSourceSeed = {
  sourceId: string;
  contentHash: string;
  ingestedAt: string;
  boxSlug: string;
  domain: Domain;
  sensitivity: Sensitivity;
  injectionSuspected: boolean;
  text: string;
};

export type SourceInspectionPort = {
  sourceCount(): Promise<number>;
  sourceCountOfId({ sourceId }: { sourceId: string }): Promise<number>;
  memoryCounts(): Promise<Record<string, number>>;
  queueSource({ source }: { source: QueuedSourceSeed }): Promise<void>;
};
