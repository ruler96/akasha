import { describe, expect, it } from 'vitest';
import {
  Domain,
  EXPORT_FORMAT_VERSION,
  EvidenceKind,
  ExportRecordKind,
  MILLISECONDS_PER_DAY,
  RESTORE_SESSION_LIFETIME_DAYS,
  Sensitivity,
  restoreRecordSchema,
  type RestoreRecord,
} from '@akasha/core';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { sqlRestoreRepository } from '../src';
import { restoreSessionOpenedBeforeOf } from '@akasha/core';
import { forgetSourceStatements } from '../src/graph-statements';

const AT = '2026-12-20T00:00:00.000Z';
const LIFETIME_MS = RESTORE_SESSION_LIFETIME_DAYS * MILLISECONDS_PER_DAY;
const SCOPE = { domain: Domain.Work, sensitivity: Sensitivity.Personal, boxId: 1 };

function entityOf({ id }: { id: number }): RestoreRecord {
  return restoreRecordSchema.parse({ record: ExportRecordKind.Entity, id, createdAt: AT });
}

function evidenceOf({ id, sourceId }: { id: number; sourceId: string }): RestoreRecord {
  return restoreRecordSchema.parse({
    record: ExportRecordKind.Evidence,
    id,
    sourceId,
    evidenceKind: EvidenceKind.Excerpt,
    quote: `quote ${id}`,
    spanStart: null,
    spanEnd: null,
    entityId: null,
    isoDate: null,
    ...SCOPE,
  });
}

async function countOf({ database, table }: { database: NodeSqliteDatabase; table: string }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] });
  if (row === null) throw new Error(`No count for ${table}`);
  return row.total;
}

function freshDatabase(): NodeSqliteDatabase {
  return new NodeSqliteDatabase();
}

describe('restore buffer', () => {
  it('stages batches without writing to the real tables', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    await repository.stageBatch({
      records: [entityOf({ id: 1 }), evidenceOf({ id: 2, sourceId: 'source-a' })],
      at: AT,
      isSessionOpen: false,
      formatVersion: EXPORT_FORMAT_VERSION,
    });
    await repository.stageBatch({ records: [entityOf({ id: 3 })], at: AT, isSessionOpen: true, formatVersion: EXPORT_FORMAT_VERSION });

    expect(await countOf({ database, table: 'entities_unified' })).toBe(0);
    expect(await countOf({ database, table: 'evidence_unified' })).toBe(0);
    expect(await countOf({ database, table: 'restore_buffer' })).toBe(3);
    expect(await repository.isSessionOpen()).toBe(true);
    expect((await repository.stagedRestore()).records.map((record) => record.record)).toEqual([
      ExportRecordKind.Entity,
      ExportRecordKind.Evidence,
      ExportRecordKind.Entity,
    ]);
  });

  it('stages an identical resend of a batch once', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    const batch = [entityOf({ id: 1 }), evidenceOf({ id: 2, sourceId: 'source-a' })];
    await repository.stageBatch({ records: batch, at: AT, isSessionOpen: false, formatVersion: EXPORT_FORMAT_VERSION });
    await repository.stageBatch({ records: batch, at: AT, isSessionOpen: true, formatVersion: EXPORT_FORMAT_VERSION });

    expect(await countOf({ database, table: 'restore_buffer' })).toBe(2);
  });

  it('commits the whole staged restore in one step and leaves no buffer or session behind', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    await repository.stageBatch({ records: [entityOf({ id: 1 })], at: AT, isSessionOpen: false, formatVersion: EXPORT_FORMAT_VERSION });
    await repository.stageBatch({ records: [entityOf({ id: 2 })], at: AT, isSessionOpen: true, formatVersion: EXPORT_FORMAT_VERSION });
    await repository.commit({ at: AT });

    expect(await countOf({ database, table: 'entities_unified' })).toBe(2);
    expect(await countOf({ database, table: 'restore_buffer' })).toBe(0);
    expect(await repository.isSessionOpen()).toBe(false);
  });

  it('drops the buffer of a restore that outlived its lifetime and keeps a fresh one', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    await repository.stageBatch({ records: [entityOf({ id: 1 })], at: AT, isSessionOpen: false, formatVersion: EXPORT_FORMAT_VERSION });

    await repository.abandonSessionOpenedBefore({
      openedBefore: restoreSessionOpenedBeforeOf({ at: new Date(Date.parse(AT) + LIFETIME_MS - 1).toISOString() }),
    });
    expect(await countOf({ database, table: 'restore_buffer' })).toBe(1);
    expect(await repository.isSessionOpen()).toBe(true);

    await repository.abandonSessionOpenedBefore({
      openedBefore: restoreSessionOpenedBeforeOf({ at: new Date(Date.parse(AT) + LIFETIME_MS).toISOString() }),
    });
    expect(await countOf({ database, table: 'restore_buffer' })).toBe(0);
    expect(await repository.isSessionOpen()).toBe(false);
  });

  it('keeps a refused restore open as refused, drops what was staged, and closes it on discard', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    await repository.stageBatch({ records: [entityOf({ id: 1 })], at: AT, isSessionOpen: false, formatVersion: EXPORT_FORMAT_VERSION });

    await repository.refuseRestore({ at: AT, formatVersion: EXPORT_FORMAT_VERSION });
    expect(await repository.isSessionOpen()).toBe(true);
    expect(await repository.isSessionRefused()).toBe(true);
    expect(await countOf({ database, table: 'restore_buffer' })).toBe(0);

    await repository.discardRestore();
    expect(await repository.isSessionOpen()).toBe(false);
    expect(await repository.isSessionRefused()).toBe(false);
  });

  it('removes the staged records of a forgotten source and keeps the others', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    await repository.stageBatch({
      records: [evidenceOf({ id: 1, sourceId: 'source-a' }), evidenceOf({ id: 2, sourceId: 'source-b' })],
      at: AT,
      isSessionOpen: false,
      formatVersion: EXPORT_FORMAT_VERSION,
    });
    await database.transaction(forgetSourceStatements({ sourceId: 'source-a' }));

    expect((await repository.stagedRestore()).records).toEqual([evidenceOf({ id: 2, sourceId: 'source-b' })]);
  });

  it('reports a staged entity as known to a later reference check', async () => {
    const database = freshDatabase();
    const repository = sqlRestoreRepository({ database });
    await repository.stageBatch({ records: [entityOf({ id: 7 })], at: AT, isSessionOpen: false, formatVersion: EXPORT_FORMAT_VERSION });

    expect(await repository.mappedOldIds({ kind: ExportRecordKind.Entity, oldIds: [7, 8] })).toEqual([7]);
  });
});
