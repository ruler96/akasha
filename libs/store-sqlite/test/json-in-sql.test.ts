import { jsonInSql } from '../src/json-in-sql';
import { describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from './node-sqlite-database';

const ITEM_IDS = ['a', 'b', 'c'];

async function matchingIdsOf({ values }: { values: string[] }): Promise<string[]> {
  const database = new NodeSqliteDatabase({ migrations: [] });
  database.exec(`CREATE TABLE items (id TEXT); INSERT INTO items (id) VALUES ${ITEM_IDS.map((id) => `('${id}')`).join(', ')};`);
  const condition = jsonInSql({ column: 'id', values });
  const rows = await database.all<{ id: string }>({
    sql: `SELECT id FROM items WHERE ${condition.sql} ORDER BY id`,
    params: condition.params,
  });
  return rows.map((row) => row.id);
}

describe('jsonInSql', () => {
  it('compares the column with the values as one JSON array parameter', () => {
    expect(jsonInSql({ column: 's.id', values: ['a', 'b'] })).toEqual({
      sql: 's.id IN (SELECT value FROM json_each(?))',
      params: ['["a","b"]'],
    });
  });

  it('selects the rows whose column is one of the values', async () => {
    expect(await matchingIdsOf({ values: ['a', 'c'] })).toEqual(['a', 'c']);
  });

  it('selects no rows for an empty list', async () => {
    expect(await matchingIdsOf({ values: [] })).toEqual([]);
  });
});
