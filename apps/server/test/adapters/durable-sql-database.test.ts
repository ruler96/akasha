import { describe, expect, it } from 'vitest';
import { createDurableDatabase } from '../../src/adapters/durable-sql-database';
import { withBrain } from '../brain';
import { createOwner } from '../owners';

const INSERT_ENTITY =
  "INSERT INTO entities (id, canonical_name, kind, domain, sensitivity, box_id, origin_source_id) VALUES (?, ?, ?, ?, ?, (SELECT id FROM boxes WHERE slug = ? || '-' || ?), ?)";

describe('Durable Object adapter of the SQL database port', () => {
  it('all returns every row, first returns the first row or null and run executes one statement', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await database.run({ sql: INSERT_ENTITY, params: [1, 'Carla Mendes', 'person', 'legal', 'secret', 'legal', 'secret', 'origin'] });
        await database.run({ sql: INSERT_ENTITY, params: [2, 'Rafael Lima', 'person', 'work', 'personal', 'work', 'personal', 'origin'] });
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
        await database.run({ sql: INSERT_ENTITY, params: [1, 'Existing', 'person', 'work', 'personal', 'work', 'personal', 'origin'] });
        const failing = database.transaction([
          { sql: INSERT_ENTITY, params: [2, 'Rolled back', 'person', 'work', 'personal', 'work', 'personal', 'origin'] },
          { sql: INSERT_ENTITY, params: [1, 'Duplicate', 'person', 'work', 'personal', 'work', 'personal', 'origin'] },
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

  it('turns every storage failure into one generic error without the raw message', async () => {
    const owner = await createOwner();
    const messages = await withBrain({
      owner,
      work: async (_database, storage) => {
        const database = createDurableDatabase({ storage, exposeCause: () => false });
        await database.run({ sql: INSERT_ENTITY, params: [1, 'Existing', 'person', 'work', 'personal', 'work', 'personal', 'origin'] });
        const failures = [
          database.run({ sql: INSERT_ENTITY, params: [1, 'Duplicate', 'person', 'work', 'personal', 'work', 'personal', 'origin'] }),
          database.all({ sql: 'SELECT * FROM table_that_does_not_exist', params: [] }),
          database.first({ sql: 'SELEC nothing', params: [] }),
          database.transaction([
            { sql: INSERT_ENTITY, params: [2, 'Existing', 'person', 'work', 'personal', 'work', 'personal', 'origin'] },
            { sql: INSERT_ENTITY, params: [2, 'Existing', 'person', 'work', 'personal', 'work', 'personal', 'origin'] },
          ]),
        ];
        return Promise.all(
          failures.map((failure) =>
            failure.then(
              () => 'no failure',
              (error: Error) => error.message,
            ),
          ),
        );
      },
    });
    expect(messages).toEqual(['Storage error', 'Storage error', 'Storage error', 'Storage error']);
  });

  it('names the SQL cause in the error when the test environment exposes it', async () => {
    const owner = await createOwner();
    const message = await withBrain({
      owner,
      work: async (_database, storage) => {
        const database = createDurableDatabase({ storage, exposeCause: () => true });
        return database.all({ sql: 'SELECT * FROM table_that_does_not_exist', params: [] }).then(
          () => 'no failure',
          (error: Error) => error.message,
        );
      },
    });
    expect(message).toMatch(/^Storage error: .*no such table/);
  });
});
