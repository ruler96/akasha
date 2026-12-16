import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { BRAIN_MIGRATIONS, applyBrainSchema } from '../src/brain-schema';
import { withBrain } from './brain';
import { createOwner } from './owners';

const INITIAL_VERSION = BRAIN_MIGRATIONS.length;
const EXTRA_TABLE_MIGRATION = 'CREATE TABLE IF NOT EXISTS later_feature (id INTEGER PRIMARY KEY)';

type Row = Record<string, unknown>;

async function schemaVersionOf({ storage }: { storage: DurableObjectStorage }): Promise<number> {
  return storage.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version;
}

describe('brain schema inside the Durable Object', () => {
  it('a fresh brain wakes at the latest version with the graph tables and the full-text index', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database, storage) => ({
        version: await schemaVersionOf({ storage }),
        tables: await database.all<Row>({
          sql: "SELECT name FROM sqlite_master WHERE name IN ('sources', 'search_index', 'read_audit')",
          params: [],
        }),
      }),
    });
    expect(result.version).toBe(INITIAL_VERSION);
    expect(result.tables.map((table) => table.name).sort()).toEqual(['read_audit', 'search_index', 'sources']);
  });

  it('the full-text index answers a match query', async () => {
    const owner = await createOwner();
    const rows = await withBrain({
      owner,
      work: async (database) => {
        await database.run({
          sql: 'INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)',
          params: ['Lisbon trip in March', 'fact', '1', 'source', 'home', 'personal'],
        });
        return database.all<Row>({ sql: 'SELECT text FROM search_index WHERE search_index MATCH ?', params: ['lisbon'] });
      },
    });
    expect(rows).toEqual([{ text: 'Lisbon trip in March' }]);
  });

  it('applying the same list again changes nothing and a longer list applies only the new version', async () => {
    const owner = await createOwner();
    const versions = await withBrain({
      owner,
      work: async (_database, storage) => {
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
        const unchanged = await schemaVersionOf({ storage });
        applyBrainSchema({ storage, migrations: [...BRAIN_MIGRATIONS, EXTRA_TABLE_MIGRATION] });
        return { unchanged, appended: await schemaVersionOf({ storage }) };
      },
    });
    expect(versions).toEqual({ unchanged: INITIAL_VERSION, appended: INITIAL_VERSION + 1 });
  });

  it('every owner has a separate object: a row written in one brain is absent from another', async () => {
    const first = await createOwner();
    const second = await createOwner();
    await withBrain({
      owner: first,
      work: (database) =>
        database.run({
          sql: "INSERT INTO entities (canonical_name, kind, domain, sensitivity, origin_source_id) VALUES ('Only here', 'person', 'work', 'personal', 'origin')",
          params: [],
        }),
    });
    const inSecond = await withBrain({
      owner: second,
      work: (database) => database.all<Row>({ sql: 'SELECT id FROM entities', params: [] }),
    });
    expect(inSecond).toEqual([]);
    expect(env.BRAIN.idFromName(first.ownerId).toString()).not.toBe(env.BRAIN.idFromName(second.ownerId).toString());
  });
});
