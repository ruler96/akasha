import { describe, expect, it } from 'vitest';
import {
  JOB_INITIAL_ATTEMPTS,
  JOB_RESET_ATTEMPTS,
  MEDIA_RETRY_FAILED_MAX_JOBS,
  MediaJobStatus,
  mediaJobStatusOf,
  type WriteOperation,
} from '@akasha/core';
import { registerMediaStatement } from '../src/import-statements';
import { sqlMediaJobRepository } from '../src/media-job-repository';
import { sqlUnitOfWork } from '../src/unit-of-work';
import { NOW, sourceStatements, WORK_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const MEDIA = { sha256: 'media-sha-1', mime: 'application/pdf', size: 2048 };
const LATER = '2027-01-01T00:00:00.000Z';

async function seeded(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    ...sourceStatements({ source: WORK_SOURCE }),
    registerMediaStatement({ sha256: MEDIA.sha256, mime: MEDIA.mime, size: MEDIA.size, at: NOW }),
  ]);
  return database;
}

async function linkedJob({ database }: { database: NodeSqliteDatabase }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({
    operations: [
      sqlMediaJobRepository({ database }).linkOperation({
        sourceId: WORK_SOURCE.id,
        media: [MEDIA],
        initialAttempts: JOB_INITIAL_ATTEMPTS,
        at: NOW,
      }),
    ],
  });
}

function jobOf({ database }: { database: NodeSqliteDatabase }) {
  return database.first<{ status: string; attempts: number; lastError: string | null; nextAttemptAt: string }>({
    sql: 'SELECT status, attempts, last_error AS lastError, next_attempt_at AS nextAttemptAt FROM media_jobs WHERE source_id = ? AND sha256 = ?',
    params: [WORK_SOURCE.id, MEDIA.sha256],
  });
}

async function commitOf({ database, operation }: { database: NodeSqliteDatabase; operation: WriteOperation }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({ operations: [operation] });
}

