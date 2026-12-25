import { BOXES_SCHEMA_SQL } from './boxes-schema';
import { CHUNK_JUDGMENT_SCHEMA_SQL, EDGE_ORIGIN_PROMPT_VERSION_SQL, LATEST_JUDGMENT_EDGE_ORIGIN_KINDS_SQL } from './chunk-judgment-schema';
import { ENTITY_MERGE_LEDGER_SCHEMA_SQL } from './entity-merge-ledger-schema';
import { LEGACY_TABLES_DROP_SQL } from './legacy-tables-drop-schema';
import { ENRICHMENT_BACKFILL_SCHEMA_SQL } from './enrichment-backfill-schema';
import { EDGE_JOB_REJECTIONS_SCHEMA_SQL } from './edge-job-rejections-schema';
import { EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL, EDGE_JOBS_LEASE_SCHEMA_SQL, EDGE_JOBS_SCHEMA_SQL } from './edge-jobs-schema';
import { SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL } from './embedding-failure-schema';
import { GRAPH_SCHEMA_SQL } from './graph-schema';
import { HANDOFF_ATTACHMENTS_SCHEMA_SQL } from './handoff-attachments-schema';
import { HANDOFFS_SCHEMA_SQL } from './handoff-schema';
import { NOT_IMPORTED_SCHEMA_SQL } from './not-imported-schema';
import { MEDIA_HELD_SCHEMA_SQL } from './media-held-schema';
import { MEDIA_SPLIT_SCHEMA_SQL } from './media-split-schema';
import { MEDIA_JOBS_SCHEMA_SQL } from './media-jobs-schema';
import { MEDIA_PAGE_BATCH_SCHEMA_SQL, MEDIA_PREPARATION_SCHEMA_SQL } from './media-preparation-schema';
import { PROVENANCE_SCHEMA_SQL } from './provenance-schema';
import { RELATIONSHIP_REVIEW_SCHEMA_SQL } from './relationship-review-schema';
import { RESTORE_PART_SCHEMA_SQL } from './restore-part-schema';
import {
  RESTORE_BUFFER_IDENTITY_SQL,
  RESTORE_BUFFER_RECORD_IDENTITY_SQL,
  RESTORE_BUFFER_SCHEMA_SQL,
  RESTORE_SCHEMA_SQL,
  RESTORE_SESSION_REFUSED_SQL,
} from './restore-schema';
import { SERVER_SCHEMA_SQL } from './server-schema';
import { SOURCE_CHUNK_SCHEMA_SQL } from './source-chunk-schema';
import { UNIFIED_EDGE_VALID_FROM_ORIGIN_SQL, unifiedEntitiesMigrationSql } from './unified-entities-migration-schema';

const UNIFIED_ENTITIES_MIGRATION_SQL = unifiedEntitiesMigrationSql();
import { CROSS_BOX_ORIGIN_NORMALIZATION_SQL } from './cross-box-origin-schema';
import { UNIFIED_ENTITIES_SCHEMA_SQL } from './unified-entities-schema';
import { OWNER_EDGES_SCHEMA_SQL } from './owner-edges-schema';
import { SOURCES_INDEX_SCHEMA_SQL } from './sources-index-schema';
import { TITLE_INDEX_SCHEMA_SQL } from './title-index-schema';
import { VERIFICATION_SCHEMA_SQL } from './verification-schema';

