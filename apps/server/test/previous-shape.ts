import { SCHEMA_MIGRATIONS } from '@akasha/store-sqlite';

const VERSION_BEFORE_BOXES = 2;
const PREVIOUS_SHAPE_TABLES = [
  'merged_edge_archive',
  'entity_merge_candidates',
  'entity_redirects',
  'entity_names',
  'edge_origins',
  'edge_chunk_judgments',
  'edge_job_rejections',
  'edge_jobs',
  'handoff_attachments',
  'handoff_pickups',
  'handoffs',
  'media_split_progress',
  'source_chunks',
  'media_renditions',
  'media_preparations',
  'media_jobs',
  'source_media',
  'media',
  'search_index',
  'identity_links',
  'enrichment_queue',
  'commitments',
  'facts',
  'evidence',
  'edges',
  'entity_aliases',
  'entities',
  'audit',
  'sources',
  'boxes',
];

const RESTORE_TABLES = ['restore_buffer', 'restore_part', 'restore_pending', 'restore_map', 'restore_session', 'source_verification'];

const UNIFIED_TABLES = [
  'edge_origins_unified',
  'edges_unified',
  'commitments_unified',
  'evidence_unified',
  'facts_unified',
  'entity_merge_moves',
  'entity_id_reservations',
  'entity_merge_candidates',
  'merged_edge_archive',
  'entity_redirects',
  'entity_aliases_unified',
  'entity_names',
  'entities_unified',
  'legacy_entity_map',
];

function schemaMigrationOf({ index }: { index: number }): string {
  const migration = SCHEMA_MIGRATIONS[index];
  if (migration === undefined) throw new Error(`schema migration ${index} is missing`);
  return migration;
}

const GRAPH_SCHEMA_SQL = schemaMigrationOf({ index: 0 });
const SERVER_SCHEMA_SQL = schemaMigrationOf({ index: 1 });

export function revertSchemaToPreviousShape({ storage }: { storage: DurableObjectStorage }): void {
  storage.sql.exec('DROP VIEW IF EXISTS edge_origin_kinds');
  storage.sql.exec('DROP VIEW IF EXISTS unified_open_entities');
  UNIFIED_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
  PREVIOUS_SHAPE_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
  RESTORE_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
  storage.sql.exec(GRAPH_SCHEMA_SQL);
  storage.sql.exec(SERVER_SCHEMA_SQL);
  storage.sql.exec('UPDATE schema_version SET version = ?', VERSION_BEFORE_BOXES);
}
