import { EdgeJobState, type ChunkJudgmentIdentity, type EdgeRejection, type UngroundedClientJobPolicy } from '@akasha/core';
import type { SqlStatement } from './types/sql-database.types';

export function rerunCandidatesStatement({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }): SqlStatement {
  return {
    sql: `SELECT d.source_id AS sourceId, d.content_sha256 AS contentSha256 FROM edge_jobs d
      WHERE d.state = ? AND d.prompt_version <> ?
        AND d.id = (SELECT MAX(x.id) FROM edge_jobs x WHERE x.source_id = d.source_id AND x.state = ?)
        AND NOT EXISTS (SELECT 1 FROM edge_jobs c WHERE c.source_id = d.source_id AND c.content_sha256 = d.content_sha256
          AND c.prompt_version = ? AND c.model = ?)
      ORDER BY d.id LIMIT ?`,
    params: [EdgeJobState.Done, identity.promptVersion, EdgeJobState.Done, identity.promptVersion, identity.model, limit],
  };
}

export function enqueueEdgeJobStatement({
  sourceId,
  contentSha256,
  promptVersion,
  model,
  at,
}: {
  sourceId: string;
  contentSha256: string;
  promptVersion: string;
  model: string;
  at: string;
}): SqlStatement {
  return {
    sql: `INSERT OR IGNORE INTO edge_jobs (source_id, content_sha256, prompt_version, model, state, attempts, last_error, cost_usd, started_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?)`,
    params: [sourceId, contentSha256, promptVersion, model, EdgeJobState.Pending, at],
  };
}

export function deleteEdgeJobsForSourceStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'DELETE FROM edge_jobs WHERE source_id = ?', params: [sourceId] };
}

export function staleRunningJobsStatement({ staleBefore, at }: { staleBefore: string; at: string }): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, updated_at = ?, lease_id = NULL WHERE state = ? AND updated_at < ?',
    params: [EdgeJobState.Pending, at, EdgeJobState.Running, staleBefore],
  };
}

export function requeueJudgedSkippedStatement({ at }: { at: string }): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, updated_at = ? WHERE state = ?',
    params: [EdgeJobState.Pending, at, EdgeJobState.JudgedSkipped],
  };
}

