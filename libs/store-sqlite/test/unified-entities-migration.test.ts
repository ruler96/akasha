import { describe, expect, it } from 'vitest';
import {
  LIVE_LEGACY_TABLE_NAMES,
  unifiedEntitiesMigrationSql,
  UNIFIED_ENTITIES_MIGRATION_SQL,
} from '../src/unified-entities-migration-schema';
import type { LegacyTableNames } from '../src/types/unified-entities-migration-schema.types';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { NodeSqliteDatabase } from './node-sqlite-database';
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
    const { database } = await migratedLegacyDatabase();

    const rows = await entityRows({ database, name: 'Ana Souza' });

    expect(rows.map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });

  it('seeds a single-token name in two boxes', async () => {
    const { database } = await migratedLegacyDatabase();

    expect((await entityRows({ database, name: 'João' })).map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });

  it('seeds two entities of one normalized name inside one box, and one in the other box', async () => {
    const { database } = await migratedLegacyDatabase();

    const rows = await entityRows({ database, name: 'Carlos Lima' });

    expect(rows.map((row) => row.slug)).toEqual(['career', 'career', 'client-alpha']);
  });

  it('seeds a company with the same name in two boxes, with its kind set to company', async () => {
    const { database } = await migratedLegacyDatabase();

    const rows = await entityRows({ database, name: 'Acme Ltda' });

    expect(rows.map((row) => row.kind)).toEqual(['company', 'company']);
  });

  it('seeds an alias in one box that names an entity of the other box', async () => {
    const { database } = await migratedLegacyDatabase();

    const aliasRows = await database.all<{ slug: string }>({
      sql: `SELECT b.slug AS slug FROM entity_aliases a JOIN boxes b ON b.id = a.box_id JOIN entities e ON e.id = a.entity_id
        WHERE a.normalized_alias = 'bia souza' AND e.canonical_name = 'Beatriz Souza'`,
      params: [],
    });

    expect(aliasRows.map((row) => row.slug)).toEqual(['client-alpha']);
  });

  it('seeds an edge in each box, tagged with that box', async () => {
    const { database } = await migratedLegacyDatabase();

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

const COPY_NAMES: LegacyTableNames = {
  entities: 'legacy_entities',
  entityAliases: 'legacy_entity_aliases',
  evidence: 'legacy_evidence',
  facts: 'legacy_facts',
  commitments: 'legacy_commitments',
  edges: 'legacy_edges',
  edgeOrigins: 'legacy_edge_origins',
  identityLinks: 'legacy_identity_links',
  sources: 'legacy_sources',
  entityAliasId: 'id',
};

async function migratedCopyDatabase({
  beforeMigration,
}: { beforeMigration?: (database: NodeSqliteDatabase, people: TwoBoxPeople) => Promise<void> } = {}) {
  const database = new NodeSqliteDatabase({
    migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
  });
  const people = await seedTwoBoxPeople({ database });
  await beforeMigration?.(database, people);
  const copies = Object.entries(LIVE_LEGACY_TABLE_NAMES)
    .filter(([key]) => key !== 'entityAliasId')
    .map(([key, table]) => {
      const source = key === 'entityAliases' ? 'rowid AS id, *' : '*';
      return `CREATE TABLE ${COPY_NAMES[key as keyof LegacyTableNames]} AS SELECT ${source} FROM ${table};`;
    });
  database.exec(copies.join('\n'));
  database.exec(unifiedEntitiesMigrationSql({ legacy: COPY_NAMES }));
  return { database, people };
}

const COUNTED_TABLES = ['entity_redirects', 'entity_merge_moves', 'entity_names', 'entity_aliases_unified'];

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
});

describe('unified entities merge ledger per column and copies', () => {
  it('records a fact with both ends merged once per column, so unmerge can reverse each end', async () => {
    const { database, people } = await migratedLegacyDatabase({
      beforeMigration: async (legacyDatabase, legacyPeople) => {
        await legacyDatabase.run({
          sql: 'INSERT INTO identity_links (entity_a_id, entity_b_id, confirmed_at) VALUES (?, ?, ?)',
          params: [legacyPeople.joaoCareerId, legacyPeople.joaoClientId, '2026-01-01'],
        });
        await legacyDatabase.run({
          sql: `INSERT INTO facts (subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id)
            SELECT ?, predicate, object_text, ?, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id
            FROM facts WHERE subject_entity_id = ? LIMIT 1`,
          params: [legacyPeople.anaClientId, legacyPeople.joaoClientId, legacyPeople.anaClientId],
        });
      },
    });
    const newFact = await database.first<{ id: number }>({ sql: 'SELECT MAX(id) AS id FROM facts', params: [] });
    if (newFact === null) throw new Error('No fact seeded');

    const moves = await database.all<{ moved_column: string; from_entity_id: number }>({
      sql: `SELECT moved_column, from_entity_id FROM entity_merge_moves WHERE moved_table = 'facts' AND moved_row_id = ? ORDER BY moved_column`,
      params: [newFact.id],
    });

    expect(moves).toEqual([
      { moved_column: 'object_entity_id', from_entity_id: people.joaoClientId },
      { moved_column: 'subject_entity_id', from_entity_id: people.anaClientId },
    ]);
  });

  it('keeps the same alias ids in a copy, whatever order the aliases were inserted in', async () => {
    const seedOutOfOrder = async (database: NodeSqliteDatabase) => {
      await database.run({
        sql: `INSERT INTO entity_aliases (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
          SELECT 'zeta ana', 'Zeta Ana', entity_id, origin_source_id, domain, sensitivity, box_id FROM entity_aliases LIMIT 1`,
        params: [],
      });
      await database.run({
        sql: `INSERT INTO entity_aliases (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
          SELECT 'alpha ana', 'Alpha Ana', entity_id, origin_source_id, domain, sensitivity, box_id FROM entity_aliases LIMIT 1`,
        params: [],
      });
    };
    const live = await migratedLegacyDatabase({ beforeMigration: async (database) => seedOutOfOrder(database) });
    const copy = await migratedCopyDatabase({ beforeMigration: async (database) => seedOutOfOrder(database) });
    const aliasIdsOf = (database: NodeSqliteDatabase) =>
      database.all<{ id: number; normalized_alias: string }>({
        sql: 'SELECT id, normalized_alias FROM entity_aliases_unified ORDER BY id',
        params: [],
      });

    expect(await aliasIdsOf(copy.database)).toEqual(await aliasIdsOf(live.database));
  });

  it('gives the same counts in a copy as in the live run', async () => {
    const live = await migratedLegacyDatabase();
    const copy = await migratedCopyDatabase();
    const countsOf = (database: NodeSqliteDatabase) =>
      Promise.all(
        COUNTED_TABLES.map((table) => database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] })),
      );

    expect(await countsOf(copy.database)).toEqual(await countsOf(live.database));
  });
});

