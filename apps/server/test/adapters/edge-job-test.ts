import type { SqlDatabase } from '@akasha/core';
import type { EdgeJobRow, EdgeJobTestPort } from '../edge-job-test-port';

export function sqlEdgeJobTestOf({ database }: { database: SqlDatabase }): EdgeJobTestPort {
  return {
    edgeJobRows: () =>
      database.all<EdgeJobRow>({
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
