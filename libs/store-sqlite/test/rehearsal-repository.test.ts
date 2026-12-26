import { describe, expect, it } from 'vitest';
import { RehearsalMeasure, type SqlDatabase, type SqlStatement } from '@akasha/core';
import { DatabaseSync } from 'node:sqlite';
import { sqlRehearsalRepository } from '../src/rehearsal-repository';

function databaseOf({ schema }: { schema: string }): Pick<SqlDatabase, 'all' | 'first'> {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  return {
    all: async <Row>(statement: SqlStatement) => sqlite.prepare(statement.sql).all(...statement.params) as Row[],
    first: async <Row>(statement: SqlStatement) => {
      const row = sqlite.prepare(statement.sql).get(...statement.params);
      return row === undefined ? null : (row as Row);
    },
  };
}

describe('sqlRehearsalRepository', () => {
  it('counts the unified edges whose source sits in another box', async () => {
    const database = databaseOf({
      schema: `CREATE TABLE sources (id INTEGER PRIMARY KEY, box_id INTEGER NOT NULL);
        CREATE TABLE edges_unified (id INTEGER PRIMARY KEY, box_id INTEGER NOT NULL, source_id INTEGER NOT NULL);
        INSERT INTO sources (id, box_id) VALUES (1, 1), (2, 2);
        INSERT INTO edges_unified (id, box_id, source_id) VALUES (1, 1, 1), (2, 1, 2), (3, 2, 2);`,
    });
    expect(await sqlRehearsalRepository({ database }).countOf({ measure: RehearsalMeasure.OwnedAcrossBoxes })).toBe(1);
  });

  it('counts windowed origins without a prompt version when the column exists', async () => {
    const database = databaseOf({
      schema: `CREATE TABLE edge_origins_unified (id INTEGER PRIMARY KEY, window_index INTEGER, prompt_version TEXT);
        INSERT INTO edge_origins_unified (id, window_index, prompt_version) VALUES (1, 0, NULL), (2, NULL, NULL), (3, 1, 'v3');`,
    });
    expect(await sqlRehearsalRepository({ database }).windowedOriginsWithoutVersion()).toBe(1);
  });

  it('reports the windowed count as absent when the trunk has no prompt version column', async () => {
    const database = databaseOf({ schema: 'CREATE TABLE edge_origins_unified (id INTEGER PRIMARY KEY, window_index INTEGER);' });
    expect(await sqlRehearsalRepository({ database }).windowedOriginsWithoutVersion()).toBeNull();
  });

  it('reads the ignored kinds of the owner, and none when the owners table is absent', async () => {
    expect(await sqlRehearsalRepository({ database: databaseOf({ schema: '' }) }).ownerIgnoredKindRows()).toEqual([]);
    const database = databaseOf({
      schema: `CREATE TABLE owners (id TEXT PRIMARY KEY, ignored_chunk_kinds TEXT NOT NULL);
        INSERT INTO owners (id, ignored_chunk_kinds) VALUES ('owner', '["code"]');`,
    });
    expect(await sqlRehearsalRepository({ database }).ownerIgnoredKindRows()).toEqual(['["code"]']);
  });
});
