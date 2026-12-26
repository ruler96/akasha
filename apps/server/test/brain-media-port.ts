import type { MediaJobStatus } from '@akasha/core';

type MediaSeed = { sha256: string; mime: string; size: number; uploadedAt: string };

export type MediaRow = { sha256: string; mime: string; size: number };

export type SourceMediaRow = { sourceId: string; sha256: string };

export type MediaJobRow = { sha256: string; status: string; attempts: number; lastError: string | null };

export type MediaPreparationRow = {
  status: string;
  attempts: number;
  uploadedBytes: number;
  renderedBy: string | null;
  lastError: string | null;
};

export type BrainMediaPort = {
  insertMedia({ media }: { media: MediaSeed }): Promise<void>;
  mediaRows(): Promise<MediaRow[]>;
  sourceMediaRows(): Promise<SourceMediaRow[]>;
  mediaJobRows({ sourceId }: { sourceId: string }): Promise<MediaJobRow[]>;
  mediaJobNextAttempts({ sourceId }: { sourceId: string }): Promise<string[]>;
  makeMediaJobsDue({ status, nextAttemptAt }: { status: MediaJobStatus; nextAttemptAt: string }): Promise<void>;
  deleteMediaJobs({ sha256 }: { sha256: string }): Promise<void>;
  mediaPreparationOf({ sha256 }: { sha256: string }): Promise<MediaPreparationRow | null>;
  renditionHashesOf({ originalSha256 }: { originalSha256: string }): Promise<string[]>;
};
