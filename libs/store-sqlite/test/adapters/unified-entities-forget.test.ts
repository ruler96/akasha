import { describe, expect, it } from 'vitest';
import { LEGACY_TABLES_DROP_SQL } from '../../src/adapters/legacy-tables-drop-schema';
import {
  RESTORE_BUFFER_IDENTITY_SQL,
  RESTORE_BUFFER_RECORD_IDENTITY_SQL,
  RESTORE_BUFFER_SCHEMA_SQL,
  RESTORE_SESSION_REFUSED_SQL,
} from '../../src/adapters/restore-schema';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';
import { unifiedEntitiesMigrationSql } from '../../src/adapters/unified-entities-migration-schema';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { forgetSourceStatements } from '../../src/adapters/graph-statements';
import { seedTwoBoxPeople, type TwoBoxPeople } from './unified-entities-fixture';

const OLD_MODEL_TABLES = [
  'entities',
  'entity_aliases',
  'facts',
  'edges',
  'edge_origins',
  'commitments',
  'evidence',
  'identity_links',
] as const;

const UNIFIED_MODEL_TABLES = [
  'entities_unified',
  'entity_names',
  'entity_aliases_unified',
  'facts_unified',
  'edges_unified',
  'edge_origins_unified',
  'commitments_unified',
  'evidence_unified',
  'entity_redirects',
  'entity_merge_candidates',
  'merged_edge_archive',
] as const;

async function migratedDatabase(): Promise<{ database: NodeSqliteDatabase; people: TwoBoxPeople }> {
  const database = new NodeSqliteDatabase({
    migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(unifiedEntitiesMigrationSql())),
  });
  const people = await seedTwoBoxPeople({ database });
  database.exec(unifiedEntitiesMigrationSql());
  database.exec(RESTORE_BUFFER_SCHEMA_SQL);
  database.exec(RESTORE_BUFFER_IDENTITY_SQL);
  database.exec(RESTORE_BUFFER_RECORD_IDENTITY_SQL);
  database.exec(RESTORE_SESSION_REFUSED_SQL);
  database.exec(LEGACY_TABLES_DROP_SQL);
  return { database, people };
}

async function countOf({ database, table }: { database: NodeSqliteDatabase; table: string }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] });
  if (row === null) throw new Error(`no count for ${table}`);
  return row.total;
}

async function sourceIdsOf({ database }: { database: NodeSqliteDatabase }): Promise<string[]> {
  return (await database.all<{ id: string }>({ sql: 'SELECT id FROM sources ORDER BY id', params: [] })).map((row) => row.id);
}

describe('forget over migrated data', () => {
  it('leaves no row in the unified model after every source is forgotten', async () => {
    const { database } = await migratedDatabase();

    for (const sourceId of await sourceIdsOf({ database })) {
      await database.transaction(forgetSourceStatements({ sourceId }));
    }

    const remaining: Record<string, number> = {};
    for (const table of UNIFIED_MODEL_TABLES) {
      remaining[table] = await countOf({ database, table });
    }
    expect(remaining).toEqual(Object.fromEntries(UNIFIED_MODEL_TABLES.map((table) => [table, 0])));
  });

  it('removes the rows of one forgotten source and keeps the other box of the same person', async () => {
    const { database } = await migratedDatabase();
    const anaCareerSource = await database.first<{ sourceId: string }>({
      sql: `SELECT n.origin_source_id AS sourceId FROM entity_names n JOIN boxes b ON b.id = n.box_id
        WHERE n.name = 'Ana Souza' AND b.slug = 'career'`,
      params: [],
    });
    if (anaCareerSource === null) throw new Error('Ana has no career source');

    await database.transaction(forgetSourceStatements({ sourceId: anaCareerSource.sourceId }));

    const clientNames = await database.all<{ slug: string }>({
      sql: `SELECT b.slug AS slug FROM entity_names n JOIN boxes b ON b.id = n.box_id
        WHERE n.normalized_name = 'ana souza' ORDER BY b.slug`,
      params: [],
    });
    expect(clientNames.map((row) => row.slug)).toEqual(['client-alpha']);
    const sourceRows = await database.first<{ total: number }>({
      sql: `SELECT COUNT(*) AS total FROM entity_names WHERE origin_source_id = ?`,
      params: [anaCareerSource.sourceId],
    });
    expect(sourceRows).toEqual({ total: 0 });
  });
});
