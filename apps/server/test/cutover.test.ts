import {
  AgentRole,
  CURRENT_EXPORT_FORMAT,
  Domain,
  EnrichmentStatus,
  ExportRecordKind,
  RelationKind,
  Sensitivity,
  Tool,
  factIndexText,
  restoreBatchesOf,
  restoreLegacyRecordSchema,
  restoreRecordSchema,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BRAIN_MIGRATIONS, applyBrainSchema } from '@akasha/store-sqlite';
import { STRESS_TIMEOUT_MILLISECONDS } from './constants';
import { queryBrain, withBrain } from './adapters/brain';
import { exportEverything, type ExportedRecord } from './export-everything';
import { callToolWithGrant } from './grant-client';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { createOwner, primaryOwner, type TestOwner } from './owners';
import type { PreviousShapePort } from './previous-shape-port';
import { serverRecordDigest } from '../src/sha256-hex';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import { z } from 'zod';

const WORK = { slug: 'work-personal', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const LEGAL = { slug: 'legal-secret', domain: Domain.Legal, sensitivity: Sensitivity.Secret };
const WORK_MARKERS = ['leads the roadmap review', 'work-personal'];
const LEGAL_MARKERS = ['CLAUSE_SECRET_TERMS', 'legal-secret'];
const WORK_MARKER = 'roadmap review';
const LEGAL_MARKER = 'CLAUSE_SECRET_TERMS';
const PAULO_RELATIONSHIP_MARKER = '"other":"Paulo Reis"';
const SEARCH_LIMIT = 50;

function seedPreviousShape({ storage, previousShape }: { storage: DurableObjectStorage; previousShape: PreviousShapePort }): void {
  previousShape.revert();
  const sources = [
    { id: 'old-work', domain: WORK.domain, sensitivity: WORK.sensitivity, text: 'Marta Dias leads the roadmap review with Paulo Reis' },
    {
      id: 'old-legal',
      domain: LEGAL.domain,
      sensitivity: LEGAL.sensitivity,
      text: 'Marta Dias signs CLAUSE_SECRET_TERMS with Carla Mendes',
    },
  ];
  sources.forEach(({ id, domain, sensitivity, text }) => {
    storage.sql.exec(
      `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences)
      VALUES (?, 'note', ?, ?, '2026-12-01', ?, ?, 0, ?, NULL, NULL, 'test', '[]')`,
      id,
      `hash-${id}`,
      `raw/${id}`,
      domain,
      sensitivity,
      id,
    );
  });
  const entities = [
    { id: 1, name: 'Marta Dias', domain: WORK.domain, sensitivity: WORK.sensitivity, source: 'old-work' },
    { id: 2, name: 'Paulo Reis', domain: WORK.domain, sensitivity: WORK.sensitivity, source: 'old-work' },
    { id: 3, name: 'Marta Dias', domain: LEGAL.domain, sensitivity: LEGAL.sensitivity, source: 'old-legal' },
    { id: 4, name: 'Carla Mendes', domain: LEGAL.domain, sensitivity: LEGAL.sensitivity, source: 'old-legal' },
  ];
  entities.forEach(({ id, name, domain, sensitivity, source }) => {
    storage.sql.exec(
      'INSERT INTO entities (id, canonical_name, kind, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      name,
      'person',
      domain,
      sensitivity,
      source,
    );
  });
  const facts = [
    {
      id: 1,
      subjectId: 1,
      subjectName: 'Marta Dias',
      object: 'leads the roadmap review',
      source: 'old-work',
      domain: WORK.domain,
      sensitivity: WORK.sensitivity,
    },
    {
      id: 2,
      subjectId: 3,
      subjectName: 'Marta Dias',
      object: 'signs CLAUSE_SECRET_TERMS',
      source: 'old-legal',
      domain: LEGAL.domain,
      sensitivity: LEGAL.sensitivity,
    },
  ];
  facts.forEach(({ id, subjectId, subjectName, object, source, domain, sensitivity }) => {
    storage.sql.exec(
      `INSERT INTO facts (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity)
      VALUES (?, ?, 'role', ?, NULL, '2026-01-01', NULL, NULL, 0.9, 'test', 'accepted', ?, NULL, ?, ?)`,
      id,
      subjectId,
      object,
      source,
      domain,
      sensitivity,
    );
    storage.sql.exec(
      'INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)',
      factIndexText({ subjectName, predicate: 'role', object }),
      'fact',
      id,
      source,
      domain,
      sensitivity,
    );
  });
  storage.sql.exec(
    `INSERT INTO edges (id, from_entity_id, to_entity_id, relation, weight, first_seen, last_seen, domain, sensitivity)
    VALUES (1, 1, 2, ?, 1, '2026-01-01', '2026-01-01', ?, ?)`,
    RelationKind.WorksWith,
    WORK.domain,
    WORK.sensitivity,
  );
  storage.sql.exec(
    `INSERT INTO edges (id, from_entity_id, to_entity_id, relation, weight, first_seen, last_seen, domain, sensitivity)
    VALUES (2, 3, 4, ?, 1, '2026-01-01', '2026-01-01', ?, ?)`,
    RelationKind.WorksWith,
    LEGAL.domain,
    LEGAL.sensitivity,
  );
  storage.sql.exec(
    `INSERT INTO commitments (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity)
    VALUES (3, 'CLAUSE_SECRET_DEADLINE', '2099-01-01', 'open', 'old-legal', NULL, ?, ?)`,
    LEGAL.domain,
    LEGAL.sensitivity,
  );
}

async function readsOf({ owner, allowedBoxes }: { owner: TestOwner; allowedBoxes: string[] }): Promise<string> {
  const search = await callToolWithGrant({
    owner,
    role: AgentRole.Owner,
    allowedBoxes,
    name: Tool.Search,
    args: { terms: ['Marta'], limit: SEARCH_LIMIT },
  });
  const person = await callToolWithGrant({
    owner,
    role: AgentRole.Owner,
    allowedBoxes,
    name: Tool.Person,
    args: { name: 'Marta Dias', limit: SEARCH_LIMIT },
  });
  return JSON.stringify([toolContent(search), toolContent(person)]);
}

function leaksOf({ text, markers }: { text: string; markers: string[] }): string[] {
  return markers.filter((marker) => text.includes(marker));
}

describe('cutover: a brain in the previous shape reads per box after migration', () => {
  it('a connection for box B sees nothing from box A, and A sees nothing from B', async () => {
    await withBrain({
      owner: primaryOwner(),
      work: async (_database, storage, _repositories, { previousShape }) => {
        seedPreviousShape({ storage, previousShape });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
      },
    });
    const workReads = await readsOf({ owner: primaryOwner(), allowedBoxes: [WORK.slug] });
    const legalReads = await readsOf({ owner: primaryOwner(), allowedBoxes: [LEGAL.slug] });
    expect(leaksOf({ text: workReads, markers: LEGAL_MARKERS })).toEqual([]);
    expect(leaksOf({ text: legalReads, markers: WORK_MARKERS })).toEqual([]);
    expect(leaksOf({ text: workReads, markers: WORK_MARKERS })).toEqual(WORK_MARKERS);
    expect(leaksOf({ text: legalReads, markers: LEGAL_MARKERS })).toEqual(LEGAL_MARKERS);
  });
});

async function tokenOf({ owner }: { owner: TestOwner }): Promise<string> {
  return (await obtainToken({ owner, role: AgentRole.Owner })).access_token;
}

async function restoreInto({ token, exported }: { token: string; exported: ExportedRecord[] }): Promise<void> {
  const records = z.array(restoreRecordSchema).parse(exported);
  const batches = await restoreBatchesOf({ records, digest: serverRecordDigest });
  await batches.reduce<Promise<void>>(async (previous, batch, index) => {
    await previous;
    const response = await callTool({
      token,
      name: Tool.RestoreRecords,
      args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch: index === batches.length - 1 },
    });
    expect(toolError(response)).toBeNull();
  }, Promise.resolve());
}

