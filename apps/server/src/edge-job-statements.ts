import { EdgeJobState, type SqlStatement } from '@akasha/core';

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
