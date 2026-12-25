import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MediaJobStatus } from '@akasha/core';
import { MEDIA_PREPARATION_SCHEMA_SQL } from '../../src/adapters/media-preparation-schema';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';
import { NOW, WORK_SOURCE } from './graph-fixture';
import { legacySourceStatements } from '../frozen/legacy-seed';

const PREVIOUS_MIGRATION_COUNT = SCHEMA_MIGRATIONS.indexOf(MEDIA_PREPARATION_SCHEMA_SQL);
const MEDIA_HASH = 'a'.repeat(64);
const RENDITION_HASH = 'b'.repeat(64);
const PREVIOUS_STATUS_LIST = "'pending', 'done', 'failed', 'unsupported', 'too_large'";

function previousMediaJobsSql(): string {
  const current = SCHEMA_MIGRATIONS[PREVIOUS_MIGRATION_COUNT - 1];
  if (current === undefined) throw new Error('missing media jobs migration');
  return current.replace(/CHECK \(status IN \([^)]*\)\)/, `CHECK (status IN (${PREVIOUS_STATUS_LIST}))`);
}

function databaseBeforePreparation(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  SCHEMA_MIGRATIONS.slice(0, PREVIOUS_MIGRATION_COUNT - 1).forEach((migration) => database.exec(migration));
  database.exec(previousMediaJobsSql());
  legacySourceStatements({ source: WORK_SOURCE }).forEach((statement) => database.prepare(statement.sql).run(...statement.params));
  database.prepare('INSERT INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)').run(MEDIA_HASH, 'video/mp4', 10, NOW);
  database.prepare('INSERT INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)').run(RENDITION_HASH, 'image/jpeg', 5, NOW);
  database.prepare('INSERT INTO source_media (source_id, sha256) VALUES (?, ?)').run(WORK_SOURCE.id, MEDIA_HASH);
  database
    .prepare(
      'INSERT INTO media_jobs (source_id, sha256, status, attempts, last_error, next_attempt_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(WORK_SOURCE.id, MEDIA_HASH, MediaJobStatus.Unsupported, 2, 'reason', NOW, NOW);
  return database;
}

describe('media preparation migration', () => {
  it('rejects the rendered status before the migration and keeps every job row after it', () => {
    const database = databaseBeforePreparation();
    expect(() => database.prepare('UPDATE media_jobs SET status = ?').run(MediaJobStatus.Rendered)).toThrow();
    database.exec(SCHEMA_MIGRATIONS[PREVIOUS_MIGRATION_COUNT] as string);
    expect(database.prepare('SELECT source_id, sha256, status, attempts, last_error FROM media_jobs').all()).toEqual([
      expect.objectContaining({
        source_id: WORK_SOURCE.id,
        sha256: MEDIA_HASH,
        status: MediaJobStatus.Unsupported,
        attempts: 2,
        last_error: 'reason',
      }),
    ]);
    database.prepare('UPDATE media_jobs SET status = ?').run(MediaJobStatus.Rendered);
    expect(database.prepare('SELECT status FROM media_jobs').all()).toEqual([expect.objectContaining({ status: MediaJobStatus.Rendered })]);
  });

  it('keeps the status index and creates the preparation and rendition tables', () => {
    const database = databaseBeforePreparation();
    database.exec(SCHEMA_MIGRATIONS[PREVIOUS_MIGRATION_COUNT] as string);
    const names = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('media_jobs_by_status', 'media_preparations', 'media_renditions') ORDER BY name",
      )
      .all();
    expect(names).toEqual([{ name: 'media_jobs_by_status' }, { name: 'media_preparations' }, { name: 'media_renditions' }]);
    database
      .prepare('INSERT INTO media_preparations (original_sha256, status, next_attempt_at, rendered_by, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(MEDIA_HASH, 'pending', NOW, 'server', NOW);
    database.prepare('INSERT INTO media_renditions (original_sha256, rendition_sha256) VALUES (?, ?)').run(MEDIA_HASH, RENDITION_HASH);
    expect(() => database.prepare('UPDATE media_preparations SET rendered_by = ?').run('stranger')).toThrow();
    expect(() =>
      database.prepare('INSERT INTO media_renditions (original_sha256, rendition_sha256) VALUES (?, ?)').run(MEDIA_HASH, RENDITION_HASH),
    ).toThrow();
  });
});
