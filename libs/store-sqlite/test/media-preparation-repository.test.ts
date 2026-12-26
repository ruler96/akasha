import { describe, expect, it } from 'vitest';
import {
  JOB_INITIAL_ATTEMPTS,
  JOB_RESET_ATTEMPTS,
  MEDIA_RETRY_FAILED_MAX_JOBS,
  MediaJobStatus,
  MediaPreparationStatus,
  MediaRenderer,
  type WriteOperation,
} from '@akasha/core';
import { registerMediaStatement } from '../src/import-statements';
import { sqlMediaJobRepository } from '../src/media-job-repository';
import { sqlMediaPreparationRepository } from '../src/media-preparation-repository';
import { sqlUnitOfWork } from '../src/unit-of-work';
import { CLIENT_BOX, seedBoxEntity, seedBoxes } from './box-fixture';
import { NOW, sourceStatements, WORK_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const MEDIA = { sha256: 'media-sha-1', mime: 'application/pdf', size: 2048 };
const RENDITION = { sha256: 'rendition-sha-1', mime: 'image/png', size: 64 };
const LATER = '2027-01-01T00:00:00.000Z';
const BATCH = { pageCursor: 3, pagesTotal: 9, pagesRendered: 2 };

async function seeded(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    ...sourceStatements({ source: WORK_SOURCE }),
    registerMediaStatement({ sha256: MEDIA.sha256, mime: MEDIA.mime, size: MEDIA.size, at: NOW }),
    registerMediaStatement({ sha256: RENDITION.sha256, mime: RENDITION.mime, size: RENDITION.size, at: NOW }),
  ]);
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
  return database;
}

async function commitOf({ database, operation }: { database: NodeSqliteDatabase; operation: WriteOperation }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({ operations: [operation] });
}

function rowOf({ database }: { database: NodeSqliteDatabase }) {
  return database.first<{
    status: string;
    attempts: number;
    uploadedBytes: number;
    renderedBy: string;
    lastError: string | null;
    nextAttemptAt: string;
    pageCursor: number;
    pagesTotal: number;
    pagesRendered: number;
  }>({
    sql: `SELECT status, attempts, uploaded_bytes AS uploadedBytes, rendered_by AS renderedBy, last_error AS lastError,
      next_attempt_at AS nextAttemptAt, page_cursor AS pageCursor, pages_total AS pagesTotal, pages_rendered AS pagesRendered
      FROM media_preparations WHERE original_sha256 = ?`,
    params: [MEDIA.sha256],
  });
}

describe('media preparation repository', () => {
  it('queueOperation queues a pending server preparation once', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: LATER }) });
    expect(await rowOf({ database })).toMatchObject({
      status: MediaPreparationStatus.Pending,
      attempts: 0,
      uploadedBytes: 0,
      renderedBy: MediaRenderer.Server,
      nextAttemptAt: NOW,
    });
  });

  it('progressOperation records the status, the bytes and the page batch', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    await commitOf({
      database,
      operation: repository.progressOperation({
        sha256: MEDIA.sha256,
        status: MediaPreparationStatus.Running,
        attempts: 2,
        uploadedBytes: 1024,
        nextAttemptAt: LATER,
        reason: 'running',
        batch: BATCH,
        at: LATER,
      }),
    });
    expect(await rowOf({ database })).toMatchObject({
      status: MediaPreparationStatus.Running,
      attempts: 2,
      uploadedBytes: 1024,
      nextAttemptAt: LATER,
      lastError: 'running',
      ...BATCH,
    });
  });

  it('clientRenderedOperation marks a preparation done by the client, also when none was queued', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.clientRenderedOperation({ sha256: MEDIA.sha256, at: NOW }) });
    expect(await rowOf({ database })).toMatchObject({ status: MediaPreparationStatus.Done, renderedBy: MediaRenderer.Client });
  });

  it('doneOperation marks the preparation done and clears its error', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    await commitOf({ database, operation: repository.doneOperation({ sha256: MEDIA.sha256, at: LATER }) });
    expect(await rowOf({ database })).toMatchObject({ status: MediaPreparationStatus.Done, lastError: null, nextAttemptAt: LATER });
  });

  it('renditionOperation records the rendition once and renditionsOf lists it with its media', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    const operation = () => repository.renditionOperation({ originalSha256: MEDIA.sha256, renditionSha256: RENDITION.sha256 });
    await commitOf({ database, operation: operation() });
    await commitOf({ database, operation: operation() });
    expect(await repository.renditionsOf({ originalSha256: MEDIA.sha256 })).toEqual([RENDITION]);
  });

  it('retryFailedOperation requeues the failed preparations of failed jobs and leaves the jobs alone', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    await database.run({
      sql: 'UPDATE media_preparations SET status = ?, attempts = 5, last_error = ?',
      params: [MediaPreparationStatus.Failed, 'boom'],
    });
    await database.run({ sql: 'UPDATE media_jobs SET status = ?', params: [MediaJobStatus.Failed] });
    await commitOf({
      database,
      operation: repository.retryFailedOperation({ at: LATER, limit: MEDIA_RETRY_FAILED_MAX_JOBS, resetAttempts: 1 }),
    });
    expect(await rowOf({ database })).toMatchObject({
      status: MediaPreparationStatus.Pending,
      attempts: 1,
      lastError: null,
      nextAttemptAt: LATER,
    });
    expect(await database.first({ sql: 'SELECT status FROM media_jobs', params: [] })).toEqual({ status: MediaJobStatus.Failed });
  });

  it('preparationOf reads the row of one original and null for another', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    expect(await repository.preparationOf({ sha256: MEDIA.sha256 })).toMatchObject({
      sha256: MEDIA.sha256,
      status: MediaPreparationStatus.Pending,
      renderedBy: MediaRenderer.Server,
    });
    expect(await repository.preparationOf({ sha256: RENDITION.sha256 })).toBeNull();
  });

  it('activeCount counts the preparations of pending jobs that are running or already uploading', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    expect(await repository.activeCount()).toBe(0);
    await database.run({ sql: 'UPDATE media_preparations SET uploaded_bytes = 10', params: [] });
    expect(await repository.activeCount()).toBe(1);
  });

  it('linkedMediaOfSource and sourcesLinkingMedia read both sides of the link', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    expect(await repository.linkedMediaOfSource({ sourceId: WORK_SOURCE.id })).toEqual([MEDIA.sha256]);
    expect(await repository.sourcesLinkingMedia({ sha256: MEDIA.sha256 })).toEqual([WORK_SOURCE.id]);
    expect(await repository.sourcesLinkingMedia({ sha256: RENDITION.sha256 })).toEqual([]);
  });

  it('inProgressPreparations lists the sources whose preparation still has pages to read', async () => {
    const database = await seeded();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    expect(await repository.inProgressPreparations()).toEqual([]);
    await commitOf({
      database,
      operation: repository.progressOperation({
        sha256: MEDIA.sha256,
        status: MediaPreparationStatus.Pending,
        attempts: 0,
        uploadedBytes: 0,
        nextAttemptAt: NOW,
        reason: null,
        batch: BATCH,
        at: NOW,
      }),
    });
    expect(await repository.inProgressPreparations()).toEqual([{ sourceId: WORK_SOURCE.id, pagesRendered: 2, pagesTotal: 9 }]);
  });
});

