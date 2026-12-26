import type { HeldMediaJob } from './types/media-job-repository.types';
import type { MediaJobStatus } from './media-extraction';
import type { WriteOperation } from './types/unit-of-work.types';
import type {
  AttentionMediaJob,
  AwaitingAttachment,
  DueMediaJob,
  LinkableMedia,
  LiveSourceReference,
  MediaJobCount,
  MediaJobWithMedia,
  PendingMediaJob,
  UnsupportedMediaJob,
} from './types/media-job.types';

export type MediaJobRepository = {
  registeredMedia({ sha256s }: { sha256s: string[] }): Promise<LinkableMedia[]>;
  linkedSha256s({ sourceId, sha256s }: { sourceId: string; sha256s: string[] }): Promise<string[]>;
  liveSourcesByReference({ externalReference }: { externalReference: string }): Promise<LiveSourceReference[]>;
  dueMediaJobs({ at, limit }: { at: string; limit: number }): Promise<DueMediaJob[]>;
  nextMediaJobAttemptAt(): Promise<string | null>;
  mediaJobCounts(): Promise<MediaJobCount[]>;
  attentionMediaJobs({ statuses, offset }: { statuses: MediaJobStatus[]; offset: number }): Promise<AttentionMediaJob[]>;
  attentionMediaJobCount({ statuses }: { statuses: MediaJobStatus[] }): Promise<number>;
  pendingMediaJobs({ offset }: { offset: number }): Promise<PendingMediaJob[]>;
  pendingMediaJobCount(): Promise<number>;
  unsupportedMediaJobs({ offset }: { offset: number }): Promise<UnsupportedMediaJob[]>;
  unsupportedMediaJobCount(): Promise<number>;
  awaitingAttachments({ pointerPrefix, offset }: { pointerPrefix: string; offset: number }): Promise<AwaitingAttachment[]>;
  awaitingAttachmentCount({ pointerPrefix }: { pointerPrefix: string }): Promise<number>;
  heldMediaJobs({ sourceIds }: { sourceIds: string[] }): Promise<HeldMediaJob[]>;
  mediaJobsWithStatus({ status }: { status: MediaJobStatus }): Promise<MediaJobWithMedia[]>;
  retryableFailedMediaJobCount({ limit }: { limit: number }): Promise<number>;
  linkOperation({
    sourceId,
    media,
    initialAttempts,
    at,
  }: {
    sourceId: string;
    media: LinkableMedia[];
    initialAttempts: number;
    at: string;
  }): WriteOperation;
  holdOperation({
    sourceId,
    sha256,
    attempts,
    reason,
    heldText,
    heldDecision,
    at,
  }: {
    sourceId: string;
    sha256: string;
    attempts: number;
    reason: string;
    heldText: string | null;
    heldDecision: string | null;
    at: string;
  }): WriteOperation;
  finishOperation({
    sourceId,
    sha256,
    status,
    attempts,
    reason,
    extractedCharacters,
    at,
  }: {
    sourceId: string;
    sha256: string;
    status: MediaJobStatus;
    attempts: number;
    reason: string | null;
    extractedCharacters: number | null;
    at: string;
  }): WriteOperation;
  rescheduleOperation({
    sourceId,
    sha256,
    nextAttemptAt,
    reason,
    at,
  }: {
    sourceId: string;
    sha256: string;
    nextAttemptAt: string;
    reason: string;
    at: string;
  }): WriteOperation;
  retryOperation({
    sourceId,
    sha256,
    attempts,
    nextAttemptAt,
    reason,
    at,
  }: {
    sourceId: string;
    sha256: string;
    attempts: number;
    nextAttemptAt: string;
    reason: string;
    at: string;
  }): WriteOperation;
  requeueOperation({
    sourceId,
    sha256,
    nextAttemptAt,
    resetAttempts,
    at,
  }: {
    sourceId: string;
    sha256: string;
    nextAttemptAt: string;
    resetAttempts: number;
    at: string;
  }): WriteOperation;
  progressOperation({
    sourceId,
    sha256,
    nextAttemptAt,
    resetAttempts,
    at,
  }: {
    sourceId: string;
    sha256: string;
    nextAttemptAt: string;
    resetAttempts: number;
    at: string;
  }): WriteOperation;
  retryFailedOperation({ at, limit, resetAttempts }: { at: string; limit: number; resetAttempts: number }): WriteOperation;
  failPendingOperation({ sha256, attempts, reason, at }: { sha256: string; attempts: number; reason: string; at: string }): WriteOperation;
  reschedulePendingOperation({
    sha256,
    nextAttemptAt,
    reason,
    at,
  }: {
    sha256: string;
    nextAttemptAt: string;
    reason: string | null;
    at: string;
  }): WriteOperation;
  renderedOperation({ sourceId, sha256, at, note }: { sourceId: string; sha256: string; at: string; note: string | null }): WriteOperation;
  mediaJobStatusOf({ sourceId, sha256 }: { sourceId: string; sha256: string }): Promise<MediaJobStatus | null>;
};