export function failedCandidatesStatement({ identity, limit }: { identity: ChunkJudgmentIdentity; limit: number }): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, content_sha256 AS contentSha256 FROM edge_jobs
      WHERE state = ? AND prompt_version = ? AND model = ? ORDER BY id LIMIT ?`,
    params: [EdgeJobState.Failed, identity.promptVersion, identity.model, limit],
  };
}

export function requeueFailedJobStatement({
  sourceId,
  contentSha256,
  promptVersion,
  model,
  at,
  resetAttempts,
}: {
  sourceId: string;
  contentSha256: string;
  promptVersion: string;
  model: string;
  at: string;
  resetAttempts: number;
}): SqlStatement {
  return {
    sql: `UPDATE edge_jobs SET state = ?, attempts = ?, last_error = NULL, updated_at = ?
      WHERE source_id = ? AND content_sha256 = ? AND prompt_version = ? AND model = ? AND state = ?`,
    params: [EdgeJobState.Pending, resetAttempts, at, sourceId, contentSha256, promptVersion, model, EdgeJobState.Failed],
  };
}

export function requeueFailedStatement({
  at,
  skippedReasonPrefix,
  resetAttempts,
}: {
  at: string;
  skippedReasonPrefix: string;
  resetAttempts: number;
}): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, attempts = ?, updated_at = ? WHERE state = ? AND (last_error IS NULL OR last_error NOT LIKE ?)',
    params: [EdgeJobState.Pending, resetAttempts, at, EdgeJobState.Failed, `${skippedReasonPrefix}%`],
  };
}

export function requeueableFailedStatement({ skippedReasonPrefix }: { skippedReasonPrefix: string }): SqlStatement {
  return {
    sql: 'SELECT id FROM edge_jobs WHERE state = ? AND (last_error IS NULL OR last_error NOT LIKE ?)',
    params: [EdgeJobState.Failed, `${skippedReasonPrefix}%`],
  };
}

export function dueEdgeJobsStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: 'SELECT id, source_id AS sourceId, content_sha256 AS contentSha256, prompt_version AS promptVersion, model, attempts FROM edge_jobs WHERE state = ? ORDER BY id LIMIT ?',
    params: [EdgeJobState.Pending, limit],
  };
}

export function claimEdgeJobStatement({
  id,
  at,
  promptVersion,
  model,
}: {
  id: number;
  at: string;
  promptVersion: string;
  model: string;
}): SqlStatement {
  return {
    sql: 'UPDATE OR IGNORE edge_jobs SET state = ?, started_at = ?, updated_at = ?, prompt_version = ?, model = ? WHERE id = ?',
    params: [EdgeJobState.Running, at, at, promptVersion, model, id],
  };
}

export function deferEdgeJobStatement({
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
}): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, attempts = ?, last_error = ?, cost_usd = cost_usd + ?, updated_at = ? WHERE id = ?',
    params: [EdgeJobState.Pending, attempts, lastError, costUsd, at, id],
  };
}

export function finishEdgeJobStatement({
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
}): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, attempts = ?, last_error = ?, cost_usd = cost_usd + ?, updated_at = ?, lease_id = NULL WHERE id = ?',
    params: [state, attempts, lastError, costUsd, at, id],
  };
}

export function edgeJobCountsStatement(): SqlStatement {
  return { sql: 'SELECT state, COUNT(*) AS count FROM edge_jobs GROUP BY state', params: [] };
}

export function failedEdgeJobsStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: 'SELECT source_id AS sourceId, last_error AS lastError FROM edge_jobs WHERE state = ? ORDER BY updated_at DESC LIMIT ?',
    params: [EdgeJobState.Failed, limit],
  };
}

export function rejectionStatement({ edgeJobId, rejection }: { edgeJobId: number; rejection: EdgeRejection }): SqlStatement {
  return {
    sql: `INSERT INTO edge_job_rejections (edge_job_id, reason, count) VALUES (?, ?, ?)
      ON CONFLICT (edge_job_id, reason) DO UPDATE SET count = excluded.count`,
    params: [edgeJobId, rejection.reason, rejection.count],
  };
}

export function rejectionCountsStatement(): SqlStatement {
  return { sql: 'SELECT reason, SUM(count) AS count FROM edge_job_rejections GROUP BY reason ORDER BY reason', params: [] };
}

export function queuedEdgeKeysStatement({ model }: { model: string }): SqlStatement {
  return {
    sql: 'SELECT source_id AS sourceId, content_sha256 AS contentSha256 FROM edge_jobs WHERE model = ?',
    params: [model],
  };
}

export function leaseDueEdgeJobsStatement({ limit, leaseId, at }: { limit: number; leaseId: string; at: string }): SqlStatement {
  return {
    sql: `UPDATE edge_jobs SET state = ?, lease_id = ?, updated_at = ?
      WHERE id IN (SELECT id FROM edge_jobs WHERE state = ? ORDER BY id LIMIT ?)
      RETURNING id, source_id AS sourceId, content_sha256 AS contentSha256, prompt_version AS promptVersion, model, attempts`,
    params: [EdgeJobState.Running, leaseId, at, EdgeJobState.Pending, limit],
  };
}

export function leasedEdgeJobStatement({ id }: { id: number }): SqlStatement {
  return {
    sql: `SELECT id, source_id AS sourceId, content_sha256 AS contentSha256, prompt_version AS promptVersion, model, attempts,
      lease_id AS leaseId, updated_at AS leasedAt FROM edge_jobs WHERE id = ? AND state = ? AND lease_id IS NOT NULL`,
    params: [id, EdgeJobState.Running],
  };
}

export function releaseEdgeJobLeaseStatement({ id, at }: { id: number; at: string }): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, lease_id = NULL, updated_at = ? WHERE id = ? AND state = ?',
    params: [EdgeJobState.Pending, at, id, EdgeJobState.Running],
  };
}

export function ungroundedClientJobsStatement({
  identity,
  policy,
  limit,
}: {
  identity: ChunkJudgmentIdentity;
  policy: UngroundedClientJobPolicy;
  limit: number;
}): SqlStatement {
  return {
    sql: `SELECT j.id AS id, j.source_id AS sourceId, j.content_sha256 AS contentSha256 FROM edge_jobs j
      WHERE j.state = ? AND j.cost_usd = ? AND j.model = ? AND j.prompt_version = ?
        AND EXISTS (SELECT 1 FROM edge_job_rejections r WHERE r.edge_job_id = j.id AND r.reason = ?)
        AND NOT EXISTS (SELECT 1 FROM edge_job_rejections r WHERE r.edge_job_id = j.id AND r.reason <> ?)
        AND NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.source_id = j.source_id AND o.prompt_version = j.prompt_version)
      ORDER BY j.id LIMIT ?`,
    params: [
      EdgeJobState.Done,
      policy.costUsd,
      identity.model,
      identity.promptVersion,
      policy.rejectionReason,
      policy.rejectionReason,
      limit,
    ],
  };
}

export function deleteEdgeJobStatement({ id }: { id: number }): SqlStatement {
  return { sql: 'DELETE FROM edge_jobs WHERE id = ?', params: [id] };
}
