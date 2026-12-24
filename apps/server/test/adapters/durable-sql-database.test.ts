import { describe, expect, it } from 'vitest';
import { createDurableDatabase } from '../../src/adapters/durable-sql-database';
import { withBrain } from '../brain';
import { createOwner } from '../owners';

function insertEntity({ id }: { id: number }): { sql: string; params: number[] } {
  return { sql: "INSERT INTO entities_unified (id, created_at) VALUES (?, '2026-12-01T00:00:00.000Z')", params: [id] };
}

describe('Durable Object adapter of the SQL database port', () => {
  it('all returns every row, first returns the first row or null and run executes one statement', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await database.run(insertEntity({ id: 1 }));
        await database.run(insertEntity({ id: 2 }));
        return {
          all: await database.all({ sql: 'SELECT id FROM entities_unified ORDER BY id', params: [] }),
          found: await database.first({ sql: 'SELECT id FROM entities_unified WHERE id = ?', params: [1] }),
          missing: await database.first({ sql: 'SELECT id FROM entities_unified WHERE id = ?', params: [99] }),
        };
      },
    });
    expect(result.all).toEqual([{ id: 1 }, { id: 2 }]);
    expect(result.found).toEqual({ id: 1 });
    expect(result.missing).toBeNull();
  });

  it('transaction applies every statement or none', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await database.run(insertEntity({ id: 1 }));
        const failing = database.transaction([insertEntity({ id: 2 }), insertEntity({ id: 1 })]);
        const failed = await failing.then(
          () => false,
          () => true,
        );
        return { failed, rows: await database.all({ sql: 'SELECT id FROM entities_unified ORDER BY id', params: [] }) };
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
        await database.run(insertEntity({ id: 1 }));
        const failures = [
          database.run(insertEntity({ id: 1 })),
          database.all({ sql: 'SELECT * FROM table_that_does_not_exist', params: [] }),
          database.first({ sql: 'SELEC nothing', params: [] }),
          database.transaction([insertEntity({ id: 2 }), insertEntity({ id: 2 })]),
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