describe('cutover: export v2 and restore give the same reads per box', () => {
  it('a remembered fact and the migrated data read the same after export, wipe and restore', async () => {
    await withBrain({
      owner: primaryOwner(),
      work: async (_database, storage, _repositories, { previousShape }) => {
        seedPreviousShape({ storage, previousShape });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
      },
    });
    const sourceToken = await tokenOf({ owner: primaryOwner() });
    const remembered = await callTool({
      token: sourceToken,
      name: Tool.Remember,
      args: {
        sourceType: 'note',
        title: 'Clause',
        model: 'test',
        text: 'Marta Dias confirms CLAUSE_SECRET_NEW with Carla Mendes',
        box: LEGAL.slug,
        domain: LEGAL.domain,
        sensitivity: LEGAL.sensitivity,
      },
    });
    expect(toolError(remembered)).toBeNull();
    const before = {
      work: await readsOf({ owner: primaryOwner(), allowedBoxes: [WORK.slug] }),
      legal: await readsOf({ owner: primaryOwner(), allowedBoxes: [LEGAL.slug] }),
    };

    const exported = await exportEverything({ token: sourceToken, limit: 100 });
    const restored = await createOwner();
    await restoreInto({ token: await tokenOf({ owner: restored }), exported });
    const after = {
      work: await readsOf({ owner: restored, allowedBoxes: [WORK.slug] }),
      legal: await readsOf({ owner: restored, allowedBoxes: [LEGAL.slug] }),
    };

    expect(leaksOf({ text: after.work, markers: LEGAL_MARKERS })).toEqual([]);
    expect(leaksOf({ text: after.legal, markers: WORK_MARKERS })).toEqual([]);
    expect(leaksOf({ text: after.legal, markers: ['CLAUSE_SECRET_NEW'] })).toEqual(['CLAUSE_SECRET_NEW']);
    expect(normalizedIdsOf({ text: after.work })).toEqual(normalizedIdsOf({ text: before.work }));
    expect(normalizedIdsOf({ text: after.legal })).toEqual(normalizedIdsOf({ text: before.legal }));
  });
});

