import { describe, expect, it } from 'vitest';
import { EDGE_ORIGIN_PROMPT_VERSION_SQL } from '../../src/adapters/chunk-judgment-schema';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';
import { NodeSqliteDatabase } from './node-sqlite-database';

const SOURCE_ID = 'source-prompt-version';
const WINDOW_SHA256 = 'c'.repeat(64);
const EARLIER_JUDGED_AT = '2026-12-01T10:00:00.000Z';
const LATER_JUDGED_AT = '2026-12-10T10:00:00.000Z';
const OLDER_PROMPT_VERSION = 'v1';
const NEWER_PROMPT_VERSION = 'v2';
const MIGRATION_BEFORE_PROMPT_VERSION = SCHEMA_MIGRATIONS.indexOf(EDGE_ORIGIN_PROMPT_VERSION_SQL);

function databaseBeforeMigrationOf(): NodeSqliteDatabase {
  const database = new NodeSqliteDatabase({ migrations: SCHEMA_MIGRATIONS.slice(0, MIGRATION_BEFORE_PROMPT_VERSION) });
  database.exec('PRAGMA foreign_keys = OFF');
  return database;
}

function judgeWindow({
  database,
  promptVersion,
  judgedAt,
}: {
  database: NodeSqliteDatabase;
  promptVersion: string;
  judgedAt: string;
}): void {
  database.exec(`INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
    VALUES ('${SOURCE_ID}', 0, '${WINDOW_SHA256}', 'conversation', 0, 'full', 'model', '${promptVersion}', '${judgedAt}')`);
}

function originOf({ database, windowIndex }: { database: NodeSqliteDatabase; windowIndex: number | null }): void {
  database.exec(`INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256)
    VALUES (1, '${SOURCE_ID}', ${windowIndex ?? 'NULL'}, ${windowIndex === null ? 'NULL' : `'${WINDOW_SHA256}'`})`);
}

async function versionsOf({ database }: { database: NodeSqliteDatabase }): Promise<{ promptVersion: string | null }[]> {
  return database.all({ sql: 'SELECT prompt_version AS promptVersion FROM edge_origins_unified ORDER BY id', params: [] });
}

describe('edge origin prompt version migration', () => {
  it('labels a window judged under two versions with the older one, the safe side to retire', async () => {
    const database = databaseBeforeMigrationOf();
    judgeWindow({ database, promptVersion: NEWER_PROMPT_VERSION, judgedAt: LATER_JUDGED_AT });
    judgeWindow({ database, promptVersion: OLDER_PROMPT_VERSION, judgedAt: EARLIER_JUDGED_AT });
    originOf({ database, windowIndex: 0 });
    database.exec(EDGE_ORIGIN_PROMPT_VERSION_SQL);
    expect(await versionsOf({ database })).toEqual([{ promptVersion: OLDER_PROMPT_VERSION }]);
  });

  it('labels an origin with a judgment under its only version', async () => {
    const database = databaseBeforeMigrationOf();
    judgeWindow({ database, promptVersion: OLDER_PROMPT_VERSION, judgedAt: EARLIER_JUDGED_AT });
    originOf({ database, windowIndex: 0 });
    database.exec(EDGE_ORIGIN_PROMPT_VERSION_SQL);
    expect(await versionsOf({ database })).toEqual([{ promptVersion: OLDER_PROMPT_VERSION }]);
  });

  it('leaves an unjudged origin with no version, with no window', async () => {
    const database = databaseBeforeMigrationOf();
    originOf({ database, windowIndex: null });
    database.exec(EDGE_ORIGIN_PROMPT_VERSION_SQL);
    expect(await versionsOf({ database })).toEqual([{ promptVersion: null }]);
  });

  it('fails the migration when a windowed origin has no judgment to take its version from', () => {
    const database = databaseBeforeMigrationOf();
    originOf({ database, windowIndex: 0 });
    expect(() => database.exec(EDGE_ORIGIN_PROMPT_VERSION_SQL)).toThrow();
  });
});
