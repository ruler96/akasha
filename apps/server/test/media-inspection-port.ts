import type { EdgeJobState, MediaJobStatus } from '@akasha/core';

export type StoredMediaJob = {
  status: MediaJobStatus;
  attempts: number;
  lastError: string | null;
  extractedCharacters: number | null;
  nextAttemptAt: string;
};

export type MediaJobSummary = {
  sourceId: string;
  sha256: string;
  status: MediaJobStatus;
  attempts: number;
  extractedCharacters: number | null;
};

export type MediaJobOfMedia = { status: MediaJobStatus; lastError: string | null };

export type StoredEdgeJob = { state: EdgeJobState; contentSha256: string };

export type MediaInspectionPort = {
  boxIdOfSlug({ slug }: { slug: string }): Promise<number>;
  mediaJobsOfSource({ sourceId }: { sourceId: string }): Promise<StoredMediaJob[]>;
  mediaJobsOfMedia({ sourceId, sha256 }: { sourceId: string; sha256: string }): Promise<MediaJobOfMedia[]>;
  mediaJobSummaries(): Promise<MediaJobSummary[]>;
  mediaJobCountOfSource({ sourceId }: { sourceId: string }): Promise<number>;
  mediaJobCountOfMedia({ sha256 }: { sha256: string }): Promise<number>;
  heldTextOfSource({ sourceId }: { sourceId: string }): Promise<{ heldText: string | null }[]>;
  mediaMimes({ sha256 }: { sha256: string }): Promise<{ mime: string }[]>;
  chunkVectors({ sourceId }: { sourceId: string }): Promise<{ vector: string }[]>;
  edgeJobsOfSource({ sourceId }: { sourceId: string }): Promise<StoredEdgeJob[]>;
  edgeJobCountOfSource({ sourceId }: { sourceId: string }): Promise<number>;
  setMediaMime({ sha256, mime }: { sha256: string; mime: string }): Promise<void>;
  setMediaSize({ sha256, size }: { sha256: string; size: number }): Promise<void>;
  setJobStatus({ sourceId, status }: { sourceId: string; status: MediaJobStatus }): Promise<void>;
  setJobStatusWithError({ sourceId, status, lastError }: { sourceId: string; status: MediaJobStatus; lastError: string }): Promise<void>;
  setJobAttempts({ sourceId, attempts, lastError }: { sourceId: string; attempts: number; lastError: string }): Promise<void>;
  setJobErrorOfMedia({ sha256, lastError }: { sha256: string; lastError: string }): Promise<void>;
  setJobNextAttempt({ sourceId, nextAttemptAt }: { sourceId: string; nextAttemptAt: string }): Promise<void>;
  setJobUpdatedAt({ sourceId, updatedAt }: { sourceId: string; updatedAt: string }): Promise<void>;
  setEdgeJobState({ sourceId, state }: { sourceId: string; state: EdgeJobState }): Promise<void>;
};
