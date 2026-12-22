import { mediaJobsTableSql } from './media-jobs-schema';

const REBUILT_JOBS_TABLE = 'media_jobs_held';

// NB ADR 0020: a held job keeps its extracted text and verifier decision on the job row, so a later move applies them without AI.
export const MEDIA_HELD_SCHEMA_SQL = `${mediaJobsTableSql({ name: REBUILT_JOBS_TABLE })}

INSERT INTO ${REBUILT_JOBS_TABLE} (source_id, sha256, status, attempts, last_error, extracted_characters, next_attempt_at, updated_at)
  SELECT source_id, sha256, status, attempts, last_error, extracted_characters, next_attempt_at, updated_at FROM media_jobs;

DROP TABLE media_jobs;

ALTER TABLE ${REBUILT_JOBS_TABLE} RENAME TO media_jobs;

CREATE INDEX media_jobs_by_status ON media_jobs (status, next_attempt_at);
`;
