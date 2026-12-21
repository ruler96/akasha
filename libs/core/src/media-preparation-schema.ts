import { mediaJobsTableSql } from './media-jobs-schema';
import { MediaPreparationStatus, MediaRenderer } from './media-preparation';

function checkListOf({ values }: { values: string[] }): string {
  return values.map((value) => `'${value}'`).join(', ');
}

const REBUILT_JOBS_TABLE = 'media_jobs_rebuilt';

// NB ADR 0018: an original is prepared once per owner, by the server or by a client, and its renditions are ordinary media with their own jobs.
export const MEDIA_PREPARATION_SCHEMA_SQL = `${mediaJobsTableSql({ name: REBUILT_JOBS_TABLE })}

INSERT INTO ${REBUILT_JOBS_TABLE} (source_id, sha256, status, attempts, last_error, extracted_characters, next_attempt_at, updated_at)
  SELECT source_id, sha256, status, attempts, last_error, extracted_characters, next_attempt_at, updated_at FROM media_jobs;

DROP TABLE media_jobs;

ALTER TABLE ${REBUILT_JOBS_TABLE} RENAME TO media_jobs;

CREATE INDEX media_jobs_by_status ON media_jobs (status, next_attempt_at);

CREATE TABLE media_preparations (
  original_sha256 TEXT PRIMARY KEY REFERENCES media (sha256),
  status TEXT NOT NULL CHECK (status IN (${checkListOf({ values: Object.values(MediaPreparationStatus) })})),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  uploaded_bytes INTEGER NOT NULL DEFAULT 0 CHECK (uploaded_bytes >= 0),
  next_attempt_at TEXT NOT NULL,
  last_error TEXT,
  rendered_by TEXT NOT NULL CHECK (rendered_by IN (${checkListOf({ values: Object.values(MediaRenderer) })})),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE media_renditions (
  original_sha256 TEXT NOT NULL REFERENCES media (sha256),
  rendition_sha256 TEXT NOT NULL REFERENCES media (sha256),
  PRIMARY KEY (original_sha256, rendition_sha256)
) STRICT;
`;

export const MEDIA_PAGE_BATCH_SCHEMA_SQL = `ALTER TABLE media_preparations ADD COLUMN page_cursor INTEGER NOT NULL DEFAULT 1 CHECK (page_cursor >= 1);
ALTER TABLE media_preparations ADD COLUMN pages_total INTEGER NOT NULL DEFAULT 0 CHECK (pages_total >= 0);
ALTER TABLE media_preparations ADD COLUMN pages_rendered INTEGER NOT NULL DEFAULT 0 CHECK (pages_rendered >= 0);
`;
