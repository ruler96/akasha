import { describe, expect, it } from 'vitest';
import { GRAPH_SCHEMA_SQL } from '../../src/adapters/graph-schema';
import { SERVER_SCHEMA_SQL } from '../../src/adapters/server-schema';
import { NodeSqliteDatabase } from './node-sqlite-database';

const FORBIDDEN_STATEMENT = /\b(BEGIN|COMMIT|ROLLBACK|PRAGMA|ATTACH|DETACH|LOAD_EXTENSION)\b/i;
const TABLE_PATTERN = /CREATE TABLE IF NOT EXISTS (\w+)/g;

function tableBody({ schema, table }: { schema: string; table: string }): string {
  const block = schema.slice(schema.indexOf(`CREATE TABLE IF NOT EXISTS ${table} (`));
  return block.slice(0, block.indexOf(');'));
}

describe('graph schema', () => {
  it('uses no command that D1 or Durable Object SQLite refuse', () => {
    expect(FORBIDDEN_STATEMENT.test(GRAPH_SCHEMA_SQL)).toBe(false);
    expect(FORBIDDEN_STATEMENT.test(SERVER_SCHEMA_SQL)).toBe(false);
  });

  it('puts domain and sensitivity on every graph data table and uses only FTS5 as extension', () => {
    const tables = Array.from(GRAPH_SCHEMA_SQL.matchAll(TABLE_PATTERN), (match) => match[1] as string);
    const withoutScope = tables.filter((table) => {
      const body = tableBody({ schema: GRAPH_SCHEMA_SQL, table });
      return !(body.includes('domain ') && body.includes('sensitivity '));
    });
    expect(withoutScope).toEqual([]);
    expect(GRAPH_SCHEMA_SQL).toContain('USING fts5');
  });

  it('keeps entities unique per canonical name, domain and sensitivity', () => {
    expect(tableBody({ schema: GRAPH_SCHEMA_SQL, table: 'entities' })).toContain('UNIQUE (canonical_name, domain, sensitivity)');
  });

  it('keeps sources unique per content hash, domain and sensitivity', () => {
    expect(tableBody({ schema: GRAPH_SCHEMA_SQL, table: 'sources' })).toContain('UNIQUE (content_hash, domain, sensitivity)');
    expect(tableBody({ schema: GRAPH_SCHEMA_SQL, table: 'sources' })).not.toMatch(/content_hash TEXT NOT NULL UNIQUE/);
  });

  it('stores no argument values in the read audit', () => {
    expect(tableBody({ schema: SERVER_SCHEMA_SQL, table: 'read_audit' })).not.toContain('arguments');
  });

  it('applies both schemas to an empty database', async () => {
    const database = new NodeSqliteDatabase();
    expect(await database.first({ sql: 'SELECT COUNT(*) AS total FROM facts_unified', params: [] })).toEqual({ total: 0 });
    expect(await database.first({ sql: 'SELECT COUNT(*) AS total FROM enrichment_queue', params: [] })).toEqual({ total: 0 });
  });
});
