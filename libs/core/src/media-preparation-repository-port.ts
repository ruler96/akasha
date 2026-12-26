import type { LinkableMedia } from './types/media-job.types';
import type { MediaPreparationStatus } from './media-preparation';
import type { InProgressPreparation, MediaPreparationRow, PageBatchProgress } from './types/media-preparation-statements.types';
import type { WriteOperation } from './types/unit-of-work.types';
import type { MediaPreparationActivity } from './types/graph-state-rules.types';

export type MediaPreparationRepository = {
  preparationOf({ sha256 }: { sha256: string }): Promise<MediaPreparationRow | null>;
  activeCount({ rule }: { rule: MediaPreparationActivity }): Promise<number>;
  linkedMediaOfSource({ sourceId }: { sourceId: string }): Promise<string[]>;
  sourcesLinkingMedia({ sha256 }: { sha256: string }): Promise<string[]>;
  renditionsOf({ originalSha256 }: { originalSha256: string }): Promise<LinkableMedia[]>;
  inProgressPreparations(): Promise<InProgressPreparation[]>;
  queueOperation({ sha256, at }: { sha256: string; at: string }): WriteOperation;
  progressOperation({
    sha256,
    status,
    attempts,
    uploadedBytes,
    nextAttemptAt,
    reason,
    batch,
    at,
  }: {
    sha256: string;
    status: MediaPreparationStatus;
    attempts: number;
    uploadedBytes: number;
    nextAttemptAt: string;
    reason: string | null;
    batch: PageBatchProgress;
    at: string;
  }): WriteOperation;
  clientRenderedOperation({ sha256, at }: { sha256: string; at: string }): WriteOperation;
  doneOperation({ sha256, at }: { sha256: string; at: string }): WriteOperation;
  renditionOperation({ originalSha256, renditionSha256 }: { originalSha256: string; renditionSha256: string }): WriteOperation;
  retryFailedOperation({ at, resetAttempts }: { at: string; resetAttempts: number }): WriteOperation;
};
