import type { DueEdgeJob, EdgeJobCount, EdgeJobFailure, EdgeJobRepository, SqlDatabase } from '@akasha/core';
import { sqlWriteOperation } from './unit-of-work';
import {
  claimEdgeJobStatement,
  deleteEdgeJobsForSourceStatement,
  deferEdgeJobStatement,
  dueEdgeJobsStatement,
  edgeJobCountsStatement,
  enqueueEdgeJobStatement,
  failedEdgeJobsStatement,
  finishEdgeJobStatement,
  queuedEdgeSourcesStatement,
  requeueJudgedSkippedStatement,
  staleRunningJobsStatement,
} from './edge-job-statements';

export function sqlEdgeJobRepository({ database }: { database: SqlDatabase }): EdgeJobRepository {
  return {
    enqueueAll: ({ jobs }) => database.transaction(jobs.map((job) => enqueueEdgeJobStatement(job))),
    enqueueOperation: (job) => sqlWriteOperation({ statements: [enqueueEdgeJobStatement(job)] }),
    deleteForSourceOperation: ({ sourceId }) => sqlWriteOperation({ statements: [deleteEdgeJobsForSourceStatement({ sourceId })] }),
    queuedSourceIds: async ({ promptVersion, model }) => {
      const rows = await database.all<{ sourceId: string }>(queuedEdgeSourcesStatement({ promptVersion, model }));
      return rows.map(({ sourceId }) => sourceId);
    },
    resetStaleRunning: ({ staleBefore, at }) => database.run(staleRunningJobsStatement({ staleBefore, at })),
    requeueJudgedSkipped: ({ at }) => database.run(requeueJudgedSkippedStatement({ at })),
    dueJobs: ({ limit }) => database.all<DueEdgeJob>(dueEdgeJobsStatement({ limit })),
    claim: ({ id, at }) => database.run(claimEdgeJobStatement({ id, at })),
    defer: ({ id, attempts, lastError, at }) => database.run(deferEdgeJobStatement({ id, attempts, lastError, at })),
    finish: ({ id, state, attempts, lastError, costUsd, at }) =>
      database.run(finishEdgeJobStatement({ id, state, attempts, lastError, costUsd, at })),
    countByState: () => database.all<EdgeJobCount>(edgeJobCountsStatement()),
    failures: ({ limit }) => database.all<EdgeJobFailure>(failedEdgeJobsStatement({ limit })),
  };
}
