import { MediaJobStatus } from '@akasha/core';
import { SCHEMA_NOW_TOKEN } from './schema-clock';

const STATUS_LIST = Object.values(MediaJobStatus)
  .map((status) => `'${status}'`)
  .join(', ');

export function mediaJobsTableSql({ name }: { name: string }): string {
  return `CREATE TABLE ${name} (
  source_id TEXT NOT NULL REFERENCES sources (id),
  sha256 TEXT NOT NULL REFERENCES media (sha256),
  status TEXT NOT NULL CHECK (status IN (${STATUS_LIST})),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  extracted_characters INTEGER CHECK (extracted_characters >= 0),
  held_text TEXT,
  held_decision TEXT,
  next_attempt_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_id, sha256)
) STRICT;`;
}

// NB ADR 0015: every media linked to a source has one extraction job; a job is retried with backoff and never blocks a tool call.
export const MEDIA_JOBS_SCHEMA_SQL = `${mediaJobsTableSql({ name: 'media_jobs' })}

CREATE INDEX media_jobs_by_status ON media_jobs (status, next_attempt_at);

INSERT INTO media_jobs (source_id, sha256, status, attempts, next_attempt_at, updated_at)
  SELECT sm.source_id, sm.sha256, 'pending', 0, stamp.value, stamp.value
  FROM source_media sm CROSS JOIN (SELECT '${SCHEMA_NOW_TOKEN}' AS value) AS stamp;
`;
