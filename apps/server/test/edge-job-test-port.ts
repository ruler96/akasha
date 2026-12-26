import type { EdgeJobState, EdgeRejectionReason } from '@akasha/core';

export type EdgeJobRow = { state: string; leaseId: string | null; costUsd: number };

export type EdgeJobSummary = { sourceId: string; state: string; contentSha256: string; promptVersion: string; model: string };

type EdgeJobSeed = { sourceId: string; promptVersion: string; model: string; at: string };

type EdgeJudgmentSeed = {
  sourceId: string;
  windowIndex: number;
  windowSha256: string;
  kind: string;
  promptVersion: string;
  judgedAt: string;
};

export type EdgeJobTestPort = {
  jobRows({ jobId }: { jobId: number }): Promise<EdgeJobRow[]>;
  jobStates(): Promise<{ state: EdgeJobState }[]>;
  jobProgress(): Promise<{ state: string; attempts: number; lastError: string | null }[]>;
  jobCosts(): Promise<{ costUsd: number; attempts: number }[]>;
  jobCountByPromptVersion({ promptVersion }: { promptVersion: string }): Promise<number>;
  expireLease({ jobId, updatedAt }: { jobId: number; updatedAt: string }): Promise<void>;
  insertDoneJob({ job, contentSha256 }: { job: EdgeJobSeed; contentSha256: string }): Promise<void>;
  insertFailedJob({ job, contentSha256 }: { job: EdgeJobSeed; contentSha256: string }): Promise<void>;
  rejectionTotal(): Promise<number>;
  rejectionCount({ jobId, reason }: { jobId: number; reason: EdgeRejectionReason }): Promise<number>;
  judgmentTotal(): Promise<number>;
  judgmentTotalByPromptVersion({ promptVersion }: { promptVersion: string }): Promise<number>;
  judgmentStages(): Promise<{ windowIndex: number; stage: string }[]>;
  insertJudgment({ judgment }: { judgment: EdgeJudgmentSeed }): Promise<void>;
  originKinds(): Promise<{ kind: string }[]>;
  edgeJobRows(): Promise<EdgeJobSummary[]>;
  clearEdgeJobs(): Promise<void>;
  insertEdgeJobOfFirstSource({
    contentSha256,
    promptVersion,
    state,
    updatedAt,
  }: {
    contentSha256: string;
    promptVersion: string;
    state: string;
    updatedAt: string;
  }): Promise<void>;
};
