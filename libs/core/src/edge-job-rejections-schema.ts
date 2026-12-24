import { sqlList } from './boxes-schema';
import { EdgeRejectionReason } from './edge-extractor-port';

const REJECTION_REASON_VALUES = sqlList({ values: Object.values(EdgeRejectionReason) });

export const EDGE_JOB_REJECTIONS_SCHEMA_SQL = `CREATE TABLE edge_job_rejections (
  edge_job_id INTEGER NOT NULL REFERENCES edge_jobs (id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN (${REJECTION_REASON_VALUES})),
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (edge_job_id, reason)
) STRICT;`;
