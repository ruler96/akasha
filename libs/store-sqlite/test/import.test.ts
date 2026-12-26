import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  EXPORT_REFERENCE_PREFIX,
  ExportRecordKind,
  FactStatus,
  IMPORT_BATCH_MAX_BYTES,
  IMPORT_BATCH_MAX_ITEMS,
  importBatchBytes,
  importBatchesOf,
  MediaType,
  replayOf,
  segmentsOf,
  type ExportRecord,
  boxScopeOf,
} from '@akasha/core';
import { registeredMediaStatement, registerMediaStatement, supersedeSourceStatements } from '../src/import-statements';
import { insertFactStatements, intakeStatements } from '../src/graph-statements';
import { acceptProposedStatements, currentSourceByReferenceStatement, proposedBySourceStatement } from '../src/import-repository';
import { boxIdBySlug, CAREER_BOX, seedBoxes } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const OWNER = scopeOf({ role: AgentRole.Owner });
const OUTSIDER = scopeOf({ role: AgentRole.Health });
const SHA = 'b'.repeat(64);

let database: NodeSqliteDatabase;
let boxId: number;

async function addSource({ id, reference, text }: { id: string; reference: string | null; text: string }): Promise<void> {
  await database.transaction([
    ...intakeStatements({
      sourceId: id,
      mediaType: MediaType.Note,
      contentHash: createHash('sha256').update(text).digest('hex'),
      domain: CAREER_BOX.domain,
      sensitivity: CAREER_BOX.sensitivity,
      boxId,
      at: NOW,
      excerpts: segmentsOf({ text }),
      title: id,
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate: '2018-01-01',
      externalReference: reference,
    }),
    ...insertFactStatements({
      entity: { entityId: 0 },
      predicate: 'note',
      object: text,
      validFrom: '2026-01-01',
      confidence: 1,
      originModel: 'test',
      status: FactStatus.Proposed,
      sourceId: id,
      domain: CAREER_BOX.domain,
      sensitivity: CAREER_BOX.sensitivity,
      boxId,
      indexText: text,
    }),
  ]);
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX] });
  boxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
  await database.transaction([
    { sql: 'INSERT INTO entities_unified (id, created_at) VALUES (0, ?)', params: [NOW] },
    {
      sql: "INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id) VALUES (0, 'Anyone', 'anyone', 'person', 'none', ?, 'work', 'personal', ?)",
      params: [NOW, boxId],
    },
  ]);
});

describe('provenance in the sources table', () => {
  it('finds the current version of an external reference and lets only one version be current', async () => {
    await addSource({ id: 'old', reference: 'notion:1', text: 'first version' });
    expect(await database.first(currentSourceByReferenceStatement({ boxId, externalReference: 'notion:1' }))).toMatchObject({ id: 'old' });
    await expect(addSource({ id: 'rival', reference: 'notion:1', text: 'rival version' })).rejects.toThrow();
    await database.transaction([...supersedeSourceStatements({ previousSourceId: 'old', sourceId: 'new' })]);
    expect(await database.first(currentSourceByReferenceStatement({ boxId, externalReference: 'notion:1' }))).toBeNull();
    await addSource({ id: 'new', reference: 'notion:1', text: 'second version' });
    expect(await database.first(currentSourceByReferenceStatement({ boxId, externalReference: 'notion:1' }))).toMatchObject({ id: 'new' });
  });

  it('supersedes by rejecting only the proposals of the old version', async () => {
    await addSource({ id: 'old', reference: 'notion:1', text: 'first version' });
    await addSource({ id: 'other', reference: 'notion:2', text: 'another note' });
    await database.run({ sql: "UPDATE facts_unified SET status = 'accepted' WHERE source_id = 'other'", params: [] });
    await database.transaction(supersedeSourceStatements({ previousSourceId: 'old', sourceId: 'new' }));
    expect(await database.all({ sql: 'SELECT source_id AS sourceId, status FROM facts_unified ORDER BY id', params: [] })).toEqual([
      { sourceId: 'old', status: 'rejected' },
      { sourceId: 'other', status: 'accepted' },
    ]);
  });

  it('keeps the media registered once and lists which hashes are known', async () => {
    await database.transaction([
      registerMediaStatement({ sha256: SHA, mime: 'image/png', size: 4, at: NOW }),
      registerMediaStatement({ sha256: SHA, mime: 'image/jpeg', size: 9, at: NOW }),
    ]);
    expect(await database.all(registeredMediaStatement({ sha256s: [SHA, 'c'.repeat(64)] }))).toEqual([{ sha256: SHA }]);
    expect(await database.all({ sql: 'SELECT mime, size FROM media', params: [] })).toEqual([{ mime: 'image/png', size: 4 }]);
  });
});

