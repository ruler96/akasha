import { BOXES_SCHEMA_SQL } from './boxes-schema';
import { ENRICHMENT_BACKFILL_SCHEMA_SQL } from './enrichment-backfill-schema';
import { SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL } from './embedding-failure-schema';
import { GRAPH_SCHEMA_SQL } from './graph-schema';
import { HANDOFFS_SCHEMA_SQL } from './handoff-schema';
import { MEDIA_HELD_SCHEMA_SQL } from './media-held-schema';
import { MEDIA_SPLIT_SCHEMA_SQL } from './media-split-schema';
import { MEDIA_JOBS_SCHEMA_SQL } from './media-jobs-schema';
import { MEDIA_PREPARATION_SCHEMA_SQL } from './media-preparation-schema';
import { PROVENANCE_SCHEMA_SQL } from './provenance-schema';
import { RESTORE_SCHEMA_SQL } from './restore-schema';
import { SERVER_SCHEMA_SQL } from './server-schema';
import { SOURCE_CHUNK_SCHEMA_SQL } from './source-chunk-schema';
import { SOURCES_INDEX_SCHEMA_SQL } from './sources-index-schema';
import { TITLE_INDEX_SCHEMA_SQL } from './title-index-schema';
import { VERIFICATION_SCHEMA_SQL } from './verification-schema';

// NB ADR 0008: the list is append-only; a schema change is a new entry, never an edit of an applied one.
export const SCHEMA_MIGRATIONS: string[] = [
  GRAPH_SCHEMA_SQL,
  SERVER_SCHEMA_SQL,
  BOXES_SCHEMA_SQL,
  PROVENANCE_SCHEMA_SQL,
  RESTORE_SCHEMA_SQL,
  TITLE_INDEX_SCHEMA_SQL,
  VERIFICATION_SCHEMA_SQL,
  MEDIA_JOBS_SCHEMA_SQL,
  MEDIA_PREPARATION_SCHEMA_SQL,
  MEDIA_HELD_SCHEMA_SQL,
  SOURCE_CHUNK_SCHEMA_SQL,
  SOURCES_INDEX_SCHEMA_SQL,
  ENRICHMENT_BACKFILL_SCHEMA_SQL,
  MEDIA_SPLIT_SCHEMA_SQL,
  HANDOFFS_SCHEMA_SQL,
  SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL,
];
