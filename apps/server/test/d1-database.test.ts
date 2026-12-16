import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createD1Database } from '../src/d1-database';

const database = createD1Database({ database: env.DATABASE });

describe('D1 adapter of the SQL database port', () => {
  it('all returns every row of the statement', async () => {
    const rows = await database.all<{ canonical_name: string }>({
      sql: 'SELECT canonical_name FROM entities WHERE domain = ? ORDER BY id',
      params: ['legal'],
    });
    expect(rows).toEqual([{ canonical_name: 'Carla Mendes' }]);
  });

  it('first returns the first row or null', async () => {
    const found = await database.first<{ id: number }>({
      sql: 'SELECT id FROM entities WHERE canonical_name = ?',
      params: ['Carla Mendes'],
    });
    const missing = await database.first({ sql: 'SELECT id FROM entities WHERE canonical_name = ?', params: ['Nobody'] });
    expect(found).toEqual({ id: 3 });
    expect(missing).toBeNull();
  });

  it('run executes a single statement', async () => {
    await database.run({ sql: 'DELETE FROM commitments WHERE id = ?', params: [1] });
    const remaining = await database.first({ sql: 'SELECT COUNT(*) AS total FROM commitments', params: [] });
    expect(remaining).toEqual({ total: 2 });
  });

  it('transaction applies every statement or none', async () => {
    const statements = [
      { sql: 'DELETE FROM commitments WHERE id = ?', params: [1] },
      {
        sql: 'INSERT INTO entities (id, canonical_name, kind, domain, sensitivity) VALUES (?, ?, ?, ?, ?)',
        params: [1, 'Duplicate', 'person', 'work', 'personal'],
      },
    ];
    await expect(database.transaction(statements)).rejects.toThrow();
    const commitments = await database.first({ sql: 'SELECT COUNT(*) AS total FROM commitments', params: [] });
    expect(commitments).toEqual({ total: 3 });
  });
});
