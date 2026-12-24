import { env } from 'cloudflare:test';
import { AgentRole, Domain, GRAPH_SCHEMA_SQL, SERVER_SCHEMA_SQL, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BRAIN_MIGRATIONS, BrainSchemaError, applyBrainSchema } from '../../src/adapters/brain-schema';
import { withBrain } from '../brain';
import { callTool, obtainToken, sourcesOf, toolContent } from '../client';
import { defaultBoxIdOf } from '../default-boxes';
import { createOwner, primaryOwner } from '../owners';

const INITIAL_VERSION = BRAIN_MIGRATIONS.length;
const EXTRA_TABLE_MIGRATION = 'CREATE TABLE IF NOT EXISTS later_feature (id INTEGER PRIMARY KEY)';
const BROKEN_MIGRATION = 'CREATE TABLE broken (';

type Row = Record<string, unknown>;

function captureThrown(work: () => void): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return null;
}

async function schemaVersionOf({ storage }: { storage: DurableObjectStorage }): Promise<number> {
  return storage.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version;
}

describe('brain schema inside the Durable Object', () => {
  it('a fresh brain wakes at the latest version with the graph tables and the full-text index', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database, storage) => ({
        version: await schemaVersionOf({ storage }),
        tables: await database.all<Row>({
          sql: "SELECT name FROM sqlite_master WHERE name IN ('sources', 'search_index', 'read_audit')",
          params: [],
        }),
      }),
    });
    expect(result.version).toBe(INITIAL_VERSION);
    expect(result.tables.map((table) => table.name).sort()).toEqual(['read_audit', 'search_index', 'sources']);
  });

  it('the full-text index answers a match query', async () => {
    const owner = await createOwner();
    const rows = await withBrain({
      owner,
      work: async (database) => {
        await database.run({
          sql: 'INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, 0)',
          params: ['Lisbon trip in March', 'fact', '1', 'source', 'home', 'personal'],
        });
        return database.all<Row>({ sql: 'SELECT text FROM search_index WHERE search_index MATCH ?', params: ['lisbon'] });
      },
    });
    expect(rows).toEqual([{ text: 'Lisbon trip in March' }]);
  });

  it('applying the same list again changes nothing and a longer list applies only the new version', async () => {
    const owner = await createOwner();
    const versions = await withBrain({
      owner,
      work: async (_database, storage) => {
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
        const unchanged = await schemaVersionOf({ storage });
        applyBrainSchema({ storage, migrations: [...BRAIN_MIGRATIONS, EXTRA_TABLE_MIGRATION] });
        return { unchanged, appended: await schemaVersionOf({ storage }) };
      },
    });
    expect(versions).toEqual({ unchanged: INITIAL_VERSION, appended: INITIAL_VERSION + 1 });
  });

  it('a migration that fails raises a typed schema error and leaves the applied version unchanged', async () => {
    const owner = await createOwner();
    const version = await withBrain({
      owner,
      work: async (_database, storage) => {
        const thrown = captureThrown(() => applyBrainSchema({ storage, migrations: [...BRAIN_MIGRATIONS, BROKEN_MIGRATION] }));
        expect(thrown).toBeInstanceOf(BrainSchemaError);
        return schemaVersionOf({ storage });
      },
    });
    expect(version).toBe(INITIAL_VERSION);
  });

  it('every owner has a separate object: a row written in one brain is absent from another', async () => {
    const first = await createOwner();
    const second = await createOwner();
    await withBrain({
      owner: first,
      work: (database) =>
        database.transaction([
          { sql: "INSERT INTO entities_unified (id, created_at) VALUES (1, '2026-12-01')", params: [] },
          {
            sql: "INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id) VALUES (1, 'Only here', 'only here', 'person', 'origin', '2026-12-01', 'work', 'personal', (SELECT id FROM boxes WHERE slug = 'work-personal'))",
            params: [],
          },
        ]),
    });
    const inSecond = await withBrain({
      owner: second,
      work: (database) => database.all<Row>({ sql: 'SELECT id FROM entities_unified', params: [] }),
    });
    expect(inSecond).toEqual([]);
    expect(env.BRAIN.idFromName(first.ownerId).toString()).not.toBe(env.BRAIN.idFromName(second.ownerId).toString());
  });
});

