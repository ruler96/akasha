import type { DueEdgeJob, EdgeJobCount, EdgeJobFailure, EdgeJobKey, EdgeJobRepository, EdgeRejection, SqlDatabase } from '@akasha/core';
import { sqlWriteOperation } from './unit-of-work';
import {
  claimEdgeJobStatement,
  deleteEdgeJobsForSourceStatement,
  deferEdgeJobStatement,
  dueEdgeJobsStatement,
  failedCandidatesStatement,
  edgeJobCountsStatement,
  enqueueEdgeJobStatement,
  failedEdgeJobsStatement,
  finishEdgeJobStatement,
  queuedEdgeKeysStatement,
  rejectionCountsStatement,
  rejectionStatement,
  rerunCandidatesStatement,
  requeueFailedJobStatement,
  requeueFailedStatement,
  requeueableFailedStatement,
  requeueJudgedSkippedStatement,
  staleRunningJobsStatement,
} from './edge-job-statements';

export function sqlEdgeJobRepository({ database }: { database: SqlDatabase }): EdgeJobRepository {
  return {
    enqueueAll: ({ jobs }) => database.transaction(jobs.map((job) => enqueueEdgeJobStatement(job))),
    enqueueOperation: (job) => sqlWriteOperation({ statements: [enqueueEdgeJobStatement(job)] }),
    deleteForSourceOperation: ({ sourceId }) => sqlWriteOperation({ statements: [deleteEdgeJobsForSourceStatement({ sourceId })] }),
    queuedKeys: ({ model }) => database.all<EdgeJobKey>(queuedEdgeKeysStatement({ model })),
    rejectionOperation: ({ edgeJobId, rejection }) => sqlWriteOperation({ statements: [rejectionStatement({ edgeJobId, rejection })] }),
    rejectionCountsByReason: () => database.all<EdgeRejection>(rejectionCountsStatement()),
    rerunCandidates: ({ identity, limit }) => database.all<EdgeJobKey>(rerunCandidatesStatement({ identity, limit })),
    failedCandidates: ({ identity, limit }) => database.all<EdgeJobKey>(failedCandidatesStatement({ identity, limit })),
    requeueFailedJobOperation: (job) => sqlWriteOperation({ statements: [requeueFailedJobStatement(job)] }),
    resetStaleRunning: ({ staleBefore, at }) => database.run(staleRunningJobsStatement({ staleBefore, at })),
    requeueJudgedSkipped: ({ at }) => database.run(requeueJudgedSkippedStatement({ at })),
    requeueFailed: ({ at, skippedReasonPrefix }) => database.run(requeueFailedStatement({ at, skippedReasonPrefix })),
    countRequeueableFailed: async ({ skippedReasonPrefix }) =>
      (await database.all<{ id: number }>(requeueableFailedStatement({ skippedReasonPrefix }))).length,
    dueJobs: ({ limit }) => database.all<DueEdgeJob>(dueEdgeJobsStatement({ limit })),
    claim: ({ id, at, promptVersion, model }) => database.run(claimEdgeJobStatement({ id, at, promptVersion, model })),
    defer: ({ id, attempts, lastError, costUsd, at }) => database.run(deferEdgeJobStatement({ id, attempts, lastError, costUsd, at })),
    finish: ({ id, state, attempts, lastError, costUsd, at }) =>
      database.run(finishEdgeJobStatement({ id, state, attempts, lastError, costUsd, at })),
    countByState: () => database.all<EdgeJobCount>(edgeJobCountsStatement()),
    failures: ({ limit }) => database.all<EdgeJobFailure>(failedEdgeJobsStatement({ limit })),
  };
}
