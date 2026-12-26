import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Clock } from '@akasha/core';
import { applyBrainSchema, BrainSchemaError } from '../src/brain-schema';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import type { SchemaStorage } from '../src/types/brain-schema.types';
import { resolveSchemaSql, SCHEMA_NOW_TOKEN } from '../src/schema-clock';

const FIRST_CLOCK_MILLISECONDS = Date.UTC(2026, 11, 25, 12, 0, 0, 123);
const LATER_CLOCK_MILLISECONDS = Date.UTC(2027, 0, 1, 8, 30, 0, 456);
const FIRST_ISO = '2026-12-25T12:00:00.123Z';
const MEDIA_JOBS_MIGRATION_INDEX = 7;
const BOXES_MIGRATION_INDEX = 2;
const YEAR_TEN_THOUSAND_MILLISECONDS = 253402300800000;

function clockOf(milliseconds: number): Clock {
  return { now: () => milliseconds };
}

function schemaStorageOf(database: DatabaseSync): SchemaStorage {
  return {
    transactionSync: (closure) => {
      database.exec('BEGIN');
      try {
        closure();
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    sql: {
      exec: (query, ...bindings) => {
        if (query.startsWith('SELECT')) return { one: () => database.prepare(query).get() as Record<string, unknown> };
        if (bindings.length > 0) database.prepare(query).run(...(bindings as SQLInputValue[]));
        else database.exec(query);
        return { one: () => ({}) };
      },
    },
  };
}

function createdAtsOf(database: DatabaseSync): string[] {
  return (database.prepare('SELECT created_at FROM boxes').all() as { created_at: string }[]).map((row) => row.created_at);
}

describe('schema clock', () => {
  it('stamps the default boxes with the clock', () => {
    const database = new DatabaseSync(':memory:');
    applyBrainSchema({ storage: schemaStorageOf(database), migrations: SCHEMA_MIGRATIONS, clock: clockOf(FIRST_CLOCK_MILLISECONDS) });
    const stamps = createdAtsOf(database);
    expect(stamps.length).toBeGreaterThan(0);
    expect(stamps.every((stamp) => stamp === FIRST_ISO)).toBe(true);
  });

  it('stamps the media job backfill with the clock', () => {
    const database = new DatabaseSync(':memory:');
    const storage = schemaStorageOf(database);
    applyBrainSchema({
      storage,
      migrations: SCHEMA_MIGRATIONS.slice(0, MEDIA_JOBS_MIGRATION_INDEX),
      clock: clockOf(FIRST_CLOCK_MILLISECONDS),
    });
    database.exec("PRAGMA foreign_keys = OFF; INSERT INTO source_media (source_id, sha256) VALUES ('source-1', 'hash-1')");
    applyBrainSchema({
      storage,
      migrations: SCHEMA_MIGRATIONS.slice(0, MEDIA_JOBS_MIGRATION_INDEX + 1),
      clock: clockOf(FIRST_CLOCK_MILLISECONDS),
    });
    const job = database.prepare('SELECT next_attempt_at, updated_at FROM media_jobs').get() as {
      next_attempt_at: string;
      updated_at: string;
    };
    expect(job).toEqual({ next_attempt_at: FIRST_ISO, updated_at: FIRST_ISO });
  });

  it('never reruns a migration the database already applied', () => {
    const database = new DatabaseSync(':memory:');
    const storage = schemaStorageOf(database);
    applyBrainSchema({ storage, migrations: SCHEMA_MIGRATIONS, clock: clockOf(FIRST_CLOCK_MILLISECONDS) });
    const before = createdAtsOf(database);
    applyBrainSchema({ storage, migrations: SCHEMA_MIGRATIONS, clock: clockOf(LATER_CLOCK_MILLISECONDS) });
    expect(createdAtsOf(database)).toEqual(before);
    expect(before.every((stamp) => stamp === FIRST_ISO)).toBe(true);
    expect(SCHEMA_MIGRATIONS[BOXES_MIGRATION_INDEX]).toContain(SCHEMA_NOW_TOKEN);
  });

  it('refuses a clock that does not produce an ISO timestamp, and writes nothing', () => {
    const database = new DatabaseSync(':memory:');
    const storage = schemaStorageOf(database);
    expect(() => applyBrainSchema({ storage, migrations: SCHEMA_MIGRATIONS, clock: clockOf(YEAR_TEN_THOUSAND_MILLISECONDS) })).toThrow(
      BrainSchemaError,
    );
    expect(database.prepare("SELECT name FROM sqlite_master WHERE name = 'boxes'").all()).toEqual([]);
  });

  it('replaces the token only when it appears exactly once', () => {
    const clock = clockOf(FIRST_CLOCK_MILLISECONDS);
    expect(resolveSchemaSql({ statements: `SELECT '${SCHEMA_NOW_TOKEN}'`, clock })).toBe(`SELECT '${FIRST_ISO}'`);
    expect(resolveSchemaSql({ statements: 'SELECT 1', clock })).toBe('SELECT 1');
    expect(() => resolveSchemaSql({ statements: `SELECT '${SCHEMA_NOW_TOKEN}', '${SCHEMA_NOW_TOKEN}'`, clock })).toThrow();
  });

  it('keeps the time-dependent migrations at their indexes and only those', () => {
    const timeDependent = SCHEMA_MIGRATIONS.flatMap((migration, index) => (migration.includes(SCHEMA_NOW_TOKEN) ? [index] : []));
    expect(timeDependent).toEqual([BOXES_MIGRATION_INDEX, MEDIA_JOBS_MIGRATION_INDEX]);
  });
});
