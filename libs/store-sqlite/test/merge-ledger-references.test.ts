import { beforeEach, describe, expect, it } from 'vitest';
import { JSON_REFERENCE_KINDS, MovedTable } from '@akasha/core';
import type { SqlDatabase } from '../src/sql-database-port';
import { NodeSqliteDatabase } from './node-sqlite-database';

const TABLE_OF: Record<MovedTable, string> = {
  [MovedTable.Entities]: 'entities_unified',
  [MovedTable.EntityNames]: 'entity_names',
  [MovedTable.EntityAliases]: 'entity_aliases_unified',
  [MovedTable.Evidence]: 'evidence_unified',
  [MovedTable.Facts]: 'facts_unified',
  [MovedTable.Commitments]: 'commitments_unified',
  [MovedTable.Edges]: 'edges_unified',
  [MovedTable.EdgeOrigins]: 'edge_origins_unified',
  [MovedTable.EntityRedirects]: 'entity_redirects',
};

const OWN_ID_COLUMN = 'id';

let database: SqlDatabase;

beforeEach(() => {
  database = new NodeSqliteDatabase();
});

describe('merge ledger id references', () => {
  it('maps every integer id column of a moved table in before_json, so a new column cannot go stale silently', async () => {
    const unmapped = await Object.values(MovedTable).reduce<Promise<string[]>>(async (previous, table) => {
      const found = await previous;
      const columns = await database.all<{ name: string; type: string }>({
        sql: `PRAGMA table_info(${TABLE_OF[table]})`,
        params: [],
      });
      const idColumns = columns.filter(
        ({ name, type }) => type === 'INTEGER' && (name === OWN_ID_COLUMN || name.endsWith('_id') || name === 'superseded_by'),
      );
      const missing = idColumns
        .filter(({ name }) => name !== OWN_ID_COLUMN && JSON_REFERENCE_KINDS[name] === undefined)
        .map(({ name }) => `${table}.${name}`);
      return [...found, ...missing];
    }, Promise.resolve([]));
    expect(unmapped).toEqual([]);
  });
});