describe('bulk acceptance', () => {
  beforeEach(async () => {
    await addSource({ id: 'a', reference: 'notion:a', text: 'alpha note' });
    await addSource({ id: 'b', reference: 'drive:b', text: 'bravo note' });
    await addSource({ id: 'c', reference: null, text: 'charlie note' });
  });

  it('counts and accepts by prefix, by ids, or both, never beyond the selection', async () => {
    const byPrefix = { sourceIds: [], externalReferencePrefix: 'notion:' };
    expect(
      (
        await database.all<{ sourceId: string }>(proposedBySourceStatement({ boxScope: boxScopeOf({ scope: OWNER }), selection: byPrefix }))
      ).map((row) => row.sourceId),
    ).toEqual(['a']);
    const both = { sourceIds: ['c'], externalReferencePrefix: 'drive:' };
    await database.transaction(acceptProposedStatements({ boxScope: boxScopeOf({ scope: OWNER }), selection: both }));
    expect(await database.all({ sql: 'SELECT source_id AS sourceId, status FROM facts_unified ORDER BY id', params: [] })).toEqual([
      { sourceId: 'a', status: 'proposed' },
      { sourceId: 'b', status: 'accepted' },
      { sourceId: 'c', status: 'accepted' },
    ]);
  });

  it('matches the prefix literally and sees only what the scope sees', async () => {
    const wildcard = { sourceIds: [], externalReferencePrefix: '%' };
    expect(await database.all(proposedBySourceStatement({ boxScope: boxScopeOf({ scope: OWNER }), selection: wildcard }))).toEqual([]);
    const everything = { sourceIds: ['a', 'b', 'c'], externalReferencePrefix: null };
    expect(await database.all(proposedBySourceStatement({ boxScope: boxScopeOf({ scope: OUTSIDER }), selection: everything }))).toEqual([]);
    await database.transaction(acceptProposedStatements({ boxScope: boxScopeOf({ scope: OUTSIDER }), selection: everything }));
    expect(await database.all({ sql: "SELECT COUNT(*) AS total FROM facts_unified WHERE status = 'proposed'", params: [] })).toEqual([
      { total: 3 },
    ]);
  });
});

describe('batches of import items', () => {
  it('splits by item count and keeps the order', () => {
    const items = Array.from({ length: IMPORT_BATCH_MAX_ITEMS + 1 }, (_, index) => ({ index }));
    const batches = importBatchesOf({ items });
    expect(batches.map((batch) => batch.length)).toEqual([IMPORT_BATCH_MAX_ITEMS, 1]);
    expect(batches.flat()).toEqual(items);
  });

  it('splits by bytes and gives an oversized item a batch of its own', () => {
    const heavy = { text: 'x'.repeat(Math.floor(IMPORT_BATCH_MAX_BYTES * 0.6)) };
    const oversized = { text: 'y'.repeat(IMPORT_BATCH_MAX_BYTES + 1) };
    const batches = importBatchesOf({ items: [heavy, heavy, heavy, oversized] });
    expect(batches.map((batch) => batch.length)).toEqual([1, 1, 1, 1]);
    expect(importBatchBytes({ items: [heavy] })).toBeLessThanOrEqual(IMPORT_BATCH_MAX_BYTES);
    expect(importBatchBytes({ items: [oversized] })).toBeGreaterThan(IMPORT_BATCH_MAX_BYTES);
  });

  it('answers no batch for no item', () => {
    expect(importBatchesOf({ items: [] })).toEqual([]);
  });
});

function recordOf({ kind, fields }: { kind: ExportRecordKind; fields: Record<string, unknown> }): ExportRecord {
  return { record: kind, ...fields };
}

const BOX_RECORD = recordOf({
  kind: ExportRecordKind.Box,
  fields: { id: 1, slug: 'career', name: 'Career', description: null, domain: 'work', sensitivity: 'personal', restricted: 0 },
});

function sourceRecord({ id, overrides = {} }: { id: string; overrides?: Record<string, unknown> }): ExportRecord {
  return recordOf({
    kind: ExportRecordKind.Source,
    fields: {
      id,
      mediaType: 'note',
      ingestedAt: '2026-12-01T10:00:00.000Z',
      boxId: 1,
      title: id,
      occurredAt: null,
      url: null,
      intakeModel: 'claude-app',
      originalDate: null,
      externalReference: null,
      supersededBy: null,
      text: `text of ${id}`,
      ...overrides,
    },
  });
}

