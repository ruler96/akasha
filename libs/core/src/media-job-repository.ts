import type { MediaJobStatus } from './media-extraction';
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
} from './media-job-statements';

export type HeldMediaJob = { sourceId: string; sha256: string; attempts: number; heldText: string | null; heldDecision: string | null };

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
};