const VERSION_BEFORE_BOXES = 2;
const VERSION_WITH_BOXES = 3;
const PREVIOUS_SHAPE_TABLES = [
  'merged_edge_archive',
  'entity_merge_candidates',
  'entity_redirects',
  'entity_names',
  'edge_origins',
  'edge_chunk_judgments',
  'edge_jobs',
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
const RESTORE_TABLES = ['restore_buffer', 'restore_pending', 'restore_map', 'restore_session', 'source_verification'];
const LEGACY_SOURCES = [
  { id: 'legacy-work', domain: 'work', sensitivity: 'personal', entity: 'Legacy Rafa', text: 'lighthouse of the work notes' },
  { id: 'legacy-legal', domain: 'legal', sensitivity: 'secret', entity: 'Legacy Carla', text: 'lighthouse of the legal notes' },
];

const UNIFIED_TABLES = [
  'edge_origins_unified',
  'edges_unified',
  'commitments_unified',
  'evidence_unified',
  'facts_unified',
  'entity_merge_moves',
  'entity_merge_candidates',
  'merged_edge_archive',
  'entity_redirects',
  'entity_aliases_unified',
  'entity_names',
  'entities_unified',
  'legacy_entity_map',
];

async function revertToPreviousShape({ storage }: { storage: DurableObjectStorage }): Promise<void> {
  storage.sql.exec('DROP VIEW IF EXISTS edge_origin_kinds');
  storage.sql.exec('DROP VIEW IF EXISTS unified_open_entities');
  UNIFIED_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
  PREVIOUS_SHAPE_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
  RESTORE_TABLES.forEach((table) => storage.sql.exec(`DROP TABLE IF EXISTS ${table}`));
  storage.sql.exec(GRAPH_SCHEMA_SQL);
  storage.sql.exec(SERVER_SCHEMA_SQL);
  storage.sql.exec('UPDATE schema_version SET version = ?', VERSION_BEFORE_BOXES);
  LEGACY_SOURCES.forEach(({ id, domain, sensitivity, entity, text }, index) => {
    storage.sql.exec(
      `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences)
      VALUES (?, 'note', ?, ?, '2026-12-01', ?, ?, 0, ?, NULL, NULL, 'test', '[]')`,
      id,
      `hash-${id}`,
      `raw/${id}`,
      domain,
      sensitivity,
      id,
    );
    storage.sql.exec(
      'INSERT INTO entities (id, canonical_name, kind, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?, ?)',
      index + 1,
      entity,
      'person',
      domain,
      sensitivity,
      id,
    );
    storage.sql.exec(
      'INSERT INTO entity_aliases (normalized_alias, alias, entity_id, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?, ?)',
      entity.toLowerCase(),
      entity,
      index + 1,
      domain,
      sensitivity,
      id,
    );
    storage.sql.exec(
      `INSERT INTO facts (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity)
      VALUES (?, ?, 'note', ?, NULL, '2026-01-01', NULL, NULL, 1, 'test', 'accepted', ?, NULL, ?, ?)`,
      index + 1,
      index + 1,
      text,
      id,
      domain,
      sensitivity,
    );
    storage.sql.exec(
      `INSERT INTO commitments (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity)
      VALUES (?, ?, '2099-01-01', 'open', ?, NULL, ?, ?)`,
      index + 1,
      `Legacy task ${id}`,
      id,
      domain,
      sensitivity,
    );
    storage.sql.exec(
      'INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      text,
      'pending',
      '2026-12-01',
      domain,
      sensitivity,
    );
    storage.sql.exec(
      'INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)',
      text,
      'fact',
      index + 1,
      id,
      domain,
      sensitivity,
    );
  });
}

describe('migrating a brain of the previous version to boxes', () => {
  it('moves every row into the default box of its domain and sensitivity and keeps what each role reads', async () => {
    const owner = primaryOwner();
    const counts = await withBrain({
      owner,
      work: async (database, storage) => {
        await revertToPreviousShape({ storage });
        const countOf = async (table: string) =>
          (await database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] }))?.total;
        const before = {
          sources: await countOf('sources'),
          entities: await countOf('entities'),
          facts: await countOf('facts'),
          commitments: await countOf('commitments'),
        };
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
        const after = {
          sources: await countOf('sources'),
          entities: await countOf('entities'),
          facts: await countOf('facts'),
          commitments: await countOf('commitments'),
        };
        const placed = await database.all<{ boxId: number; domain: string; sensitivity: string }>({
          sql: 'SELECT box_id AS boxId, domain, sensitivity FROM entities ORDER BY id',
          params: [],
        });
        return {
          before,
          after,
          placed,
          version: await schemaVersionOf({ storage }),
          edges: await countOf('edges'),
          boxes: await countOf('boxes'),
        };
      },
    });
    expect(counts.after).toEqual(counts.before);
    expect(counts.version).toBe(BRAIN_MIGRATIONS.length);
    expect(counts.edges).toBe(0);
    expect(counts.boxes).toBe(32);
    expect(counts.placed).toEqual([
      { boxId: defaultBoxIdOf({ domain: Domain.Work, sensitivity: Sensitivity.Personal }), domain: 'work', sensitivity: 'personal' },
      { boxId: defaultBoxIdOf({ domain: Domain.Legal, sensitivity: Sensitivity.Secret }), domain: 'legal', sensitivity: 'secret' },
    ]);
    const search = async (role: AgentRole) => {
      const token = (await obtainToken({ owner, role })).access_token;
      return sourcesOf({ content: toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['lighthouse'] } })) })
        .map((row) => row.sourceId)
        .sort();
    };
    expect(await search(AgentRole.Mentor)).toEqual(['legacy-work']);
    expect(await search(AgentRole.Legal)).toEqual(['legacy-legal', 'legacy-work']);
    expect(await search(AgentRole.Owner)).toEqual(['legacy-legal', 'legacy-work']);
    expect(await search(AgentRole.Content)).toEqual([]);
    const pending = async (role: AgentRole) => {
      const token = (await obtainToken({ owner, role })).access_token;
      return (toolContent(await callTool({ token, name: Tool.PendingEnrichment, args: {} })) as { itemId: string }[])
        .map((row) => row.itemId)
        .sort();
    };
    expect(await pending(AgentRole.Mentor)).toEqual(['legacy-work']);
    const timeline = toolContent(
      await callTool({
        token: (await obtainToken({ owner, role: AgentRole.Legal })).access_token,
        name: Tool.Timeline,
        args: { entity: 'Legacy Carla' },
      }),
    ) as { facts: { object: string }[] };
    expect(timeline.facts.map((fact) => fact.object)).toEqual(['lighthouse of the legal notes']);
  });

  it('adds the provenance columns and the media tables to a brain of the boxes version without touching its rows', async () => {
    const result = await withBrain({
      owner: primaryOwner(),
      work: async (database, storage) => {
        [
          'DROP TABLE merged_edge_archive',
          'DROP TABLE entity_merge_candidates',
          'DROP TABLE entity_redirects',
          'DROP TABLE entity_names',
          ...RESTORE_TABLES.map((table) => `DROP TABLE ${table}`),
          'DROP INDEX sources_by_external_reference',
          'DROP TABLE media_renditions',
          'DROP TABLE media_preparations',
          'DROP TABLE media_jobs',
          'DROP TABLE source_media',
          'DROP TABLE media',
          'DROP TABLE media_split_progress',
          'DROP INDEX sources_by_part_of',
          'DROP VIEW edge_origin_kinds',
          'DROP TABLE edge_origins',
          'DROP TABLE edge_chunk_judgments',
          'DROP TABLE edge_jobs',
        ].forEach((statement) => storage.sql.exec(statement));
        ['original_date', 'external_reference', 'superseded_by', 'part_of_source_id', 'part_index'].forEach((column) =>
          storage.sql.exec(`ALTER TABLE sources DROP COLUMN ${column}`),
        );
        storage.sql.exec('ALTER TABLE edges DROP COLUMN review_origin');
        storage.sql.exec('ALTER TABLE edges DROP COLUMN valid_from_origin');
        storage.sql.exec('ALTER TABLE edges_unified DROP COLUMN valid_from_origin');
        storage.sql.exec('DROP INDEX entities_one_owner_per_box');
        storage.sql.exec('ALTER TABLE entities DROP COLUMN role');
        storage.sql.exec('UPDATE schema_version SET version = ?', VERSION_WITH_BOXES);
        const before = await database.all({ sql: 'SELECT id, title FROM sources ORDER BY id', params: [] });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
        return {
          before,
          after: await database.all({ sql: 'SELECT id, title FROM sources ORDER BY id', params: [] }),
          provenance: await database.all({
            sql: 'SELECT DISTINCT original_date AS originalDate, external_reference AS externalReference, superseded_by AS supersededBy FROM sources',
            params: [],
          }),
          tables: await database.all({
            sql: "SELECT name FROM sqlite_master WHERE name IN ('media', 'source_media') ORDER BY name",
            params: [],
          }),
          version: await schemaVersionOf({ storage }),
        };
      },
    });
    expect(result.after).toEqual(result.before);
    expect(result.provenance).toEqual([{ originalDate: null, externalReference: null, supersededBy: null }]);
    expect(result.tables).toEqual([{ name: 'media' }, { name: 'source_media' }]);
    expect(result.version).toBe(BRAIN_MIGRATIONS.length);
  });

  it('a brain that already woke at the latest version is left unchanged by waking again', async () => {
    const owner = await createOwner();
    const versions = await withBrain({
      owner,
      work: async (database, storage) => {
        const before = await database.all({ sql: 'SELECT slug FROM boxes ORDER BY id', params: [] });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
        const after = await database.all({ sql: 'SELECT slug FROM boxes ORDER BY id', params: [] });
        return { same: JSON.stringify(before) === JSON.stringify(after), version: await schemaVersionOf({ storage }) };
      },
    });
    expect(versions).toEqual({ same: true, version: BRAIN_MIGRATIONS.length });
  });
});
