import { env } from 'cloudflare:test';
import { GRAPH_SCHEMA_SQL, SERVER_SCHEMA_SQL } from '@akasha/core';
import { describe, expect, it } from 'vitest';

describe('schema shared with the core', () => {
  it('migration 0001 is an exact copy of the core graph schema', () => {
    expect(env.GRAPH_MIGRATION_TEXT).toBe(GRAPH_SCHEMA_SQL);
  });

  it('migration 0002 is an exact copy of the core server schema', () => {
    expect(env.SERVER_MIGRATION_TEXT).toBe(SERVER_SCHEMA_SQL);
  });
});