// NB ADR 0008: the list is append-only; a schema change is a new entry, never an edit of an applied one.
const SPEND_LEDGER_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS spend_ledger (
  provider TEXT NOT NULL,
  day TEXT NOT NULL,
  cost_usd REAL NOT NULL,
  PRIMARY KEY (provider, day)
) STRICT`;

export enum SchemaMigrationKey {
  Graph = 'graph',
  Server = 'server',
  Boxes = 'boxes',
  Provenance = 'provenance',
  Restore = 'restore',
  TitleIndex = 'title-index',
  Verification = 'verification',
  MediaJobs = 'media-jobs',
  MediaPreparation = 'media-preparation',
  MediaHeld = 'media-held',
  SourceChunk = 'source-chunk',
  SourcesIndex = 'sources-index',
  EnrichmentBackfill = 'enrichment-backfill',
  MediaSplit = 'media-split',
  Handoffs = 'handoffs',
  MediaPageBatch = 'media-page-batch',
  SpendLedger = 'spend-ledger',
  SourceEmbeddingFailure = 'source-embedding-failure',
  NotImported = 'not-imported',
  EdgeJobs = 'edge-jobs',
  ChunkJudgment = 'chunk-judgment',
  EdgeJobsJudgedSkipped = 'edge-jobs-judged-skipped',
  RelationshipReview = 'relationship-review',
  UnifiedEntities = 'unified-entities',
  OwnerEdges = 'owner-edges',
  RestorePart = 'restore-part',
  UnifiedEntitiesMigration = 'unified-entities-migration',
  UnifiedEdgeValidFromOrigin = 'unified-edge-valid-from-origin',
  RestoreBuffer = 'restore-buffer',
  EntityMergeLedger = 'entity-merge-ledger',
  LegacyTablesDrop = 'legacy-tables-drop',
  CrossBoxOriginNormalization = 'cross-box-origin-normalization',
  LatestJudgmentEdgeOriginKinds = 'latest-judgment-edge-origin-kinds',
  EdgeOriginPromptVersion = 'edge-origin-prompt-version',
  RestoreBufferIdentity = 'restore-buffer-identity',
  RestoreBufferRecordIdentity = 'restore-buffer-record-identity',
  EdgeJobRejections = 'edge-job-rejections',
  HandoffAttachments = 'handoff-attachments',
  RestoreSessionRefused = 'restore-session-refused',
  EdgeJobsLease = 'edge-jobs-lease',
}

export const SCHEMA_MIGRATION_ENTRIES: { key: SchemaMigrationKey; sql: string }[] = [
  { key: SchemaMigrationKey.Graph, sql: GRAPH_SCHEMA_SQL },
  { key: SchemaMigrationKey.Server, sql: SERVER_SCHEMA_SQL },
  { key: SchemaMigrationKey.Boxes, sql: BOXES_SCHEMA_SQL },
  { key: SchemaMigrationKey.Provenance, sql: PROVENANCE_SCHEMA_SQL },
  { key: SchemaMigrationKey.Restore, sql: RESTORE_SCHEMA_SQL },
  { key: SchemaMigrationKey.TitleIndex, sql: TITLE_INDEX_SCHEMA_SQL },
  { key: SchemaMigrationKey.Verification, sql: VERIFICATION_SCHEMA_SQL },
  { key: SchemaMigrationKey.MediaJobs, sql: MEDIA_JOBS_SCHEMA_SQL },
  { key: SchemaMigrationKey.MediaPreparation, sql: MEDIA_PREPARATION_SCHEMA_SQL },
  { key: SchemaMigrationKey.MediaHeld, sql: MEDIA_HELD_SCHEMA_SQL },
  { key: SchemaMigrationKey.SourceChunk, sql: SOURCE_CHUNK_SCHEMA_SQL },
  { key: SchemaMigrationKey.SourcesIndex, sql: SOURCES_INDEX_SCHEMA_SQL },
  { key: SchemaMigrationKey.EnrichmentBackfill, sql: ENRICHMENT_BACKFILL_SCHEMA_SQL },
  { key: SchemaMigrationKey.MediaSplit, sql: MEDIA_SPLIT_SCHEMA_SQL },
  { key: SchemaMigrationKey.Handoffs, sql: HANDOFFS_SCHEMA_SQL },
  { key: SchemaMigrationKey.MediaPageBatch, sql: MEDIA_PAGE_BATCH_SCHEMA_SQL },
  { key: SchemaMigrationKey.SpendLedger, sql: SPEND_LEDGER_SCHEMA_SQL },
  { key: SchemaMigrationKey.SourceEmbeddingFailure, sql: SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL },
  { key: SchemaMigrationKey.NotImported, sql: NOT_IMPORTED_SCHEMA_SQL },
  { key: SchemaMigrationKey.EdgeJobs, sql: EDGE_JOBS_SCHEMA_SQL },
  { key: SchemaMigrationKey.ChunkJudgment, sql: CHUNK_JUDGMENT_SCHEMA_SQL },
  { key: SchemaMigrationKey.EdgeJobsJudgedSkipped, sql: EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL },
  { key: SchemaMigrationKey.RelationshipReview, sql: RELATIONSHIP_REVIEW_SCHEMA_SQL },
  { key: SchemaMigrationKey.UnifiedEntities, sql: UNIFIED_ENTITIES_SCHEMA_SQL },
  { key: SchemaMigrationKey.OwnerEdges, sql: OWNER_EDGES_SCHEMA_SQL },
  { key: SchemaMigrationKey.RestorePart, sql: RESTORE_PART_SCHEMA_SQL },
  { key: SchemaMigrationKey.UnifiedEntitiesMigration, sql: UNIFIED_ENTITIES_MIGRATION_SQL },
  { key: SchemaMigrationKey.UnifiedEdgeValidFromOrigin, sql: UNIFIED_EDGE_VALID_FROM_ORIGIN_SQL },
  { key: SchemaMigrationKey.RestoreBuffer, sql: RESTORE_BUFFER_SCHEMA_SQL },
  { key: SchemaMigrationKey.EntityMergeLedger, sql: ENTITY_MERGE_LEDGER_SCHEMA_SQL },
  { key: SchemaMigrationKey.LegacyTablesDrop, sql: LEGACY_TABLES_DROP_SQL },
  { key: SchemaMigrationKey.CrossBoxOriginNormalization, sql: CROSS_BOX_ORIGIN_NORMALIZATION_SQL },
  { key: SchemaMigrationKey.LatestJudgmentEdgeOriginKinds, sql: LATEST_JUDGMENT_EDGE_ORIGIN_KINDS_SQL },
  { key: SchemaMigrationKey.EdgeOriginPromptVersion, sql: EDGE_ORIGIN_PROMPT_VERSION_SQL },
  { key: SchemaMigrationKey.RestoreBufferIdentity, sql: RESTORE_BUFFER_IDENTITY_SQL },
  { key: SchemaMigrationKey.RestoreBufferRecordIdentity, sql: RESTORE_BUFFER_RECORD_IDENTITY_SQL },
  { key: SchemaMigrationKey.EdgeJobRejections, sql: EDGE_JOB_REJECTIONS_SCHEMA_SQL },
  { key: SchemaMigrationKey.HandoffAttachments, sql: HANDOFF_ATTACHMENTS_SCHEMA_SQL },
  { key: SchemaMigrationKey.RestoreSessionRefused, sql: RESTORE_SESSION_REFUSED_SQL },
  { key: SchemaMigrationKey.EdgeJobsLease, sql: EDGE_JOBS_LEASE_SCHEMA_SQL },
];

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
  MEDIA_PAGE_BATCH_SCHEMA_SQL,
  SPEND_LEDGER_SCHEMA_SQL,
  SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL,
  NOT_IMPORTED_SCHEMA_SQL,
  EDGE_JOBS_SCHEMA_SQL,
  CHUNK_JUDGMENT_SCHEMA_SQL,
  EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL,
  RELATIONSHIP_REVIEW_SCHEMA_SQL,
  UNIFIED_ENTITIES_SCHEMA_SQL,
  OWNER_EDGES_SCHEMA_SQL,
  RESTORE_PART_SCHEMA_SQL,
  UNIFIED_ENTITIES_MIGRATION_SQL,
  UNIFIED_EDGE_VALID_FROM_ORIGIN_SQL,
  RESTORE_BUFFER_SCHEMA_SQL,
  ENTITY_MERGE_LEDGER_SCHEMA_SQL,
  LEGACY_TABLES_DROP_SQL,
  CROSS_BOX_ORIGIN_NORMALIZATION_SQL,
  LATEST_JUDGMENT_EDGE_ORIGIN_KINDS_SQL,
  EDGE_ORIGIN_PROMPT_VERSION_SQL,
  RESTORE_BUFFER_IDENTITY_SQL,
  RESTORE_BUFFER_RECORD_IDENTITY_SQL,
  EDGE_JOB_REJECTIONS_SCHEMA_SQL,
  HANDOFF_ATTACHMENTS_SCHEMA_SQL,
  RESTORE_SESSION_REFUSED_SQL,
  EDGE_JOBS_LEASE_SCHEMA_SQL,
];
