import { EdgeJobState } from './edge-job';
import { EdgeRejectionReason, mergeRejectionsOf, type EdgeRejection } from './edge-extractor-port';
import type { EdgeJobRepository } from './edge-job-repository-port';
import type {
  DueEdgeJob,
  EdgeJobCount,
  EdgeJobFailure,
  EdgeJobKey,
  FinishEdgeJob,
  LeasedEdgeJob,
  NewEdgeJob,
  UngroundedClientJob,
} from './types/edge-job-repository.types';
import { memoryWriteOperationOf } from './unit-of-work';
import type { WriteOperation } from './types/unit-of-work.types';

type StoredEdgeJob = {
  id: number;
  sourceId: string;
  contentSha256: string;
  promptVersion: string;
  model: string;
  state: EdgeJobState;
  attempts: number;
  lastError: string | null;
  costUsd: number;
  startedAt: string | null;
  updatedAt: string;
  rejections: EdgeRejection[];
  leaseId: string | null;
};

function leasedJobOf({ job, leaseId, leasedAt }: { job: StoredEdgeJob; leaseId: string; leasedAt: string }): LeasedEdgeJob {
  return {
    id: job.id,
    sourceId: job.sourceId,
    contentSha256: job.contentSha256,
    promptVersion: job.promptVersion,
    model: job.model,
    attempts: job.attempts,
    leaseId,
    leasedAt,
  };
}

function isRequeueableFailure({ job, skippedReasonPrefix }: { job: StoredEdgeJob; skippedReasonPrefix: string }): boolean {
  if (job.state !== EdgeJobState.Failed) return false;
  return job.lastError === null || !job.lastError.startsWith(skippedReasonPrefix);
}

function isSameKey({ job, other }: { job: NewEdgeJob; other: StoredEdgeJob }): boolean {
  return (
    other.sourceId === job.sourceId &&
    other.contentSha256 === job.contentSha256 &&
    other.promptVersion === job.promptVersion &&
    other.model === job.model
  );
}

