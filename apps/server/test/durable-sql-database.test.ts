import { describe, expect, it } from 'vitest';
import { withBrain } from './brain';
import { createOwner } from './owners';

const INSERT_ENTITY = 'INSERT INTO entities (id, canonical_name, kind, domain, sensitivity) VALUES (?, ?, ?, ?, ?)';

describe('Durable Object adapter of the SQL database port', () => {
  it('all returns every row, first returns the first row or null and run executes one statement', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await database.run({ sql: INSERT_ENTITY, params: [1, 'Carla Mendes', 'person', 'legal', 'secret'] });
        await database.run({ sql: INSERT_ENTITY, params: [2, 'Rafael Lima', 'person', 'work', 'personal'] });
        return {
          all: await database.all({ sql: 'SELECT canonical_name FROM entities ORDER BY id', params: [] }),
          found: await database.first({ sql: 'SELECT id FROM entities WHERE canonical_name = ?', params: ['Carla Mendes'] }),
          missing: await database.first({ sql: 'SELECT id FROM entities WHERE canonical_name = ?', params: ['Nobody'] }),
        };
      },
    });
    expect(result.all).toEqual([{ canonical_name: 'Carla Mendes' }, { canonical_name: 'Rafael Lima' }]);
    expect(result.found).toEqual({ id: 1 });
    expect(result.missing).toBeNull();
  });

  it('transaction applies every statement or none', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await database.run({ sql: INSERT_ENTITY, params: [1, 'Existing', 'person', 'work', 'personal'] });
        const failing = database.transaction([
          { sql: INSERT_ENTITY, params: [2, 'Rolled back', 'person', 'work', 'personal'] },
          { sql: INSERT_ENTITY, params: [1, 'Duplicate', 'person', 'work', 'personal'] },
        ]);
        const failed = await failing.then(
          () => false,
          () => true,
        );
        return { failed, rows: await database.all({ sql: 'SELECT id FROM entities ORDER BY id', params: [] }) };
      },
    });
    expect(result.failed).toBe(true);
    expect(result.rows).toEqual([{ id: 1 }]);
  });
});
