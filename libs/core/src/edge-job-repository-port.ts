import type {
  DueEdgeJob,
  LeasedEdgeJob,
  FinishEdgeJob,
  EdgeJobKey,
  UngroundedClientJob,
  EdgeJobCount,
  EdgeJobFailure,
  NewEdgeJob,
} from './types/edge-job-repository.types';
import type { EdgeJobState } from './edge-job';
import type { ChunkJudgmentIdentity, EdgeRejection } from './edge-extractor-port';
import type { UngroundedClientJobPolicy } from './types/graph-state-rules.types';
import type { WriteOperation } from './types/unit-of-work.types';

export type EdgeJobRepository = {
  enqueueAll: ({ jobs }: { jobs: NewEdgeJob[] }) => Promise<void>;
  enqueueOperation: (job: NewEdgeJob) => WriteOperation;
  deleteForSourceOperation: ({ sourceId }: { sourceId: string }) => WriteOperation;
  queuedKeys: ({ model }: { model: string }) => Promise<EdgeJobKey[]>;
  rerunCandidates: ({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }) => Promise<EdgeJobKey[]>;
  failedCandidates: ({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }) => Promise<EdgeJobKey[]>;
  requeueFailedJobOperation: (job: NewEdgeJob & { resetAttempts: number }) => WriteOperation;
  resetStaleRunning: ({ staleBefore, at }: { staleBefore: string; at: string }) => Promise<void>;
  requeueJudgedSkipped: ({ at }: { at: string }) => Promise<void>;
  requeueFailed: ({
    at,
    skippedReasonPrefix,
    resetAttempts,
  }: {
    at: string;
    skippedReasonPrefix: string;
    resetAttempts: number;
  }) => Promise<void>;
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
  ungroundedClientCandidates: ({
    identity,
    policy,
    limit,
  }: {
    identity: ChunkJudgmentIdentity;
    policy: UngroundedClientJobPolicy;
    limit: number;
  }) => Promise<UngroundedClientJob[]>;
  deleteJobOperation: ({ id }: { id: number }) => WriteOperation;
  countByState: () => Promise<EdgeJobCount[]>;
  failures: ({ limit }: { limit: number }) => Promise<EdgeJobFailure[]>;
};
