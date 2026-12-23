import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { d1SqlDatabaseOf } from '../../src/adapters/d1-sql-database';

const ONE_ROW_SQL = "SELECT 'x' AS value WHERE 1 = ?";

describe('d1SqlDatabaseOf', () => {
  it('returns the rows of a query, and null for a first row that does not exist', async () => {
    const database = d1SqlDatabaseOf({ directory: env.DIRECTORY });
    expect(await database.all<{ value: string }>({ sql: ONE_ROW_SQL, params: [1] })).toEqual([{ value: 'x' }]);
    expect(await database.first<{ value: string }>({ sql: ONE_ROW_SQL, params: [0] })).toBeNull();
  });

  it('sends the statements of a transaction as one batch', async () => {
    const database = d1SqlDatabaseOf({ directory: env.DIRECTORY });
    const batch = vi.spyOn(env.DIRECTORY, 'batch');
    await database.transaction([
      { sql: ONE_ROW_SQL, params: [1] },
      { sql: ONE_ROW_SQL, params: [1] },
    ]);
    expect(batch).toHaveBeenCalledOnce();
    batch.mockRestore();
  });

  it('lets a directory failure reach the caller instead of an empty result', async () => {
    const database = d1SqlDatabaseOf({ directory: env.DIRECTORY });
    const failingPrepare = vi.spyOn(env.DIRECTORY, 'prepare').mockImplementation(() => {
      throw new Error('D1_ERROR: unavailable');
    });
    await expect(database.first({ sql: ONE_ROW_SQL, params: [1] })).rejects.toThrow('D1_ERROR: unavailable');
    failingPrepare.mockRestore();
  });
});
