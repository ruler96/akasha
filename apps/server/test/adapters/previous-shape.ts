import { GRAPH_SCHEMA_SQL, SERVER_SCHEMA_SQL } from '@akasha/store-sqlite';
import type { PreviousShapePort } from '../previous-shape-port';

const LEGACY_INGESTED_AT = '2026-12-01';
const LEGACY_VALID_FROM = '2026-01-01';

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

export function storagePreviousShapeOf({ storage }: { storage: DurableObjectStorage }): PreviousShapePort {
  return {
    revert: () => {
      storage.sql.exec('DROP VIEW IF EXISTS edge_origin_kinds');
      storage.sql.exec('DROP VIEW IF EXISTS unified_open_entities');
      UNIFIED_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
      PREVIOUS_SHAPE_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
      RESTORE_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
      storage.sql.exec(GRAPH_SCHEMA_SQL);
      storage.sql.exec(SERVER_SCHEMA_SQL);
      storage.sql.exec('UPDATE schema_version SET version = ?', VERSION_BEFORE_BOXES);
    },
    seedLegacyRows: ({ rows }) => {
      rows.sources.forEach(({ id, domain, sensitivity }) => {
        storage.sql.exec(
          `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences)
      VALUES (?, 'note', ?, ?, ?, ?, ?, 0, ?, NULL, NULL, 'test', '[]')`,
          id,
          `hash-${id}`,
          `raw/${id}`,
          LEGACY_INGESTED_AT,
          domain,
          sensitivity,
          id,
        );
      });
      rows.entities.forEach(({ id, name, domain, sensitivity, sourceId }) => {
        storage.sql.exec(
          'INSERT INTO entities (id, canonical_name, kind, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?, ?)',
          id,
          name,
          'person',
          domain,
          sensitivity,
          sourceId,
        );
      });
      rows.facts.forEach(({ id, subjectId, object, indexText, sourceId, domain, sensitivity }) => {
        storage.sql.exec(
          `INSERT INTO facts (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity)
      VALUES (?, ?, 'role', ?, NULL, ?, NULL, NULL, 0.9, 'test', 'accepted', ?, NULL, ?, ?)`,
          id,
          subjectId,
          object,
          LEGACY_VALID_FROM,
          sourceId,
          domain,
          sensitivity,
        );
        storage.sql.exec(
          'INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)',
          indexText,
          'fact',
          id,
          sourceId,
          domain,
          sensitivity,
        );
      });
      rows.edges.forEach(({ id, fromEntityId, toEntityId, relation, domain, sensitivity }) => {
        storage.sql.exec(
          `INSERT INTO edges (id, from_entity_id, to_entity_id, relation, weight, first_seen, last_seen, domain, sensitivity)
    VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
          id,
          fromEntityId,
          toEntityId,
          relation,
          LEGACY_VALID_FROM,
          LEGACY_VALID_FROM,
          domain,
          sensitivity,
        );
      });
      rows.commitments.forEach(({ ownerEntityId, description, dueDate, sourceId, domain, sensitivity }) => {
        storage.sql.exec(
          `INSERT INTO commitments (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity)
    VALUES (?, ?, ?, 'open', ?, NULL, ?, ?)`,
          ownerEntityId,
          description,
          dueDate,
          sourceId,
          domain,
          sensitivity,
        );
      });
    },
  };
}
