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
import { systemClock } from '@akasha/clock-adapters';
import { describe, expect, it } from 'vitest';
import { BRAIN_MIGRATIONS, applyBrainSchema } from '@akasha/store-sqlite';
import { STRESS_TIMEOUT_MILLISECONDS } from './constants';
import { withBrain, withBrainPorts } from './adapters/brain';
import { exportEverything, type ExportedRecord } from './export-everything';
import { callToolWithGrant } from './grant-client';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { createOwner, primaryOwner, type TestOwner } from './owners';
import type { PreviousShapePort } from './previous-shape-port';
import { fakeRecordDigest } from './fake-record-digest';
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

function seedPreviousShape({ previousShape }: { previousShape: PreviousShapePort }): void {
  previousShape.revert();
  previousShape.seedLegacyRows({
    rows: {
      sources: [
        { id: 'old-work', domain: WORK.domain, sensitivity: WORK.sensitivity },
        { id: 'old-legal', domain: LEGAL.domain, sensitivity: LEGAL.sensitivity },
      ],
      entities: [
        { id: 1, name: 'Marta Dias', domain: WORK.domain, sensitivity: WORK.sensitivity, sourceId: 'old-work' },
        { id: 2, name: 'Paulo Reis', domain: WORK.domain, sensitivity: WORK.sensitivity, sourceId: 'old-work' },
        { id: 3, name: 'Marta Dias', domain: LEGAL.domain, sensitivity: LEGAL.sensitivity, sourceId: 'old-legal' },
        { id: 4, name: 'Carla Mendes', domain: LEGAL.domain, sensitivity: LEGAL.sensitivity, sourceId: 'old-legal' },
      ],
      facts: [
        {
          id: 1,
          subjectId: 1,
          object: 'leads the roadmap review',
          indexText: factIndexText({ subjectName: 'Marta Dias', predicate: 'role', object: 'leads the roadmap review' }),
          sourceId: 'old-work',
          domain: WORK.domain,
          sensitivity: WORK.sensitivity,
        },
        {
          id: 2,
          subjectId: 3,
          object: 'signs CLAUSE_SECRET_TERMS',
          indexText: factIndexText({ subjectName: 'Marta Dias', predicate: 'role', object: 'signs CLAUSE_SECRET_TERMS' }),
          sourceId: 'old-legal',
          domain: LEGAL.domain,
          sensitivity: LEGAL.sensitivity,
        },
      ],
      edges: [
        { id: 1, fromEntityId: 1, toEntityId: 2, relation: RelationKind.WorksWith, domain: WORK.domain, sensitivity: WORK.sensitivity },
        { id: 2, fromEntityId: 3, toEntityId: 4, relation: RelationKind.WorksWith, domain: LEGAL.domain, sensitivity: LEGAL.sensitivity },
      ],
      commitments: [
        {
          ownerEntityId: 3,
          description: 'CLAUSE_SECRET_DEADLINE',
          dueDate: '2099-01-01',
          sourceId: 'old-legal',
          domain: LEGAL.domain,
          sensitivity: LEGAL.sensitivity,
        },
      ],
    },
  });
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
        seedPreviousShape({ previousShape });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS, clock: systemClock });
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
  const batches = await restoreBatchesOf({ records, digest: fakeRecordDigest });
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
        seedPreviousShape({ previousShape });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS, clock: systemClock });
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
        seedPreviousShape({ previousShape });
        applyBrainSchema({ storage, migrations: BRAIN_MIGRATIONS, clock: systemClock });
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
    const batches = await restoreBatchesOf({ records: z.array(restoreLegacyRecordSchema).parse(legacy), digest: fakeRecordDigest });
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
      const batches = await restoreBatchesOf({ records: legacy, digest: fakeRecordDigest });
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

      const stored = await withBrainPorts({
        owner: restored,
        work: ({ sources }) => sources.enrichmentTextOf({ sourceId: LARGE_LEGACY_SOURCE_ID }),
      });
      expect(stored).toBe(LARGE_LEGACY_TEXT);
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );
});