const RESTRICTED_SOURCE_ID = `source-${CLIENT_BOX.slug}-Marta`;

async function seededRestricted(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CLIENT_BOX] });
  await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Marta', fact: 'signed the contract' });
  await database.transaction([
    registerMediaStatement({ sha256: MEDIA.sha256, mime: MEDIA.mime, size: MEDIA.size, at: NOW }),
    registerMediaStatement({ sha256: RENDITION.sha256, mime: RENDITION.mime, size: RENDITION.size, at: NOW }),
  ]);
  await sqlUnitOfWork({ database }).commit({
    operations: [
      sqlMediaJobRepository({ database }).linkOperation({
        sourceId: RESTRICTED_SOURCE_ID,
        media: [MEDIA],
        initialAttempts: JOB_INITIAL_ATTEMPTS,
        at: NOW,
      }),
    ],
  });
  return database;
}

describe('media preparation repository in a restricted box', () => {
  it('reads by sha256 and source without any box filter, as the raw builders did', async () => {
    const database = await seededRestricted();
    const repository = sqlMediaPreparationRepository({ database });
    expect(await repository.sourcesLinkingMedia({ sha256: MEDIA.sha256 })).toEqual([RESTRICTED_SOURCE_ID]);
    expect(await repository.linkedMediaOfSource({ sourceId: RESTRICTED_SOURCE_ID })).toEqual([MEDIA.sha256]);
    expect(await repository.preparationOf({ sha256: MEDIA.sha256 })).toBeNull();
    expect(await repository.activeCount()).toBe(0);
    expect(await repository.inProgressPreparations()).toEqual([]);
  });

  it('writes the preparation of media linked to a restricted source and lists it as in progress', async () => {
    const database = await seededRestricted();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.queueOperation({ sha256: MEDIA.sha256, at: NOW }) });
    await commitOf({
      database,
      operation: repository.progressOperation({
        sha256: MEDIA.sha256,
        status: MediaPreparationStatus.Running,
        attempts: 0,
        uploadedBytes: 10,
        nextAttemptAt: NOW,
        reason: null,
        batch: BATCH,
        at: NOW,
      }),
    });
    await commitOf({
      database,
      operation: repository.renditionOperation({ originalSha256: MEDIA.sha256, renditionSha256: RENDITION.sha256 }),
    });
    expect(await repository.preparationOf({ sha256: MEDIA.sha256 })).toMatchObject({ status: MediaPreparationStatus.Running });
    expect(await repository.activeCount()).toBe(1);
    expect(await repository.inProgressPreparations()).toEqual([{ sourceId: RESTRICTED_SOURCE_ID, pagesRendered: 2, pagesTotal: 9 }]);
    expect(await repository.renditionsOf({ originalSha256: MEDIA.sha256 })).toEqual([RENDITION]);
  });

  it('marks done, client rendered and retries failed preparations of a restricted source', async () => {
    const database = await seededRestricted();
    const repository = sqlMediaPreparationRepository({ database });
    await commitOf({ database, operation: repository.clientRenderedOperation({ sha256: MEDIA.sha256, at: NOW }) });
    expect(await repository.preparationOf({ sha256: MEDIA.sha256 })).toMatchObject({ renderedBy: MediaRenderer.Client });
    await database.run({ sql: 'UPDATE media_preparations SET status = ?', params: [MediaPreparationStatus.Failed] });
    await database.run({ sql: 'UPDATE media_jobs SET status = ?', params: [MediaJobStatus.Failed] });
    await commitOf({
      database,
      operation: repository.retryFailedOperation({ at: LATER, limit: MEDIA_RETRY_FAILED_MAX_JOBS, resetAttempts: JOB_RESET_ATTEMPTS }),
    });
    expect(await repository.preparationOf({ sha256: MEDIA.sha256 })).toMatchObject({ status: MediaPreparationStatus.Pending });
    await commitOf({ database, operation: repository.doneOperation({ sha256: MEDIA.sha256, at: LATER }) });
    expect(await repository.preparationOf({ sha256: MEDIA.sha256 })).toMatchObject({ status: MediaPreparationStatus.Done });
  });
});
