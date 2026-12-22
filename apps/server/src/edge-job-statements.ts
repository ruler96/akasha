import { EdgeJobState, type SqlStatement } from '@akasha/core';

export type DueEdgeJob = { id: number; sourceId: string; attempts: number };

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

export function staleRunningJobsStatement({ staleBefore, at }: { staleBefore: string; at: string }): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, updated_at = ? WHERE state = ? AND updated_at < ?',
    params: [EdgeJobState.Pending, at, EdgeJobState.Running, staleBefore],
  };
}

export function dueEdgeJobsStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: 'SELECT id, source_id AS sourceId, attempts FROM edge_jobs WHERE state = ? ORDER BY id LIMIT ?',
    params: [EdgeJobState.Pending, limit],
  };
}

export function claimEdgeJobStatement({ id, at }: { id: number; at: string }): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, started_at = ?, updated_at = ? WHERE id = ?',
    params: [EdgeJobState.Running, at, at, id],
  };
}

export function deferEdgeJobStatement({
  id,
  attempts,
  lastError,
  at,
}: {
  id: number;
  attempts: number;
  lastError: string;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE edge_jobs SET state = ?, attempts = ?, last_error = ?, updated_at = ? WHERE id = ?',
    params: [EdgeJobState.Pending, attempts, lastError, at, id],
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
    sql: 'UPDATE edge_jobs SET state = ?, attempts = ?, last_error = ?, cost_usd = cost_usd + ?, updated_at = ? WHERE id = ?',
    params: [state, attempts, lastError, costUsd, at, id],
  };
}

export function edgeSourcePlacementStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: 'SELECT domain, sensitivity, box_id AS boxId FROM sources WHERE id = ?',
    params: [sourceId],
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

export function queuedEdgeSourcesStatement({ promptVersion, model }: { promptVersion: string; model: string }): SqlStatement {
  return { sql: 'SELECT source_id AS sourceId FROM edge_jobs WHERE prompt_version = ? AND model = ?', params: [promptVersion, model] };
}

export function edgeBacklogSourcesStatement(): SqlStatement {
  return {
    sql: `SELECT s.id AS sourceId, s.content_hash AS contentHash, s.sensitivity AS sensitivity, s.injection_suspected AS injectionSuspected, q.text AS text
      FROM sources s JOIN enrichment_queue q ON q.source_id = s.id ORDER BY s.ingested_at, s.id`,
    params: [],
  };
}
