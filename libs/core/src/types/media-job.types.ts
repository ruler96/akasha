import type { Domain, Sensitivity } from '../contract';
import type { MediaJobStatus } from '../media-extraction';

export type LinkableMedia = { sha256: string; mime: string; size: number };

export type DueMediaJob = LinkableMedia & { sourceId: string; attempts: number };

export type MediaJobCount = { status: MediaJobStatus; count: number };

export type LiveSourceReference = { sourceId: string; domain: Domain; sensitivity: Sensitivity; boxId: number };

export type AttentionMediaJob = {
  sourceId: string;
  sha256: string;
  mime: string;
  size: number;
  status: MediaJobStatus;
  reason: string | null;
};

export type PendingMediaJob = {
  sourceId: string;
  sha256: string;
  mime: string;
  size: number;
  reason: string | null;
  nextAttemptAt: string;
};

export type UnsupportedMediaJob = { sourceId: string; sha256: string; mime: string; size: number; lastError: string | null };

export type AwaitingAttachment = { sourceId: string; sha256: string };

export type MediaJobWithMedia = { sourceId: string; sha256: string; mime: string; size: number };
