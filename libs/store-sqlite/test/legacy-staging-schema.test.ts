import { describe, expect, it } from 'vitest';
import { LEGACY_STAGING_SCHEMA_SQL } from '../src/legacy-staging-schema';
import { LEGACY_STAGING_TABLE_NAMES } from '../src/restore-legacy-tables';
import { LIVE_LEGACY_TABLE_NAMES, UNIFIED_ENTITIES_MIGRATION_SQL } from '../src/unified-entities-migration-schema';
import type { LegacyTableNames } from '../src/types/unified-entities-migration-schema.types';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { NodeSqliteDatabase } from './node-sqlite-database';

type ColumnShape = { name: string; type: string };

const COLUMNS_KEYS: (keyof LegacyTableNames)[] = [
  'entities',
  'entityAliases',
  'evidence',
  'facts',
  'commitments',
  'edges',
  'edgeOrigins',
  'identityLinks',
];

async function columnsOf({ database, table }: { database: NodeSqliteDatabase; table: string }): Promise<ColumnShape[]> {
  return database.all<ColumnShape>({ sql: `SELECT name, type FROM pragma_table_info('${table}')`, params: [] });
}

describe('legacy staging schema', () => {
  it('matches the live legacy tables of the chain before the unified migration, column for column', async () => {
    const database = new NodeSqliteDatabase({
      migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
    });
    database.exec(LEGACY_STAGING_SCHEMA_SQL);

    const drift = await COLUMNS_KEYS.reduce<Promise<Record<string, { live: ColumnShape[]; staged: ColumnShape[] }>>>(
      async (previous, key) => {
        const collected = await previous;
        const live = await columnsOf({ database, table: LIVE_LEGACY_TABLE_NAMES[key] });
        const staged = await columnsOf({ database, table: LEGACY_STAGING_TABLE_NAMES[key] });
        return { ...collected, [key]: { live: key === 'entityAliases' ? [{ name: 'id', type: 'INTEGER' }, ...live] : live, staged } };
      },
      Promise.resolve({}),
    );

    expect(
      Object.fromEntries(Object.entries(drift).filter(([, shapes]) => JSON.stringify(shapes.live) !== JSON.stringify(shapes.staged))),
    ).toEqual({});
  });
});
