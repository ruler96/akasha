import { EdgeJobState } from '@akasha/core';
import type { SqlDatabase } from '@akasha/store-sqlite';
import type { EdgeJobRow, EdgeJobSummary, EdgeJobTestPort } from '../edge-job-test-port';

async function totalOf({ database, sql, params }: { database: SqlDatabase; sql: string; params: (string | number)[] }): Promise<number> {
  const rows = await database.all<{ count: number }>({ sql, params });
  return rows.reduce((total, row) => total + row.count, 0);
}

export function sqlEdgeJobTestOf({ database }: { database: SqlDatabase }): EdgeJobTestPort {
  return {
    jobRows: ({ jobId }) =>
      database.all<EdgeJobRow>({
        sql: 'SELECT state, lease_id AS leaseId, cost_usd AS costUsd FROM edge_jobs WHERE id = ?',
        params: [jobId],
      }),
    jobStates: () => database.all<{ state: EdgeJobState }>({ sql: 'SELECT state FROM edge_jobs', params: [] }),
    jobProgress: () =>
      database.all<{ state: string; attempts: number; lastError: string | null }>({
        sql: 'SELECT state, attempts, last_error AS lastError FROM edge_jobs',
        params: [],
      }),
    jobCosts: () =>
      database.all<{ costUsd: number; attempts: number }>({ sql: 'SELECT cost_usd AS costUsd, attempts FROM edge_jobs', params: [] }),
    jobCountByPromptVersion: async ({ promptVersion }) => {
      const [row] = await database.all<{ count: number }>({
        sql: 'SELECT COUNT(*) AS count FROM edge_jobs WHERE prompt_version = ?',
        params: [promptVersion],
      });
      if (row === undefined) throw new Error('Count unavailable');
      return row.count;
    },
    expireLease: async ({ jobId, updatedAt }) => {
      await database.run({ sql: 'UPDATE edge_jobs SET updated_at = ? WHERE id = ?', params: [updatedAt, jobId] });
    },
    insertDoneJob: async ({ job, contentSha256 }) => {
      await database.run({
        sql: `INSERT INTO edge_jobs (source_id, content_sha256, prompt_version, model, state, attempts, last_error, cost_usd, started_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, NULL, 0, NULL, ?)`,
        params: [job.sourceId, contentSha256, job.promptVersion, job.model, EdgeJobState.Done, job.at],
      });
    },
    insertFailedJob: async ({ job, contentSha256 }) => {
      await database.run({
        sql: `INSERT INTO edge_jobs (source_id, content_sha256, prompt_version, model, state, attempts, last_error, cost_usd, started_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 3, 'Unavailable', 0.5, NULL, ?)`,
        params: [job.sourceId, contentSha256, job.promptVersion, job.model, EdgeJobState.Failed, job.at],
      });
    },
    rejectionTotal: () => totalOf({ database, sql: 'SELECT COUNT(*) AS count FROM edge_job_rejections', params: [] }),
    rejectionCount: ({ jobId, reason }) =>
      totalOf({
        database,
        sql: 'SELECT count FROM edge_job_rejections WHERE edge_job_id = ? AND reason = ?',
        params: [jobId, reason],
      }),
    judgmentTotal: () => totalOf({ database, sql: 'SELECT COUNT(*) AS count FROM edge_chunk_judgments', params: [] }),
    judgmentTotalByPromptVersion: ({ promptVersion }) =>
      totalOf({
        database,
        sql: 'SELECT COUNT(*) AS count FROM edge_chunk_judgments WHERE prompt_version = ?',
        params: [promptVersion],
      }),
    judgmentStages: () =>
      database.all<{ windowIndex: number; stage: string }>({
        sql: 'SELECT window_index AS windowIndex, stage FROM edge_chunk_judgments ORDER BY window_index, stage',
        params: [],
      }),
    insertJudgment: async ({ judgment }) => {
      await database.run({
        sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
              VALUES (?, ?, ?, ?, 0, 'full', 'test-model', ?, ?)`,
        params: [judgment.sourceId, judgment.windowIndex, judgment.windowSha256, judgment.kind, judgment.promptVersion, judgment.judgedAt],
      });
    },
    originKinds: () => database.all<{ kind: string }>({ sql: 'SELECT kind FROM edge_origin_kinds', params: [] }),
    edgeJobRows: () =>
      database.all<EdgeJobSummary>({
        sql: 'SELECT source_id AS sourceId, state, content_sha256 AS contentSha256, prompt_version AS promptVersion, model FROM edge_jobs ORDER BY id',
        params: [],
      }),
    clearEdgeJobs: async () => {
      await database.run({ sql: 'DELETE FROM edge_jobs', params: [] });
    },
    insertEdgeJobOfFirstSource: async ({ contentSha256, promptVersion, state, updatedAt }) => {
      await database.run({
        sql: `INSERT INTO edge_jobs (source_id, content_sha256, prompt_version, model, state, attempts, last_error, cost_usd, started_at, updated_at)
          SELECT id, ?, ?, 'test-model', ?, 1, NULL, 0, NULL, ? FROM sources LIMIT 1`,
        params: [contentSha256, promptVersion, state, updatedAt],
      });
    },
  };
}
