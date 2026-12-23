import { describe, expect, it } from 'vitest';
import {
  LIVE_LEGACY_TABLE_NAMES,
  SCHEMA_MIGRATIONS,
  unifiedEntitiesMigrationSql,
  UNIFIED_ENTITIES_MIGRATION_SQL,
  type LegacyTableNames,
} from '@akasha/core';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { seedTwoBoxPeople, type TwoBoxPeople } from './unified-entities-fixture';

async function entityRows({ database, name }: { database: NodeSqliteDatabase; name: string }) {
  return database.all<{ id: number; slug: string; kind: string }>({
    sql: `SELECT e.id AS id, b.slug AS slug, e.kind AS kind FROM entities e JOIN boxes b ON b.id = e.box_id
      WHERE lower(e.canonical_name) = lower(?) ORDER BY e.id`,
    params: [name],
  });
}

describe('two-box people fixture', () => {
  it('seeds one exact full name in two boxes as two entities', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const rows = await entityRows({ database, name: 'Ana Souza' });

    expect(rows.map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });

  it('seeds a single-token name in two boxes', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    expect((await entityRows({ database, name: 'João' })).map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });

  it('seeds two entities of one normalized name inside one box, and one in the other box', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const rows = await entityRows({ database, name: 'Carlos Lima' });

    expect(rows.map((row) => row.slug)).toEqual(['career', 'career', 'client-alpha']);
  });

  it('seeds a company with the same name in two boxes, with its kind set to company', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const rows = await entityRows({ database, name: 'Acme Ltda' });

    expect(rows.map((row) => row.kind)).toEqual(['company', 'company']);
  });

  it('seeds an alias in one box that names an entity of the other box', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const aliasRows = await database.all<{ slug: string }>({
      sql: `SELECT b.slug AS slug FROM entity_aliases a JOIN boxes b ON b.id = a.box_id JOIN entities e ON e.id = a.entity_id
        WHERE a.normalized_alias = 'bia souza' AND e.canonical_name = 'Beatriz Souza'`,
      params: [],
    });

    expect(aliasRows.map((row) => row.slug)).toEqual(['client-alpha']);
  });

  it('seeds an edge in each box, tagged with that box', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const edgeRows = await database.all<{ slug: string }>({
      sql: 'SELECT b.slug AS slug FROM edges e JOIN boxes b ON b.id = e.box_id ORDER BY e.id',
      params: [],
    });

    expect(edgeRows.map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });
});

async function migratedLegacyDatabase({
  beforeMigration,
}: { beforeMigration?: (database: NodeSqliteDatabase, people: TwoBoxPeople) => Promise<void> } = {}) {
  const database = new NodeSqliteDatabase({
    migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
  });
  const people = await seedTwoBoxPeople({ database });
  await beforeMigration?.(database, people);
  database.exec(UNIFIED_ENTITIES_MIGRATION_SQL);
  return { database, people };
}

type RedirectRow = { legacy_entity_id: number; entity_id: number; merge_origin: string; review_state: string };

async function redirectsOf({
  database,
  legacyEntityIds,
}: {
  database: NodeSqliteDatabase;
  legacyEntityIds: number[];
}): Promise<RedirectRow[]> {
  return database.all<RedirectRow>({
    sql: `SELECT from_entity_id AS legacy_entity_id, to_entity_id AS entity_id, merge_origin, review_state FROM entity_redirects
      WHERE from_entity_id IN (${legacyEntityIds.map(() => '?').join(', ')}) ORDER BY from_entity_id`,
    params: legacyEntityIds,
  });
}

async function candidateReasonsOf({ database, entityIds }: { database: NodeSqliteDatabase; entityIds: number[] }): Promise<string[]> {
  return (
    await database.all<{ reason: string }>({
      sql: `SELECT reason FROM entity_merge_candidates WHERE entity_a_id IN (${entityIds.map(() => '?').join(', ')}) OR entity_b_id IN (${entityIds.map(() => '?').join(', ')}) ORDER BY id`,
      params: [...entityIds, ...entityIds],
    })
  ).map((row) => row.reason);
}

