import { sqlList } from './boxes-schema';
import { EdgeJobState } from './edge-job';

export const EDGE_JOBS_SCHEMA_SQL = `CREATE TABLE edge_jobs (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  content_sha256 TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  model TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN (${sqlList({ values: Object.values(EdgeJobState) })})),
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  last_error TEXT,
  cost_usd REAL NOT NULL CHECK (cost_usd >= 0),
  started_at TEXT,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX edge_jobs_by_key ON edge_jobs (source_id, content_sha256, prompt_version, model);
CREATE INDEX edge_jobs_by_state ON edge_jobs (state, updated_at);`;
