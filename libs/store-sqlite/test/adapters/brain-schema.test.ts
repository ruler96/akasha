import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { BrainSchemaError } from '@akasha/core';
import { sqliteBrainSchemaOf } from '../../src/adapters/brain-schema';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';

const SELECT_VERSION = 'SELECT version FROM schema_version';

function schemaOn({ database, migrations = SCHEMA_MIGRATIONS }: { database: DatabaseSync; migrations?: string[] }) {
  return sqliteBrainSchemaOf({
    execute: (statement: string) => {
      if (statement !== SELECT_VERSION) {
        database.exec(statement);
        return [];
      }
      return database.prepare(statement).all() as Record<string, unknown>[];
    },
    transaction: (closure: () => void) => {
      database.exec('BEGIN');
      try {
        closure();
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    migrations,
  });
}

function versionOf({ database }: { database: DatabaseSync }): unknown {
  return (database.prepare(SELECT_VERSION).get() as { version: unknown }).version;
}

describe('sqliteBrainSchemaOf', () => {
  it('applies every migration on apply', () => {
    const database = new DatabaseSync(':memory:');
    schemaOn({ database }).apply();
    expect(versionOf({ database })).toBe(SCHEMA_MIGRATIONS.length);
  });

  it('leaves the version unchanged when applied again', () => {
    const database = new DatabaseSync(':memory:');
    const schema = schemaOn({ database });
    schema.apply();
    schema.apply();
    expect(versionOf({ database })).toBe(SCHEMA_MIGRATIONS.length);
  });

  it('reapplies the schema on reset', () => {
    const database = new DatabaseSync(':memory:');
    const schema = schemaOn({ database });
    schema.apply();
    schema.reset();
    expect(versionOf({ database })).toBe(SCHEMA_MIGRATIONS.length);
  });

  it('rolls back and throws BrainSchemaError when a migration fails', () => {
    const database = new DatabaseSync(':memory:');
    const broken = [...SCHEMA_MIGRATIONS, 'CREATE TABLE broken ('];
    expect(() => schemaOn({ database, migrations: broken }).apply()).toThrow(BrainSchemaError);
    expect(database.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_version'").all()).toEqual([]);
  });
});