describe('unified entities migration atomicity', () => {
  it('leaves no row in the new tables when it fails halfway, and keeps the legacy rows', async () => {
    const database = new NodeSqliteDatabase({
      migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
    });
    await seedTwoBoxPeople({ database });
    const legacyEntitiesBefore = await database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM entities', params: [] });
    const brokenLegacy: LegacyTableNames = { ...LIVE_LEGACY_TABLE_NAMES, commitments: 'missing_commitments' };

    database.exec('BEGIN');
    expect(() => database.exec(unifiedEntitiesMigrationSql({ legacy: brokenLegacy }))).toThrow('no such table: missing_commitments');
    database.exec('ROLLBACK');

    const newTableNames = [
      'entities_unified',
      'entity_names',
      'entity_aliases_unified',
      'entity_redirects',
      'entity_merge_moves',
      'facts_unified',
      'commitments_unified',
      'evidence_unified',
      'edges_unified',
      'edge_origins_unified',
    ];
    const existingTables = await database.all<{ name: string }>({
      sql: `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${newTableNames.map(() => '?').join(', ')})`,
      params: newTableNames,
    });
    const rowCounts = await Promise.all(
      existingTables.map(({ name }) => database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${name}`, params: [] })),
    );
    const legacyEntitiesAfter = await database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM entities', params: [] });

    expect(rowCounts).toEqual(existingTables.map(() => ({ total: 0 })));
    expect(legacyEntitiesAfter).toEqual(legacyEntitiesBefore);
  });
});

describe('legacy origins that cross boxes', () => {
  it('regroups them into the source box and leaves none across boxes after the full chain', async () => {
    const CLIENT_SOURCE_ID = 'source-client-alpha-Ana Souza';
    const CAREER_SOURCE_ID = 'source-career-Ana Souza';
    const CAREER_EVIDENCE = 'Ana trabalha na Brisa';
    const CLIENT_EVIDENCE = 'Bruno mora em Recife';
    const { database } = await migratedLegacyDatabase({
      beforeMigration: async (legacyDatabase) => {
        const fixtureWindows: [string, string][] = [
          [CAREER_SOURCE_ID, 'a'.repeat(64)],
          [CLIENT_SOURCE_ID, 'b'.repeat(64)],
        ];
        for (const [sourceId, windowSha256] of fixtureWindows) {
          await legacyDatabase.run({
            sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
              VALUES (?, 0, ?, 'conversation', 0, 'full', 'model', 'v1', '2026-12-01T10:00:00.000Z')`,
            params: [sourceId, windowSha256],
          });
        }
        const careerEdge = await legacyDatabase.first<{ id: number }>({
          sql: "SELECT e.id AS id FROM edges e JOIN boxes b ON b.id = e.box_id WHERE b.slug = 'career'",
          params: [],
        });
        if (careerEdge === null) throw new Error('Career edge not seeded');
        await legacyDatabase.run({
          sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
            VALUES (?, 0, ?, 'conversation', 0, 'full', 'model', 'v1', '2026-12-01T10:00:00.000Z')`,
          params: [CLIENT_SOURCE_ID, 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'],
        });
        await legacyDatabase.run({
          sql: 'INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)',
          params: [careerEdge.id, CLIENT_SOURCE_ID, 'f'.repeat(64)],
        });
        await legacyDatabase.run({ sql: 'UPDATE edges SET evidence = ? WHERE id = ?', params: [CAREER_EVIDENCE, careerEdge.id] });
        await legacyDatabase.run({
          sql: 'INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)',
          params: [careerEdge.id, CAREER_SOURCE_ID, 'a'.repeat(64)],
        });
        const clientEdge = await legacyDatabase.first<{ id: number }>({
          sql: "SELECT e.id AS id FROM edges e JOIN boxes b ON b.id = e.box_id WHERE b.slug = 'client-alpha'",
          params: [],
        });
        if (clientEdge === null) throw new Error('Client edge not seeded');
        await legacyDatabase.run({
          sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
            VALUES (?, 0, ?, 'conversation', 0, 'full', 'model', 'v1', '2026-12-01T10:00:00.000Z')`,
          params: [CAREER_SOURCE_ID, 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'],
        });
        await legacyDatabase.run({
          sql: 'INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)',
          params: [clientEdge.id, CAREER_SOURCE_ID, 'e'.repeat(64)],
        });
        await legacyDatabase.run({ sql: 'UPDATE edges SET evidence = ? WHERE id = ?', params: [CLIENT_EVIDENCE, clientEdge.id] });
        await legacyDatabase.run({
          sql: 'INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)',
          params: [clientEdge.id, CLIENT_SOURCE_ID, 'b'.repeat(64)],
        });
      },
    });
    SCHEMA_MIGRATIONS.slice(SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL) + 1).forEach((migration) => database.exec(migration));

    const clientOrigins = await database.all<{ slug: string }>({
      sql: `SELECT b.slug AS slug FROM edge_origins_unified o JOIN edges_unified e ON e.id = o.edge_id JOIN boxes b ON b.id = e.box_id
        WHERE o.source_id = ?`,
      params: [CLIENT_SOURCE_ID],
    });
    expect(clientOrigins).toEqual([{ slug: 'client-alpha' }, { slug: 'client-alpha' }]);
    const careerOrigins = await database.all<{ slug: string }>({
      sql: `SELECT b.slug AS slug FROM edge_origins_unified o JOIN edges_unified e ON e.id = o.edge_id JOIN boxes b ON b.id = e.box_id
        WHERE o.source_id = ?`,
      params: [CAREER_SOURCE_ID],
    });
    expect(careerOrigins).toEqual([{ slug: 'career' }, { slug: 'career' }]);
    const careerEvidenceBoxes = await database.all<{ slug: string }>({
      sql: 'SELECT b.slug AS slug FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.evidence = ?',
      params: [CAREER_EVIDENCE],
    });
    expect(careerEvidenceBoxes).toEqual([{ slug: 'career' }]);
    const clientEvidenceBoxes = await database.all<{ slug: string }>({
      sql: 'SELECT b.slug AS slug FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.evidence = ?',
      params: [CLIENT_EVIDENCE],
    });
    expect(clientEvidenceBoxes).toEqual([{ slug: 'client-alpha' }]);
    const copies = await database.all({
      sql: 'SELECT b.slug AS slug, e.status AS status, e.review_origin AS reviewOrigin, e.confidence AS confidence FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.evidence IS NULL ORDER BY b.slug',
      params: [],
    });
    expect(copies).toEqual([
      { slug: 'career', status: 'proposed', reviewOrigin: 'owner', confidence: null },
      { slug: 'client-alpha', status: 'proposed', reviewOrigin: 'owner', confidence: null },
    ]);
  });
});
