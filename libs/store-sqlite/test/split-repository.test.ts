import { describe, expect, it } from 'vitest';
import { SplitPhase, type SplitProgress, type WriteOperation } from '@akasha/core';
import { sqlSplitRepository } from '../src/split-repository';
import { sqlUnitOfWork } from '../src/unit-of-work';
import { CLIENT_BOX, boxIdBySlug, seedBoxEntity, seedBoxes } from '../../core/test/box-fixture';
import { sourceStatements, WORK_SOURCE, HEALTH_SOURCE } from '../../core/test/graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const SHA256 = 'media-sha-1';
const PROGRESS: SplitProgress = {
  phase: SplitPhase.Write,
  byteOffset: 4096,
  partsDone: 2,
  partCount: 5,
  heldReason: null,
  duplicateCount: 1,
  characters: 900,
};

async function seeded(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([...sourceStatements({ source: WORK_SOURCE }), ...sourceStatements({ source: HEALTH_SOURCE })]);
  return database;
}

async function commitOf({ database, operation }: { database: NodeSqliteDatabase; operation: WriteOperation }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({ operations: [operation] });
}

describe('split repository', () => {
  it('saveProgressOperation stores the progress and replaces it on the next save', async () => {
    const database = await seeded();
    const repository = sqlSplitRepository({ database });
    const key = { sourceId: WORK_SOURCE.id, sha256: SHA256 };
    expect(await repository.progressOf(key)).toBeNull();
    await commitOf({ database, operation: repository.saveProgressOperation({ ...key, progress: PROGRESS }) });
    expect(await repository.progressOf(key)).toEqual(PROGRESS);
    const next = { ...PROGRESS, partsDone: 3, heldReason: 'held' };
    await commitOf({ database, operation: repository.saveProgressOperation({ ...key, progress: next }) });
    expect(await repository.progressOf(key)).toEqual(next);
  });

  it('deleteProgressOperation drops the progress of that source and media only', async () => {
    const database = await seeded();
    const repository = sqlSplitRepository({ database });
    const key = { sourceId: WORK_SOURCE.id, sha256: SHA256 };
    const other = { sourceId: HEALTH_SOURCE.id, sha256: SHA256 };
    await commitOf({ database, operation: repository.saveProgressOperation({ ...key, progress: PROGRESS }) });
    await commitOf({ database, operation: repository.saveProgressOperation({ ...other, progress: PROGRESS }) });
    await commitOf({ database, operation: repository.deleteProgressOperation(key) });
    expect(await repository.progressOf(key)).toBeNull();
    expect(await repository.progressOf(other)).toEqual(PROGRESS);
  });

  it('parentOf reads the fields a part copies from its parent and null for an unknown source', async () => {
    const database = await seeded();
    const repository = sqlSplitRepository({ database });
    expect(await repository.parentOf({ sourceId: WORK_SOURCE.id })).toMatchObject({
      title: WORK_SOURCE.id,
      domain: WORK_SOURCE.domain,
      sensitivity: WORK_SOURCE.sensitivity,
      occurredAt: null,
      url: null,
    });
    expect(await repository.parentOf({ sourceId: 'missing' })).toBeNull();
  });

  it('partLinkOperation makes a source the numbered part of its parent', async () => {
    const database = await seeded();
    await commitOf({
      database,
      operation: sqlSplitRepository({ database }).partLinkOperation({ partId: HEALTH_SOURCE.id, parentId: WORK_SOURCE.id, partIndex: 2 }),
    });
    expect(
      await database.first({
        sql: 'SELECT part_of_source_id AS parentId, part_index AS partIndex FROM sources WHERE id = ?',
        params: [HEALTH_SOURCE.id],
      }),
    ).toEqual({ parentId: WORK_SOURCE.id, partIndex: 2 });
  });
});

const RESTRICTED_SOURCE_ID = `source-${CLIENT_BOX.slug}-Marta`;

describe('split repository in a restricted box', () => {
  it('reads and writes progress and parts without any box filter, as the raw builders did', async () => {
    const database = await seeded();
    await seedBoxes({ database, boxes: [CLIENT_BOX] });
    await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Marta', fact: 'signed the contract' });
    const repository = sqlSplitRepository({ database });
    const key = { sourceId: RESTRICTED_SOURCE_ID, sha256: SHA256 };
    expect(await repository.parentOf({ sourceId: RESTRICTED_SOURCE_ID })).toMatchObject({
      boxId: await boxIdBySlug({ database, slug: CLIENT_BOX.slug }),
      domain: CLIENT_BOX.domain,
      sensitivity: CLIENT_BOX.sensitivity,
    });
    expect(await repository.progressOf(key)).toBeNull();
    await commitOf({ database, operation: repository.saveProgressOperation({ ...key, progress: PROGRESS }) });
    expect(await repository.progressOf(key)).toEqual(PROGRESS);
    await commitOf({
      database,
      operation: repository.partLinkOperation({ partId: RESTRICTED_SOURCE_ID, parentId: WORK_SOURCE.id, partIndex: 1 }),
    });
    expect(
      await database.first({ sql: 'SELECT part_of_source_id AS parentId FROM sources WHERE id = ?', params: [RESTRICTED_SOURCE_ID] }),
    ).toEqual({ parentId: WORK_SOURCE.id });
    await commitOf({ database, operation: repository.deleteProgressOperation(key) });
    expect(await repository.progressOf(key)).toBeNull();
  });
});