describe('replay of an export', () => {
  it('turns current sources into items, with a reference of its own when the source had none', () => {
    const { items } = replayOf({
      records: [BOX_RECORD, sourceRecord({ id: 'one' }), sourceRecord({ id: 'two', overrides: { externalReference: 'notion:2' } })],
    });
    expect(items.map((item) => item.externalReference)).toEqual([`${EXPORT_REFERENCE_PREFIX}one`, 'notion:2']);
    expect(items[0]).toMatchObject({ box: 'career', title: 'one', text: 'text of one', model: 'claude-app', sourceType: 'note' });
  });

  it('takes the original date from the provenance, then the occurrence, then the ingestion', () => {
    const { items } = replayOf({
      records: [
        BOX_RECORD,
        sourceRecord({ id: 'a', overrides: { originalDate: '2015-01-02', occurredAt: '2016-01-01' } }),
        sourceRecord({ id: 'b', overrides: { occurredAt: '2016-01-01' } }),
        sourceRecord({ id: 'c' }),
      ],
    });
    expect(items.map((item) => item.originalDate)).toEqual(['2015-01-02', '2016-01-01', '2026-12-01']);
  });

  it('leaves out superseded versions and the media that belongs to them', () => {
    const media = (sourceId: string) =>
      recordOf({ kind: ExportRecordKind.SourceMedia, fields: { sourceId, sha256: SHA, mime: 'image/png', size: 3 } });
    const replay = replayOf({
      records: [
        BOX_RECORD,
        sourceRecord({ id: 'old', overrides: { supersededBy: 'new' } }),
        sourceRecord({ id: 'new' }),
        media('old'),
        media('new'),
      ],
    });
    expect(replay.items.map((item) => item.title)).toEqual(['new']);
    expect(replay.media.map((entry) => entry.sourceId)).toEqual(['new']);
    expect(replay.items[0]?.media).toEqual([SHA]);
  });

  it('refuses a source without text and a source in an unknown box', () => {
    expect(() => replayOf({ records: [BOX_RECORD, sourceRecord({ id: 'empty', overrides: { text: null } })] })).toThrow('has no text');
    expect(() => replayOf({ records: [BOX_RECORD, sourceRecord({ id: 'lost', overrides: { boxId: 9 } })] })).toThrow(
      'Box 9 is not in the export',
    );
  });

  it('replays a v2 export whose entities take their names from entity_name records', () => {
    const { items } = replayOf({
      records: [
        BOX_RECORD,
        sourceRecord({ id: 'one' }),
        recordOf({ kind: ExportRecordKind.Entity, fields: { id: 1, createdAt: '2026-01-01' } }),
        recordOf({
          kind: ExportRecordKind.EntityName,
          fields: {
            entityId: 1,
            name: 'Ana Souza',
            normalizedName: 'ana souza',
            kind: 'person',
            originSourceId: 'one',
            createdAt: '2026-01-01',
            domain: 'work',
            sensitivity: 'personal',
            boxId: 1,
          },
        }),
        recordOf({
          kind: ExportRecordKind.Fact,
          fields: {
            subjectEntityId: 1,
            predicate: 'role',
            objectText: 'lead',
            validFrom: '2020-01-01',
            validTo: null,
            confidence: 0.9,
            status: 'accepted',
            sourceId: 'one',
          },
        }),
      ],
    });
    const [item] = items;
    expect(item?.people).toContainEqual({ canonical: 'Ana Souza', mention: 'Ana Souza' });
    expect(item?.facts[0]).toMatchObject({ subject: 'Ana Souza', object: 'lead' });
  });

  it('carries facts, relationships and commitments with their status and the names of their entities', () => {
    const entity = (id: number, name: string) =>
      recordOf({
        kind: ExportRecordKind.Entity,
        fields: { id, canonicalName: name, entityKind: 'person', originSourceId: 'one', boxId: 1 },
      });
    const { items } = replayOf({
      records: [
        BOX_RECORD,
        sourceRecord({ id: 'one' }),
        entity(1, 'Ana Souza'),
        entity(2, 'Bruno Lima'),
        recordOf({ kind: ExportRecordKind.Alias, fields: { alias: 'Ana', entityId: 1 } }),
        recordOf({
          kind: ExportRecordKind.Fact,
          fields: {
            subjectEntityId: 1,
            predicate: 'role',
            objectText: 'lead',
            validFrom: '2020-01-01',
            validTo: '2021-01-01',
            confidence: 0.9,
            status: 'accepted',
            sourceId: 'one',
          },
        }),
        recordOf({
          kind: ExportRecordKind.Edge,
          fields: {
            fromEntityId: 1,
            toEntityId: 2,
            relation: 'works_with',
            label: null,
            validFrom: '2020-01-01',
            validTo: null,
            confidence: 0.5,
            status: 'rejected',
            evidence: 'quote',
            sourceId: 'one',
          },
        }),
        recordOf({
          kind: ExportRecordKind.Commitment,
          fields: { ownerEntityId: 2, description: 'Call', dueDate: '2030-01-01', status: 'done', sourceId: 'one' },
        }),
      ],
    });
    const [item] = items;
    expect(item?.facts).toEqual([
      {
        subject: 'Ana Souza',
        predicate: 'role',
        object: 'lead',
        validFrom: '2020-01-01',
        validTo: '2021-01-01',
        confidence: 0.9,
        status: 'accepted',
      },
    ]);
    expect(item?.relationships).toEqual([
      {
        from: 'Ana Souza',
        relation: 'works_with',
        to: 'Bruno Lima',
        validFrom: '2020-01-01',
        confidence: 0.5,
        evidence: 'quote',
        status: 'rejected',
      },
    ]);
    expect(item?.commitments).toEqual([{ who: 'Bruno Lima', what: 'Call', due: '2030-01-01', status: 'done' }]);
    expect(item?.people).toEqual(
      expect.arrayContaining([
        { canonical: 'Ana Souza', mention: 'Ana Souza' },
        { canonical: 'Ana Souza', mention: 'Ana' },
        { canonical: 'Bruno Lima', mention: 'Bruno Lima' },
      ]),
    );
  });
});