export function memoryEdgeJobRepository(): EdgeJobRepository {
  let jobs: StoredEdgeJob[] = [];
  let lastId = 0;

  const insertIfAbsent = ({ job }: { job: NewEdgeJob }): StoredEdgeJob | null => {
    if (jobs.some((other) => isSameKey({ job, other }))) return null;
    lastId += 1;
    const stored: StoredEdgeJob = {
      id: lastId,
      sourceId: job.sourceId,
      contentSha256: job.contentSha256,
      promptVersion: job.promptVersion,
      model: job.model,
      state: EdgeJobState.Pending,
      attempts: 0,
      lastError: null,
      costUsd: 0,
      startedAt: null,
      updatedAt: job.at,
      rejections: [],
      leaseId: null,
    };
    jobs = [...jobs, stored];
    return stored;
  };

  const updateWhere = ({
    matches,
    change,
  }: {
    matches: (job: StoredEdgeJob) => boolean;
    change: (job: StoredEdgeJob) => StoredEdgeJob;
  }) => {
    jobs = jobs.map((job) => (matches(job) ? change(job) : job));
  };

  return {
    enqueueAll: async ({ jobs: newJobs }) => {
      newJobs.forEach((job) => insertIfAbsent({ job }));
    },
    enqueueOperation: (job: NewEdgeJob): WriteOperation => {
      let inserted: StoredEdgeJob | null = null;
      return memoryWriteOperationOf({
        apply: () => {
          inserted = insertIfAbsent({ job });
        },
        revert: () => {
          const added = inserted;
          if (added !== null) jobs = jobs.filter((other) => other.id !== added.id);
        },
      });
    },
    deleteForSourceOperation: ({ sourceId }): WriteOperation => {
      let removed: StoredEdgeJob[] = [];
      return memoryWriteOperationOf({
        apply: () => {
          removed = jobs.filter((job) => job.sourceId === sourceId);
          jobs = jobs.filter((job) => job.sourceId !== sourceId);
        },
        revert: () => {
          jobs = [...jobs, ...removed];
        },
      });
    },
    queuedKeys: async ({ model }): Promise<EdgeJobKey[]> =>
      jobs.filter((job) => job.model === model).map((job) => ({ sourceId: job.sourceId, contentSha256: job.contentSha256 })),
    rerunCandidates: async ({ identity, limit }) => {
      const latestDoneBySource = new Map<string, StoredEdgeJob>();
      jobs.filter((job) => job.state === EdgeJobState.Done).forEach((job) => latestDoneBySource.set(job.sourceId, job));
      return [...latestDoneBySource.values()]
        .filter((job) => job.promptVersion !== identity.promptVersion)
        .filter(
          (job) =>
            !jobs.some(
              (other) =>
                other.sourceId === job.sourceId &&
                other.contentSha256 === job.contentSha256 &&
                other.promptVersion === identity.promptVersion &&
                other.model === identity.model,
            ),
        )
        .slice(0, limit)
        .map((job) => ({ sourceId: job.sourceId, contentSha256: job.contentSha256 }));
    },
    failedCandidates: async ({ identity, limit }) =>
      jobs
        .filter((job) => job.state === EdgeJobState.Failed && job.promptVersion === identity.promptVersion && job.model === identity.model)
        .slice(0, limit)
        .map((job) => ({ sourceId: job.sourceId, contentSha256: job.contentSha256 })),
    requeueFailedJobOperation: (job: NewEdgeJob): WriteOperation => {
      let previous: StoredEdgeJob[] = [];
      return memoryWriteOperationOf({
        apply: () => {
          previous = jobs;
          jobs = jobs.map((other) =>
            other.state === EdgeJobState.Failed &&
            other.sourceId === job.sourceId &&
            other.contentSha256 === job.contentSha256 &&
            other.promptVersion === job.promptVersion &&
            other.model === job.model
              ? { ...other, state: EdgeJobState.Pending, attempts: 0, lastError: null, updatedAt: job.at }
              : other,
          );
        },
        revert: () => {
          jobs = previous;
        },
      });
    },
    resetStaleRunning: async ({ staleBefore, at }) => {
      updateWhere({
        matches: (job) => job.state === EdgeJobState.Running && job.updatedAt < staleBefore,
        change: (job) => ({ ...job, state: EdgeJobState.Pending, updatedAt: at, leaseId: null }),
      });
    },
    requeueJudgedSkipped: async ({ at }) => {
      updateWhere({
        matches: (job) => job.state === EdgeJobState.JudgedSkipped,
        change: (job) => ({ ...job, state: EdgeJobState.Pending, updatedAt: at }),
      });
    },
    requeueFailed: async ({ at, skippedReasonPrefix }) => {
      updateWhere({
        matches: (job) => isRequeueableFailure({ job, skippedReasonPrefix }),
        change: (job) => ({ ...job, state: EdgeJobState.Pending, attempts: 0, updatedAt: at }),
      });
    },
    countRequeueableFailed: async ({ skippedReasonPrefix }) =>
      jobs.filter((job) => isRequeueableFailure({ job, skippedReasonPrefix })).length,
    dueJobs: async ({ limit }): Promise<DueEdgeJob[]> =>
      jobs
        .filter((job) => job.state === EdgeJobState.Pending)
        .slice(0, limit)
        .map((job) => ({
          id: job.id,
          sourceId: job.sourceId,
          contentSha256: job.contentSha256,
          promptVersion: job.promptVersion,
          model: job.model,
          attempts: job.attempts,
        })),
    leaseDue: async ({ limit, leaseId, at }): Promise<LeasedEdgeJob[]> => {
      const pendingIds = new Set(
        jobs
          .filter((job) => job.state === EdgeJobState.Pending)
          .slice(0, limit)
          .map((job) => job.id),
      );
      updateWhere({
        matches: (job) => pendingIds.has(job.id),
        change: (job) => ({ ...job, state: EdgeJobState.Running, leaseId, updatedAt: at }),
      });
      return jobs.filter((job) => pendingIds.has(job.id)).map((job) => leasedJobOf({ job, leaseId, leasedAt: at }));
    },
    leasedJob: async ({ id }): Promise<LeasedEdgeJob | null> => {
      const leased = jobs.find((job) => job.id === id && job.state === EdgeJobState.Running);
      if (leased === undefined || leased.leaseId === null) return null;
      return leasedJobOf({ job: leased, leaseId: leased.leaseId, leasedAt: leased.updatedAt });
    },
    finishOperation: (finished: FinishEdgeJob): WriteOperation => {
      let previousJobs: StoredEdgeJob[] = [];
      return memoryWriteOperationOf({
        apply: () => {
          previousJobs = jobs;
          jobs = jobs.map((job) =>
            job.id === finished.id
              ? {
                  ...job,
                  state: finished.state,
                  attempts: finished.attempts,
                  lastError: finished.lastError,
                  costUsd: job.costUsd + finished.costUsd,
                  updatedAt: finished.at,
                  leaseId: null,
                }
              : job,
          );
        },
        revert: () => {
          jobs = previousJobs;
        },
      });
    },
    ungroundedClientCandidates: async ({ identity, limit }): Promise<UngroundedClientJob[]> =>
      jobs
        .filter(
          (job) =>
            job.state === EdgeJobState.Done &&
            job.costUsd === 0 &&
            job.model === identity.model &&
            job.promptVersion === identity.promptVersion &&
            job.rejections.length > 0 &&
            job.rejections.every(({ reason }) => reason === EdgeRejectionReason.Ungrounded),
        )
        .slice(0, limit)
        .map((job) => ({ id: job.id, sourceId: job.sourceId, contentSha256: job.contentSha256 })),
    deleteJobOperation: ({ id }): WriteOperation => {
      let previousJobs: StoredEdgeJob[] = [];
      return memoryWriteOperationOf({
        apply: () => {
          previousJobs = jobs;
          jobs = jobs.filter((job) => job.id !== id);
        },
        revert: () => {
          jobs = previousJobs;
        },
      });
    },
    releaseLease: async ({ id, at }) => {
      updateWhere({
        matches: (job) => job.id === id && job.state === EdgeJobState.Running,
        change: (job) => ({ ...job, state: EdgeJobState.Pending, leaseId: null, updatedAt: at }),
      });
    },
    claim: async ({ id, at, promptVersion, model }) => {
      updateWhere({
        matches: (job) => job.id === id,
        change: (job) => ({ ...job, state: EdgeJobState.Running, promptVersion, model, startedAt: at, updatedAt: at }),
      });
    },
    defer: async ({ id, attempts, lastError, costUsd, at }) => {
      updateWhere({
        matches: (job) => job.id === id,
        change: (job) => ({ ...job, state: EdgeJobState.Pending, attempts, lastError, costUsd: job.costUsd + costUsd, updatedAt: at }),
      });
    },
    finish: async ({ id, state, attempts, lastError, costUsd, at }) => {
      updateWhere({
        matches: (job) => job.id === id,
        change: (job) => ({ ...job, state, attempts, lastError, costUsd: job.costUsd + costUsd, updatedAt: at, leaseId: null }),
      });
    },
    rejectionOperation: ({ edgeJobId, rejection }): WriteOperation => {
      let previousRejections: EdgeRejection[] = [];
      return memoryWriteOperationOf({
        apply: () => {
          updateWhere({
            matches: (job) => job.id === edgeJobId,
            change: (job) => {
              previousRejections = job.rejections;
              return {
                ...job,
                rejections: [...job.rejections.filter((existing) => existing.reason !== rejection.reason), rejection],
              };
            },
          });
        },
        revert: () => {
          updateWhere({
            matches: (job) => job.id === edgeJobId,
            change: (job) => ({ ...job, rejections: previousRejections }),
          });
        },
      });
    },
    rejectionCountsByReason: async (): Promise<EdgeRejection[]> =>
      mergeRejectionsOf({ rejections: jobs.flatMap((job) => job.rejections) }).sort((first, second) =>
        first.reason < second.reason ? -1 : 1,
      ),
    countByState: async (): Promise<EdgeJobCount[]> =>
      Object.values(EdgeJobState)
        .map((state) => ({ state, count: jobs.filter((job) => job.state === state).length }))
        .filter((row) => row.count > 0),
    failures: async ({ limit }): Promise<EdgeJobFailure[]> =>
      jobs
        .filter((job): job is StoredEdgeJob & { lastError: string } => job.state === EdgeJobState.Failed && job.lastError !== null)
        .sort((first, second) => Date.parse(second.updatedAt) - Date.parse(first.updatedAt))
        .slice(0, limit)
        .map((job) => ({ sourceId: job.sourceId, lastError: job.lastError })),
  };
}
