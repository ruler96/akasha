import { ChunkKind, EdgeRejectionReason, type KindVisibilityCounts, type EdgeBacklogSource, type EdgeIneligibility } from '@akasha/core';

export type EdgeBacklog = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  rejectedByReason: Record<EdgeRejectionReason, number>;
  remaining: number;
  byJudgedKind: Record<ChunkKind, KindVisibilityCounts>;
};

type PendingBacklogSource = { sourceId: string; contentSha256: string };

export type BacklogTally = {
  ineligibleByReason: Record<EdgeIneligibility, number>;
  alreadyQueued: number;
  pendingCount: number;
  pending: PendingBacklogSource[];
};

export type HashedBacklogSource = { source: EdgeBacklogSource; text: string; contentSha256: string };