describe('unified entities migration', () => {
  it('merges an exact full name across boxes, marked merged automatically and not reviewed', async () => {
    const { database, people } = await migratedLegacyDatabase();

    expect(await redirectsOf({ database, legacyEntityIds: [people.anaClientId] })).toEqual([
      {
        legacy_entity_id: people.anaClientId,
        entity_id: people.anaCareerId,
        merge_origin: 'exact_full_name',
        review_state: 'merged_automatically_not_reviewed',
      },
    ]);
  });

  it('leaves a single-token name in both boxes and lists it for review', async () => {
    const { database, people } = await migratedLegacyDatabase();

    expect(await redirectsOf({ database, legacyEntityIds: [people.joaoClientId] })).toEqual([]);
    expect(await candidateReasonsOf({ database, entityIds: [people.joaoCareerId] })).toEqual(['single_token_name']);
  });

  it('leaves a company with one name in two boxes and lists it for review', async () => {
    const { database, people } = await migratedLegacyDatabase();

    expect(await redirectsOf({ database, legacyEntityIds: [people.acmeClientId] })).toEqual([]);
    expect(await candidateReasonsOf({ database, entityIds: [people.acmeCareerId] })).toEqual(['organization']);
  });

  it('lists an alias-only match and does not merge it', async () => {
    const { database, people } = await migratedLegacyDatabase();

    expect(await redirectsOf({ database, legacyEntityIds: [people.beatrizClientId, people.biaCareerId] })).toEqual([]);
    expect(await candidateReasonsOf({ database, entityIds: [people.biaCareerId] })).toEqual(['alias_only']);
  });

  it('does not merge two entities of one normalized name inside one box, and lists the group as ambiguous', async () => {
    const { database, people } = await migratedLegacyDatabase();

    expect(await redirectsOf({ database, legacyEntityIds: [people.carlosCareerId, people.carlosLowerCareerId] })).toEqual([]);
    expect(await candidateReasonsOf({ database, entityIds: [people.carlosClientId] })).toEqual(['ambiguous', 'ambiguous']);
  });

  it('merges an identity link with the reason identity confirmed', async () => {
    const { database, people } = await migratedLegacyDatabase({
      beforeMigration: async (legacyDatabase, legacyPeople) => {
        await legacyDatabase.run({
          sql: 'INSERT INTO identity_links (entity_a_id, entity_b_id, confirmed_at) VALUES (?, ?, ?)',
          params: [legacyPeople.joaoCareerId, legacyPeople.joaoClientId, '2026-01-01'],
        });
      },
    });

    expect(await redirectsOf({ database, legacyEntityIds: [people.joaoClientId] })).toEqual([
      {
        legacy_entity_id: people.joaoClientId,
        entity_id: people.joaoCareerId,
        merge_origin: 'identity_confirmed',
        review_state: 'not_applicable',
      },
    ]);
  });

  it('gives the merged owner one name row per box it is seen in', async () => {
    const { database, people } = await migratedLegacyDatabase();

    const nameRows = await database.all<{ box_id: number }>({
      sql: 'SELECT box_id FROM entity_names WHERE entity_id = ? ORDER BY box_id',
      params: [people.anaCareerId],
    });

    expect(nameRows).toHaveLength(2);
  });

  it('keeps every fact and edge row in its box', async () => {
    const { database } = await migratedLegacyDatabase();

    const countsOf = (table: string) => database.all<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] });
    const legacyFacts = await countsOf('facts');
    const unifiedFacts = await countsOf('facts_unified');
    const legacyEdges = await countsOf('edges');
    const unifiedEdges = await countsOf('edges_unified');

    expect(unifiedFacts).toEqual(legacyFacts);
    expect(unifiedEdges).toEqual(legacyEdges);
  });

  it('archives the edge that a merge turns into a self-loop, keeping its merge id', async () => {
    const { database } = await migratedLegacyDatabase({
      beforeMigration: async (legacyDatabase, legacyPeople) => {
        await legacyDatabase.run({
          sql: `INSERT INTO edges (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id)
            SELECT ?, ?, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id FROM edges WHERE from_entity_id = ? LIMIT 1`,
          params: [legacyPeople.anaCareerId, legacyPeople.anaClientId, legacyPeople.anaCareerId],
        });
      },
    });

    const archived = await database.all<{ merge_id: number }>({
      sql: 'SELECT merge_id FROM merged_edge_archive',
      params: [],
    });

    expect(archived).toHaveLength(1);
  });

  it('running the migration a second time changes nothing', async () => {
    const { database } = await migratedLegacyDatabase();
    const snapshotSql = [
      'SELECT COUNT(*) AS total FROM entity_redirects',
      'SELECT COUNT(*) AS total FROM entity_merge_candidates',
      'SELECT COUNT(*) AS total FROM entity_names',
      'SELECT COUNT(*) AS total FROM entities_unified',
      'SELECT COUNT(*) AS total FROM edges_unified',
      'SELECT COUNT(*) AS total FROM merged_edge_archive',
      'SELECT COUNT(*) AS total FROM entity_merge_moves',
    ];
    const snapshotOf = () => Promise.all(snapshotSql.map((sql) => database.all<{ total: number }>({ sql, params: [] })));
    const before = await snapshotOf();

    database.exec(UNIFIED_ENTITIES_MIGRATION_SQL);

    expect(await snapshotOf()).toEqual(before);
  });

  it('a new entity after the migration never takes a legacy id', async () => {
    const { database } = await migratedLegacyDatabase();
    const createdAt = '2026-12-23T00:00:00Z';

    database.exec(`INSERT INTO entities_unified (created_at) VALUES ('${createdAt}')`);
    const reusedLegacyIds = await database.all<{ id: number }>({
      sql: 'SELECT id FROM entities_unified WHERE created_at = ? AND id <= (SELECT MAX(id) FROM entities)',
      params: [createdAt],
    });

    expect(reusedLegacyIds).toEqual([]);
  });
});