function normalizedIdsOf({ text }: { text: string }): string {
  return text
    .replace(/"timings":\{[^}]*\},?/g, '')
    .replace(/"score":\s*[0-9.e-]+/g, '"score":"#"')
    .replace(/"(entityId|id|boxId)":\s*[0-9]+/g, '"$1":"#"');
}

describe('cutover: a headerless v1 export of the old brain restores to the same reads', () => {
  it('restores with no format and reads the same per box', async () => {
    await withBrain({
      owner: primaryOwner(),
      work: async (_database, storage, _repositories, { previousShape }) => {
        seedPreviousShape({ storage, previousShape });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS });
      },
    });
    const sourceToken = await tokenOf({ owner: primaryOwner() });
    const before = {
      work: await readsOf({ owner: primaryOwner(), allowedBoxes: [WORK.slug] }),
      legal: await readsOf({ owner: primaryOwner(), allowedBoxes: [LEGAL.slug] }),
    };
    const legacy = z.array(restoreLegacyRecordSchema).parse(v1ExportFixture);

    const restored = await createOwner();
    const targetToken = await tokenOf({ owner: restored });
    const batches = await restoreBatchesOf({ records: z.array(restoreLegacyRecordSchema).parse(legacy), digest: serverRecordDigest });
    await batches.reduce<Promise<void>>(async (previous, batch, index) => {
      await previous;
      const response = await callTool({
        token: targetToken,
        name: Tool.RestoreRecords,
        args: { records: batch, isLastBatch: index === batches.length - 1 },
      });
      expect(toolError(response)).toBeNull();
    }, Promise.resolve());
    const after = {
      work: await readsOf({ owner: restored, allowedBoxes: [WORK.slug] }),
      legal: await readsOf({ owner: restored, allowedBoxes: [LEGAL.slug] }),
    };

    expect(leaksOf({ text: after.work, markers: LEGAL_MARKERS })).toEqual([]);
    expect(leaksOf({ text: after.legal, markers: WORK_MARKERS })).toEqual([]);
    expect(leaksOf({ text: after.work, markers: [WORK_MARKER] })).toEqual([WORK_MARKER]);
    expect(leaksOf({ text: after.legal, markers: [LEGAL_MARKER] })).toEqual([LEGAL_MARKER]);
    expect(after.work).toContain(PAULO_RELATIONSHIP_MARKER);
  });
});

const LARGE_LEGACY_SOURCE_ID = 'old-work';
const LARGE_LEGACY_TEXT = 'extrato ação 🙂 '.repeat(100_000);
const LEGACY_QUEUED_AT = '2026-12-01T00:00:00.000Z';

describe('cutover: a format 1 export restores a record above one request in parts', () => {
  it(
    'restores a 2 MB legacy source byte for byte',
    async () => {
      const legacy = z
        .array(restoreLegacyRecordSchema)
        .parse(
          v1ExportFixture.map((record) =>
            record.record === ExportRecordKind.Source && record.id === LARGE_LEGACY_SOURCE_ID
              ? { ...record, text: LARGE_LEGACY_TEXT, queueStatus: EnrichmentStatus.Done, queuedAt: LEGACY_QUEUED_AT }
              : record,
          ),
        );
      const restored = await createOwner();
      const targetToken = await tokenOf({ owner: restored });
      const batches = await restoreBatchesOf({ records: legacy, digest: serverRecordDigest });
      expect(batches.flat().some((record) => 'textPart' in record)).toBe(true);
      await batches.reduce<Promise<void>>(async (previous, batch, index) => {
        await previous;
        const response = await callTool({
          token: targetToken,
          name: Tool.RestoreRecords,
          args: { records: batch, isLastBatch: index === batches.length - 1 },
        });
        expect(toolError(response)).toBeNull();
      }, Promise.resolve());

      const stored = await queryBrain({
        owner: restored,
        sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?',
        params: [LARGE_LEGACY_SOURCE_ID],
      });
      expect(stored).toEqual([{ text: LARGE_LEGACY_TEXT }]);
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );
});
