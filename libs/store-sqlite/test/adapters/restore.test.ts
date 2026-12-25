import { describe, expect, it } from 'vitest';
import {
  Domain,
  EntityKind,
  ExportRecordKind,
  FactStatus,
  MediaType,
  restoreBatchesOf,
  restoreExternalReferences,
  restoreOrdered,
  restoreRecordSchema,
  Sensitivity,
  type RestoreRecord,
} from '@akasha/core';
import { restoreBatchStatements } from '../../src/adapters/restore-repository';
import { NodeSqliteDatabase } from './node-sqlite-database';

const AT = '2026-12-17T00:00:00.000Z';
const SCOPE = { domain: Domain.Work, sensitivity: Sensitivity.Personal, boxId: 40 };

function entityOf({ id }: { id: number }): RestoreRecord {
  return restoreRecordSchema.parse({ record: ExportRecordKind.Entity, id, createdAt: AT });
}

function factOf({
  id,
  subjectEntityId,
  supersededBy,
}: {
  id: number;
  subjectEntityId: number;
  supersededBy: number | null;
}): RestoreRecord {
  return restoreRecordSchema.parse({
    record: ExportRecordKind.Fact,
    id,
    subjectEntityId,
    predicate: 'role',
    objectText: 'lead',
    objectEntityId: null,
    validFrom: '2020-01-01',
    validTo: null,
    supersededBy,
    confidence: 0.5,
    originModel: 'test',
    status: FactStatus.Rejected,
    sourceId: 'source-1',
    evidenceId: null,
    ...SCOPE,
  });
}

describe('restore statements', () => {
  it('orders the records so that what is referenced comes first, keeping the order inside a kind', () => {
    const records = [factOf({ id: 1, subjectEntityId: 1, supersededBy: null }), entityOf({ id: 2 }), entityOf({ id: 1 })];
    expect(restoreOrdered({ records }).map((record) => [record.record, 'id' in record ? record.id : null])).toEqual([
      [ExportRecordKind.Entity, 2],
      [ExportRecordKind.Entity, 1],
      [ExportRecordKind.Fact, 1],
    ]);
  });

  it('asks only for the references that the batch itself does not define', () => {
    const records = [
      entityOf({ id: 1 }),
      factOf({ id: 1, subjectEntityId: 1, supersededBy: null }),
      factOf({ id: 2, subjectEntityId: 9, supersededBy: 3 }),
    ];
    expect(restoreExternalReferences({ records })).toEqual([
      { kind: ExportRecordKind.Box, oldId: 40 },
      { kind: ExportRecordKind.Entity, oldId: 9 },
    ]);
  });

  it('splits into batches by count and sends the records ordered', async () => {
    const records = [factOf({ id: 1, subjectEntityId: 1, supersededBy: null }), entityOf({ id: 1 }), entityOf({ id: 2 })];
    const batches = await restoreBatchesOf({
      records,
      maxRecords: 2,
      digest: { digestOf: async ({ text }) => text, digestOfBytes: async ({ bytes }) => String(bytes.length) },
    });
    expect(batches.map((batch) => batch.map((record) => record.record))).toEqual([
      [ExportRecordKind.Entity, ExportRecordKind.Entity],
      [ExportRecordKind.Fact],
    ]);
  });

  it('restores a source exported before the part links existed, with no part', () => {
    const record = restoreRecordSchema.parse({
      record: ExportRecordKind.Source,
      id: 'source-before-parts',
      mediaType: MediaType.Note,
      contentHash: 'hash-before-parts',
      storageKey: 'raw/source-before-parts',
      ingestedAt: AT,
      ...SCOPE,
      injectionSuspected: 0,
      title: 'Exported before parts',
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      divergences: '[]',
      originalDate: null,
      externalReference: null,
      supersededBy: null,
      text: null,
      queueStatus: null,
      queuedAt: null,
    });
    expect(record).toMatchObject({ record: ExportRecordKind.Source, partOfSourceId: null, partIndex: null });
  });

  it('refuses a record with a field the schema does not know or a status that does not exist', () => {
    const fact = factOf({ id: 1, subjectEntityId: 1, supersededBy: null });
    expect(() => restoreRecordSchema.parse({ ...fact, surprise: 1 })).toThrow();
    expect(() => restoreRecordSchema.parse({ ...fact, status: 'maybe' })).toThrow();
  });

  it('writes a fact that points to a later fact and links them when the target arrives', async () => {
    const database = new NodeSqliteDatabase();
    await database.transaction([
      {
        sql: "INSERT INTO boxes (id, slug, name, domain, sensitivity, created_at) VALUES (40, 'extra', 'Extra', 'work', 'personal', ?)",
        params: [AT],
      },
      {
        sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, box_id, title, intake_model, divergences)
          VALUES ('source-1', 'note', 'hash', 'raw/source-1', ?, 'work', 'personal', 40, 'Title', 'test', '[]')`,
        params: [AT],
      },
      { sql: 'INSERT INTO restore_map (kind, old_id, new_id) VALUES (?, ?, ?)', params: [ExportRecordKind.Box, 40, 40] },
    ]);
    const first = [entityOf({ id: 7 }), factOf({ id: 1, subjectEntityId: 7, supersededBy: 2 })];
    await database.transaction(restoreBatchStatements({ records: first, at: AT }));
    expect(await database.all({ sql: 'SELECT superseded_by AS supersededBy FROM facts_unified', params: [] })).toEqual([
      { supersededBy: null },
    ]);
    expect(await database.all({ sql: 'SELECT COUNT(*) AS total FROM restore_pending', params: [] })).toEqual([{ total: 1 }]);
    await database.transaction(restoreBatchStatements({ records: [factOf({ id: 2, subjectEntityId: 7, supersededBy: null })], at: AT }));
    expect(await database.all({ sql: 'SELECT id, superseded_by AS supersededBy FROM facts_unified ORDER BY id', params: [] })).toEqual([
      { id: 1, supersededBy: 2 },
      { id: 2, supersededBy: null },
    ]);
    expect(await database.all({ sql: 'SELECT COUNT(*) AS total FROM restore_pending', params: [] })).toEqual([{ total: 0 }]);
  });
});

describe('restore record paths', () => {
  const BOX = {
    record: ExportRecordKind.Box,
    id: 1,
    slug: 'work-personal',
    name: 'Work',
    description: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    restricted: 0,
    createdAt: AT,
    archivedAt: null,
  };
  const MEDIA = { record: ExportRecordKind.SourceMedia, sourceId: 'source-1', sha256: 'a'.repeat(64), mime: 'image/png', size: 4 };

  it('accepts a box slug and a media hash in their canonical shape', () => {
    expect(restoreRecordSchema.safeParse(BOX).success).toBe(true);
    expect(restoreRecordSchema.safeParse(MEDIA).success).toBe(true);
  });

  it.each(['../escape', 'Upper', 'under_score', 'a/b', '-lead', 'x'.repeat(65), ''])('refuses the box slug %j', (slug) => {
    expect(restoreRecordSchema.safeParse({ ...BOX, slug }).success).toBe(false);
  });

  it.each(['../../etc/passwd', 'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), ''])('refuses the media hash %j', (sha256) => {
    expect(restoreRecordSchema.safeParse({ ...MEDIA, sha256 }).success).toBe(false);
  });
});
