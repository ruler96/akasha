import { sqlList } from './boxes-schema';
import { EdgeJobState } from '@akasha/core';

const EDGE_JOBS_STATES_AT_CREATION = [EdgeJobState.Pending, EdgeJobState.Running, EdgeJobState.Done, EdgeJobState.Failed];

function edgeJobsTableSql({ tableName, states }: { tableName: string; states: EdgeJobState[] }): string {
  return `CREATE TABLE ${tableName} (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  content_sha256 TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  model TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN (${sqlList({ values: states })})),
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  last_error TEXT,
  cost_usd REAL NOT NULL CHECK (cost_usd >= 0),
  started_at TEXT,
  updated_at TEXT NOT NULL
) STRICT`;
}

const EDGE_JOBS_INDEXES_SQL = `CREATE UNIQUE INDEX edge_jobs_by_key ON edge_jobs (source_id, content_sha256, prompt_version, model);
CREATE INDEX edge_jobs_by_state ON edge_jobs (state, updated_at);`;

export const EDGE_JOBS_SCHEMA_SQL = `${edgeJobsTableSql({ tableName: 'edge_jobs', states: EDGE_JOBS_STATES_AT_CREATION })};

${EDGE_JOBS_INDEXES_SQL}`;

const EDGE_JOBS_COLUMNS = `id, source_id, content_sha256, prompt_version, model, state, attempts, last_error, cost_usd, started_at, updated_at`;

export const EDGE_JOBS_LEASE_SCHEMA_SQL = 'ALTER TABLE edge_jobs ADD COLUMN lease_id TEXT;';

export const EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL = `${edgeJobsTableSql({ tableName: 'edge_jobs_with_judged_skipped', states: Object.values(EdgeJobState) })};
INSERT INTO edge_jobs_with_judged_skipped (${EDGE_JOBS_COLUMNS}) SELECT ${EDGE_JOBS_COLUMNS} FROM edge_jobs;
DROP TABLE edge_jobs;
ALTER TABLE edge_jobs_with_judged_skipped RENAME TO edge_jobs;

${EDGE_JOBS_INDEXES_SQL}`;
