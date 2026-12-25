import type { EdgeIneligibility, EdgeRejectionReason, ChunkKind, KindVisibilityCounts } from '@akasha/core';

export type EdgeBacklog = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  rejectedByReason: Record<EdgeRejectionReason, number>;
  remaining: number;
  byJudgedKind: Record<ChunkKind, KindVisibilityCounts>;
};
