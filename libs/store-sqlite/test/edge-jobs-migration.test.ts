import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL, EdgeJobState, SCHEMA_MIGRATIONS } from '@akasha/core';
import { NOW, sourceStatements, WORK_SOURCE } from './graph-fixture';

const CONTENT_HASH = 'c'.repeat(64);
const PROMPT_VERSION = 'v1';
const MODEL = 'qwen/qwen4-35b-a3b';

function databaseWithEdgeJobs(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  SCHEMA_MIGRATIONS.forEach((migration) => database.exec(migration));
  sourceStatements({ source: WORK_SOURCE }).forEach((statement) => database.prepare(statement.sql).run(...statement.params));
  return database;
}

function insertJob({ database, state, contentSha256 }: { database: DatabaseSync; state: string; contentSha256: string }): void {
  database
    .prepare(
      'INSERT INTO edge_jobs (source_id, content_sha256, prompt_version, model, state, attempts, cost_usd, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(WORK_SOURCE.id, contentSha256, PROMPT_VERSION, MODEL, state, 0, 0, NOW);
}

describe('edge jobs migration', () => {
  it('is the last migration and leaves the job table with its state index', () => {
    expect(SCHEMA_MIGRATIONS[SCHEMA_MIGRATIONS.length - 1]).toBe(EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL);
    const database = databaseWithEdgeJobs();
    const names = database
      .prepare("SELECT name FROM sqlite_master WHERE name IN ('edge_jobs', 'edge_jobs_by_state', 'edge_jobs_by_key') ORDER BY name")
      .all();
    expect(names).toEqual([{ name: 'edge_jobs' }, { name: 'edge_jobs_by_key' }, { name: 'edge_jobs_by_state' }]);
  });

  it('keeps the jobs already stored when the judged-skipped migration rebuilds the table', () => {
    const database = new DatabaseSync(':memory:');
    SCHEMA_MIGRATIONS.slice(0, -1).forEach((migration) => database.exec(migration));
    sourceStatements({ source: WORK_SOURCE }).forEach((statement) => database.prepare(statement.sql).run(...statement.params));
    insertJob({ database, state: EdgeJobState.Done, contentSha256: CONTENT_HASH });
    database.exec(EDGE_JOBS_JUDGED_SKIPPED_SCHEMA_SQL);
    expect(database.prepare('SELECT state, content_sha256 AS contentSha256 FROM edge_jobs').all()).toEqual([
      { state: EdgeJobState.Done, contentSha256: CONTENT_HASH },
    ]);
    insertJob({ database, state: EdgeJobState.JudgedSkipped, contentSha256: 'e'.repeat(64) });
    expect(database.prepare('SELECT COUNT(*) AS total FROM edge_jobs').get()).toEqual({ total: 2 });
  });

  it('accepts every job state and rejects a state outside the enum', () => {
    const database = databaseWithEdgeJobs();
    Object.values(EdgeJobState).forEach((state, index) =>
      insertJob({ database, state, contentSha256: index.toString().padStart(64, 'd') }),
    );
    expect(database.prepare('SELECT COUNT(*) AS total FROM edge_jobs').get()).toEqual({ total: Object.values(EdgeJobState).length });
    expect(() => insertJob({ database, state: 'Stranger', contentSha256: CONTENT_HASH })).toThrow();
  });

  it('keeps one job per source, content, prompt version and model', () => {
    const database = databaseWithEdgeJobs();
    insertJob({ database, state: EdgeJobState.Pending, contentSha256: CONTENT_HASH });
    expect(() => insertJob({ database, state: EdgeJobState.Done, contentSha256: CONTENT_HASH })).toThrow();
    insertJob({ database, state: EdgeJobState.Pending, contentSha256: 'e'.repeat(64) });
    expect(database.prepare('SELECT COUNT(*) AS total FROM edge_jobs').get()).toEqual({ total: 2 });
  });
});
