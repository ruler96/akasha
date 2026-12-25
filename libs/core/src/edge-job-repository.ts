import type { EdgeJobState } from './edge-job';
import type { ChunkJudgmentIdentity, EdgeRejection } from './edge-extractor-port';
import type { WriteOperation } from './unit-of-work';

export type DueEdgeJob = { id: number; sourceId: string; contentSha256: string; promptVersion: string; model: string; attempts: number };

export type LeasedEdgeJob = DueEdgeJob & { leaseId: string; leasedAt: string };

export type FinishEdgeJob = {
  id: number;
  state: EdgeJobState;
  attempts: number;
  lastError: string | null;
  costUsd: number;
  at: string;
};

export type EdgeJobKey = { sourceId: string; contentSha256: string };

export type UngroundedClientJob = EdgeJobKey & { id: number };

export type EdgeJobCount = { state: EdgeJobState; count: number };

export type EdgeJobFailure = { sourceId: string; lastError: string };

export type NewEdgeJob = { sourceId: string; contentSha256: string; promptVersion: string; model: string; at: string };

export type EdgeJobRepository = {
  enqueueAll: ({ jobs }: { jobs: NewEdgeJob[] }) => Promise<void>;
  enqueueOperation: (job: NewEdgeJob) => WriteOperation;
  deleteForSourceOperation: ({ sourceId }: { sourceId: string }) => WriteOperation;
  queuedKeys: ({ model }: { model: string }) => Promise<EdgeJobKey[]>;
  rerunCandidates: ({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }) => Promise<EdgeJobKey[]>;
  failedCandidates: ({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }) => Promise<EdgeJobKey[]>;
  requeueFailedJobOperation: (job: NewEdgeJob) => WriteOperation;
  resetStaleRunning: ({ staleBefore, at }: { staleBefore: string; at: string }) => Promise<void>;
  requeueJudgedSkipped: ({ at }: { at: string }) => Promise<void>;
  requeueFailed: ({ at, skippedReasonPrefix }: { at: string; skippedReasonPrefix: string }) => Promise<void>;
  countRequeueableFailed: ({ skippedReasonPrefix }: { skippedReasonPrefix: string }) => Promise<number>;
  dueJobs: ({ limit }: { limit: number }) => Promise<DueEdgeJob[]>;
  leaseDue: ({ limit, leaseId, at }: { limit: number; leaseId: string; at: string }) => Promise<LeasedEdgeJob[]>;
  leasedJob: ({ id }: { id: number }) => Promise<LeasedEdgeJob | null>;
  releaseLease: ({ id, at }: { id: number; at: string }) => Promise<void>;
  claim: ({ id, at, promptVersion, model }: { id: number; at: string; promptVersion: string; model: string }) => Promise<void>;
  defer: ({
    id,
    attempts,
    lastError,
    costUsd,
    at,
  }: {
    id: number;
    attempts: number;
    lastError: string;
    costUsd: number;
    at: string;
  }) => Promise<void>;
  rejectionOperation: ({ edgeJobId, rejection }: { edgeJobId: number; rejection: EdgeRejection }) => WriteOperation;
  rejectionCountsByReason: () => Promise<EdgeRejection[]>;
  finish: ({
    id,
    state,
    attempts,
    lastError,
    costUsd,
    at,
  }: {
    id: number;
    state: EdgeJobState;
    attempts: number;
    lastError: string | null;
    costUsd: number;
    at: string;
  }) => Promise<void>;
  finishOperation: (job: FinishEdgeJob) => WriteOperation;
  ungroundedClientCandidates: ({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }) => Promise<UngroundedClientJob[]>;
  deleteJobOperation: ({ id }: { id: number }) => WriteOperation;
  countByState: () => Promise<EdgeJobCount[]>;
  failures: ({ limit }: { limit: number }) => Promise<EdgeJobFailure[]>;
};