describe('media job operations', () => {
  it('linkOperation links the source to the media and queues one job', async () => {
    const database = await seeded();
    await linkedJob({ database });
    expect(await database.all({ sql: 'SELECT source_id AS sourceId, sha256 FROM source_media', params: [] })).toEqual([
      { sourceId: WORK_SOURCE.id, sha256: MEDIA.sha256 },
    ]);
    expect(await jobOf({ database })).toMatchObject({ status: mediaJobStatusOf({ mime: MEDIA.mime, size: MEDIA.size }), attempts: 0 });
  });

  it('linkOperation queues the job with the initial attempts the caller passes', async () => {
    const database = await seeded();
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).linkOperation({
        sourceId: WORK_SOURCE.id,
        media: [MEDIA],
        initialAttempts: 2,
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ attempts: 2 });
  });

  it('holdOperation parks the job with its reason and held text', async () => {
    const database = await seeded();
    await linkedJob({ database });
    const repository = sqlMediaJobRepository({ database });
    await commitOf({
      database,
      operation: repository.holdOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        attempts: 2,
        reason: 'held for review',
        heldText: 'Rafael owns Acme',
        heldDecision: null,
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Held, attempts: 2, lastError: 'held for review' });
  });

  it('finishOperation closes the job with its status', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).finishOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        status: MediaJobStatus.Done,
        attempts: 1,
        reason: null,
        extractedCharacters: 42,
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Done, attempts: 1, lastError: null });
  });

  it('rescheduleOperation moves the next attempt and records the reason', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).rescheduleOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        nextAttemptAt: LATER,
        reason: 'provider busy',
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ nextAttemptAt: LATER, lastError: 'provider busy' });
  });

  it('retryOperation counts the attempt and reschedules the job', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).retryOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        attempts: 3,
        nextAttemptAt: LATER,
        reason: 'timeout',
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ attempts: 3, nextAttemptAt: LATER, lastError: 'timeout' });
  });

  it('requeueOperation puts a job back to pending with no error', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).requeueOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        nextAttemptAt: LATER,
        resetAttempts: JOB_RESET_ATTEMPTS,
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Pending, nextAttemptAt: LATER, lastError: null });
  });

  it('requeueOperation resets the attempts to the value the caller passes', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await database.run({ sql: 'UPDATE media_jobs SET attempts = 5', params: [] });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).requeueOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        nextAttemptAt: LATER,
        resetAttempts: 1,
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ attempts: 1 });
  });

  it('progressOperation keeps the job pending and resets its attempts', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).progressOperation({
        sourceId: WORK_SOURCE.id,
        sha256: MEDIA.sha256,
        nextAttemptAt: LATER,
        resetAttempts: JOB_RESET_ATTEMPTS,
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Pending, attempts: 0, nextAttemptAt: LATER });
  });

  it('retryFailedOperation requeues failed jobs', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await database.run({
      sql: 'UPDATE media_jobs SET status = ?, attempts = 5, last_error = ? WHERE source_id = ? AND sha256 = ?',
      params: [MediaJobStatus.Failed, 'boom', WORK_SOURCE.id, MEDIA.sha256],
    });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).retryFailedOperation({
        at: LATER,
        limit: MEDIA_RETRY_FAILED_MAX_JOBS,
        resetAttempts: JOB_RESET_ATTEMPTS,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Pending, attempts: 0, lastError: null, nextAttemptAt: LATER });
    expect(await sqlMediaJobRepository({ database }).retryableFailedMediaJobCount({ limit: MEDIA_RETRY_FAILED_MAX_JOBS })).toBe(0);
  });

  it('retryFailedOperation and the count retry only as many failed jobs as the limit the caller passes', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await database.run({
      sql: 'UPDATE media_jobs SET status = ? WHERE source_id = ? AND sha256 = ?',
      params: [MediaJobStatus.Failed, WORK_SOURCE.id, MEDIA.sha256],
    });
    const repository = sqlMediaJobRepository({ database });
    expect(await repository.retryableFailedMediaJobCount({ limit: 0 })).toBe(0);
    await commitOf({ database, operation: repository.retryFailedOperation({ at: LATER, limit: 0, resetAttempts: JOB_RESET_ATTEMPTS }) });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Failed });
    expect(await repository.retryableFailedMediaJobCount({ limit: 1 })).toBe(1);
  });

  it('failPendingOperation fails the pending jobs of one media with the reason', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).failPendingOperation({
        sha256: MEDIA.sha256,
        attempts: 4,
        reason: 'gave up',
        at: LATER,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({ status: MediaJobStatus.Failed, attempts: 4, lastError: 'gave up' });
  });

  it('reschedulePendingOperation moves the next attempt of the pending jobs of one media', async () => {
    const database = await seeded();
    await linkedJob({ database });
    await commitOf({
      database,
      operation: sqlMediaJobRepository({ database }).reschedulePendingOperation({
        sha256: MEDIA.sha256,
        nextAttemptAt: LATER,
        reason: 'waiting for a slot',
        at: NOW,
      }),
    });
    expect(await jobOf({ database })).toMatchObject({
      status: MediaJobStatus.Pending,
      lastError: 'waiting for a slot',
      nextAttemptAt: LATER,
    });
  });

  it('renderedOperation marks the job rendered with its note, and mediaJobStatusOf reads the status', async () => {
    const database = await seeded();
    await linkedJob({ database });
    const repository = sqlMediaJobRepository({ database });
    expect(await repository.mediaJobStatusOf({ sourceId: WORK_SOURCE.id, sha256: MEDIA.sha256 })).toBe(MediaJobStatus.Pending);
    await commitOf({
      database,
      operation: repository.renderedOperation({ sourceId: WORK_SOURCE.id, sha256: MEDIA.sha256, at: LATER, note: 'two pages skipped' }),
    });
    expect(await repository.mediaJobStatusOf({ sourceId: WORK_SOURCE.id, sha256: MEDIA.sha256 })).toBe(MediaJobStatus.Rendered);
    expect(await jobOf({ database })).toMatchObject({ lastError: 'two pages skipped' });
    expect(await repository.mediaJobStatusOf({ sourceId: WORK_SOURCE.id, sha256: 'missing' })).toBeNull();
  });
});