type MoveRow = { moved_table: string; action: string };

async function movesOf({ database, fromEntityId }: { database: NodeSqliteDatabase; fromEntityId: number }): Promise<MoveRow[]> {
  return database.all<MoveRow>({
    sql: 'SELECT moved_table, action FROM entity_merge_moves WHERE from_entity_id = ? ORDER BY moved_table, moved_row_id',
    params: [fromEntityId],
  });
}

describe('unified entities merge ledger', () => {
  it('records the merged entity row and its name as moves of the merge', async () => {
    const { database, people } = await migratedLegacyDatabase();

    expect(await movesOf({ database, fromEntityId: people.anaClientId })).toEqual(
      expect.arrayContaining([
        { moved_table: 'entities', action: 'removed' },
        { moved_table: 'entity_names', action: 'repointed' },
        { moved_table: 'facts', action: 'repointed' },
      ]),
    );
  });

  it('records a name that collides with the survivor in the same box as removed', async () => {
    const { database, people } = await migratedLegacyDatabase({
      beforeMigration: async (legacyDatabase, legacyPeople) => {
        await legacyDatabase.run({
          sql: 'INSERT INTO identity_links (entity_a_id, entity_b_id, confirmed_at) VALUES (?, ?, ?)',
          params: [legacyPeople.carlosCareerId, legacyPeople.carlosLowerCareerId, '2026-01-01'],
        });
      },
    });

    expect(await movesOf({ database, fromEntityId: people.carlosLowerCareerId })).toContainEqual({
      moved_table: 'entity_names',
      action: 'removed',
    });
  });

  it('keeps the creation date of each merge', async () => {
    const { database, people } = await migratedLegacyDatabase();

    const row = await database.first<{ created_at: string }>({
      sql: 'SELECT created_at FROM entity_redirects WHERE from_entity_id = ?',
      params: [people.anaClientId],
    });

    expect(row?.created_at).toEqual(expect.any(String));
  });

  it('gives the same result when it runs against legacy_ copies of the tables', async () => {
    const live = await migratedLegacyDatabase();
    const copy = new NodeSqliteDatabase({
      migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
    });
    await seedTwoBoxPeople({ database: copy });
    const copyNames: LegacyTableNames = Object.fromEntries(
      Object.entries(LIVE_LEGACY_TABLE_NAMES).map(([key, table]) => [key, `legacy_${table}`]),
    ) as LegacyTableNames;
    copy.exec(
      Object.values(LIVE_LEGACY_TABLE_NAMES)
        .map((table) => `CREATE TABLE legacy_${table} AS SELECT * FROM ${table};`)
        .join('\n'),
    );
    copy.exec(unifiedEntitiesMigrationSql({ legacy: copyNames }));

    const countsOf = (database: NodeSqliteDatabase) =>
      Promise.all(
        ['entity_redirects', 'entity_merge_moves', 'entity_names'].map((table) =>
          database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] }),
        ),
      );

    expect(await countsOf(copy)).toEqual(await countsOf(live.database));
  });
});
