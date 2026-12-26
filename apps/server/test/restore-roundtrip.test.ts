import { htmlTextPortOf } from '../src/index';
import { createHash } from 'node:crypto';
import { testEnvironment, runInTestObject, runTestObjectAlarm, testWorker } from './adapters/test-worker';
import {
  AgentRole,
  CURRENT_EXPORT_FORMAT,
  Domain,
  ChunkJudgmentStage,
  CandidateReason,
  CandidateStatus,
  ChunkKind,
  EnrichmentStatus,
  EntityKind,
  ExportRecordKind,
  joinExportTextParts,
  MediaType,
  RelationKind,
  FactStatus,
  ReviewOrigin,
  restoreBatchesOf,
  restoreRecordSchema,
  SearchKind,
  segmentsOf,
  Sensitivity,
  Tool,
  type MediaTextExtractor,
  type RestoreRecord,
} from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { sqlIntakeRepository, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MEDIA_ROUTE } from '../src/constants';
import { STRESS_TIMEOUT_MILLISECONDS } from './constants';
import { fakeRecordDigest } from './fake-record-digest';
import { brainOf, withBrain, withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { BrainTable } from './enums';
import { callProtocol, callTool, listTools, obtainToken, ORIGIN_ADDRESS, toolContent, toolError, type ProtocolResponse } from './client';
import { defaultBoxIdOf } from './default-boxes';
import { exportEverything, exportPageOf, type ExportedRecord } from './export-everything';
import { createOwner, type TestOwner } from './owners';
import { testRandom } from './system-random';

type Restored = { restored: number; finished: boolean };

const WINDOW_SHA256 = 'a'.repeat(64);
const OTHER_WINDOW_SHA256 = 'b'.repeat(64);
const CLIENT_BOX = {
  slug: 'client-alpha',
  name: 'Client Alpha',
  description: 'Everything about the alpha client',
  domain: Domain.Work,
  sensitivity: Sensitivity.Secret,
  restricted: true,
};
const ARCHIVED_BOX = { slug: 'old-notes', name: 'Old notes', domain: Domain.Home, sensitivity: Sensitivity.Personal, restricted: false };
const BYTES = new TextEncoder().encode('bytes of the contract photo');
const MEDIA_SHA = createHash('sha256').update(BYTES).digest('hex');
const MEDIA_MIME = 'image/jpeg';
const RENDITION_BYTES = new TextEncoder().encode('frame of the contract photo');
const RENDITION_SHA = createHash('sha256').update(RENDITION_BYTES).digest('hex');
const RENDITION_MIME = 'image/jpeg';
const RENDITION_AT = '2026-12-01T00:00:00.000Z';
const RENDERED_SOURCE_REFERENCE = 'notion:roadmap';
const BATCH_SIZE = 5;
const UNSUPPORTED_EXPORT_VERSION = 3;
const EXPORT_PAGE_LIMIT = 7;
const MISSING_ENTITY_ID = 987654;
const FLOOR_TEXT = 'Cotas da sociedade e minuta do aditivo';
const FLOOR_SOURCE_ID = 'legacy-floor-source';
const LARGE_TEXT_LENGTH = 1000000;
const NORMALIZED_FIELDS = [
  'boxAId',
  'boxBId',
  'boxId',
  'edgeId',
  'entityAId',
  'entityBId',
  'entityId',
  'evidenceId',
  'fromEntityId',
  'handoffId',
  'id',
  'mergeId',
  'objectEntityId',
  'ownerEntityId',
  'subjectEntityId',
  'supersededBy',
  'toEntityId',
];
const REFERENCE_KINDS: Record<string, ExportRecordKind> = {
  boxId: ExportRecordKind.Box,
  entityId: ExportRecordKind.Entity,
  subjectEntityId: ExportRecordKind.Entity,
  objectEntityId: ExportRecordKind.Entity,
  fromEntityId: ExportRecordKind.Entity,
  toEntityId: ExportRecordKind.Entity,
  entityAId: ExportRecordKind.Entity,
  entityBId: ExportRecordKind.Entity,
  boxAId: ExportRecordKind.Box,
  boxBId: ExportRecordKind.Box,
  ownerEntityId: ExportRecordKind.Entity,
  evidenceId: ExportRecordKind.Evidence,
  mergeId: ExportRecordKind.Entity,
  edgeId: ExportRecordKind.Edge,
  handoffId: ExportRecordKind.Handoff,
};
const OWN_ID_KINDS = [
  ExportRecordKind.Box,
  ExportRecordKind.Entity,
  ExportRecordKind.EntityName,
  ExportRecordKind.Alias,
  ExportRecordKind.EdgeOrigin,
  ExportRecordKind.MergedEdgeArchive,
  ExportRecordKind.Evidence,
  ExportRecordKind.Fact,
  ExportRecordKind.Edge,
  ExportRecordKind.Commitment,
  ExportRecordKind.Handoff,
  ExportRecordKind.HandoffPickup,
];

const PEOPLE = [
  { canonical: 'Ana Souza', mention: 'Ana' },
  { canonical: 'Ana Souza', mention: 'A. Souza' },
  { canonical: 'Bruno Lima', mention: 'Bruno' },
];

const ITEMS = [
  {
    externalReference: 'tmp:gone',
    originalDate: '2018-01-01',
    box: 'work-personal',
    sourceType: MediaType.Note,
    title: 'Gone',
    text: 'Zed will be forgotten',
    model: 'importer-test',
    people: [{ canonical: 'Zed Gone', mention: 'Zed' }],
    facts: [{ subject: 'Zed Gone', predicate: 'role', object: 'ghost', validFrom: '2018-01-01', confidence: 0.5 }],
  },
  {
    externalReference: 'notion:roadmap',
    originalDate: '2019-03-04',
    box: 'work-personal',
    sourceType: MediaType.Note,
    title: 'Roadmap',
    text: 'Roadmap for the quarter\nAna leads it with Bruno',
    model: 'importer-test',
    people: PEOPLE,
    facts: [
      {
        subject: 'Ana Souza',
        predicate: 'role',
        object: 'designer',
        validFrom: '2018-01-01',
        validTo: '2019-03-04',
        confidence: 0.5,
        status: 'rejected',
      },
      { subject: 'Ana Souza', predicate: 'role', object: 'product lead', validFrom: '2019-03-04', confidence: 0.9, status: 'accepted' },
      { subject: 'Bruno Lima', predicate: 'works_at', object: 'Acme', validFrom: '2019-03-04', confidence: 0.7 },
    ],
    relationships: [
      {
        from: 'Ana Souza',
        relation: RelationKind.WorksWith,
        to: 'Bruno Lima',
        validFrom: '2019-03-04',
        confidence: 0.8,
        evidence: 'Ana leads it with Bruno',
        status: 'accepted',
      },
      {
        from: 'Bruno Lima',
        relation: RelationKind.ClientOf,
        to: 'Ana Souza',
        label: 'consulting',
        validFrom: '2019-05-01',
        validTo: '2020-05-01',
        confidence: 0.6,
        evidence: 'Bruno buys consulting',
      },
    ],
    dates: [{ iso: '2019-06-01', what: 'Roadmap review' }],
    commitments: [
      { who: 'Ana Souza', what: 'Send the roadmap', due: '2030-01-01', status: 'done' },
      { who: 'Bruno Lima', what: 'Review the roadmap', due: '2030-02-01' },
    ],
    media: [MEDIA_SHA],
  },
  {
    externalReference: 'notion:roadmap',
    originalDate: '2019-03-05',
    box: 'work-personal',
    sourceType: MediaType.Note,
    title: 'Roadmap, revised',
    text: 'Roadmap for the quarter, revised\nAna leads it with Bruno',
    model: 'importer-test',
    people: PEOPLE,
    facts: [{ subject: 'Ana Souza', predicate: 'team', object: 'platform', validFrom: '2019-03-05', confidence: 0.4 }],
  },
  {
    externalReference: 'drive:vault',
    originalDate: '2020-02-02',
    box: CLIENT_BOX.slug,
    sourceType: MediaType.Email,
    title: 'Vault note',
    text: 'Holding company paperwork, nothing else',
    model: 'importer-test',
    url: 'https://example.com/vault',
    people: [{ canonical: 'Ana Souza', mention: 'Ana' }],
  },
  {
    externalReference: 'obsidian:home',
    originalDate: '2021-07-08',
    box: 'home-personal',
    sourceType: MediaType.Note,
    title: 'Garden',
    text: 'Plant the orchids in spring',
    model: 'importer-test',
  },
  {
    externalReference: 'obsidian:archive',
    originalDate: '2022-01-01',
    box: ARCHIVED_BOX.slug,
    sourceType: MediaType.Note,
    title: 'Archive',
    text: 'Notes kept before the box was archived',
    model: 'importer-test',
  },
];

async function tokenOf({ owner }: { owner: TestOwner }): Promise<string> {
  return (await obtainToken({ owner, role: AgentRole.Owner })).access_token;
}

function withoutIdFields({ value }: { value: unknown }): unknown {
  return JSON.parse(JSON.stringify(value, (key, nested: unknown) => (/[iI]d$/.test(key) ? undefined : nested)));
}

async function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<unknown> {
  const response = await callTool({ token, name, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response);
}

async function uploadMedia({ token }: { token: string }): Promise<void> {
  const response = await testWorker.fetch(`${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${MEDIA_SHA}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': MEDIA_MIME, 'content-length': String(BYTES.length) },
    body: BYTES,
  });
  expect(response.ok).toBe(true);
}

function inspectBrain<Result>({ owner, work }: { owner: TestOwner; work: (ports: BrainTestPorts) => Promise<Result> }): Promise<Result> {
  return withBrainPorts({ owner, work });
}

function countOf({ owner, table }: { owner: TestOwner; table: BrainTable }): Promise<number> {
  return inspectBrain({ owner, work: ({ tables }) => tables.countRows({ table }) });
}

async function sourceIdOf({ owner, externalReference }: { owner: TestOwner; externalReference: string }): Promise<string> {
  const sourceId = await inspectBrain({ owner, work: ({ restoreInspection }) => restoreInspection.sourceIdOf({ externalReference }) });
  if (sourceId === null) throw new Error(`No source for ${externalReference}`);
  return sourceId;
}

async function seedExtras({ owner }: { owner: TestOwner }): Promise<void> {
  await withBrainPorts({
    owner,
    work: async ({ repositories, restoreSeeding }) => {
      await restoreSeeding.applyExtras();
      await repositories.unitOfWork.commit({
        operations: [
          repositories.intakeRepository.insertOperation({
            sourceId: FLOOR_SOURCE_ID,
            mediaType: MediaType.Note,
            contentHash: createHash('sha256').update(FLOOR_TEXT).digest('hex'),
            domain: Domain.Home,
            sensitivity: Sensitivity.Personal,
            boxId: defaultBoxIdOf({ domain: Domain.Home, sensitivity: Sensitivity.Personal }),
            at: '2020-01-01T00:00:00.000Z',
            excerpts: segmentsOf({ text: FLOOR_TEXT }),
            title: 'Legacy',
            occurredAt: null,
            url: null,
            intakeModel: 'legacy',
            injectionSuspected: false,
            divergences: [],
            originalDate: null,
            externalReference: null,
          }),
        ],
      });
    },
  });
}

async function seedRendition({ owner }: { owner: TestOwner }): Promise<void> {
  const sourceId = await inspectBrain({
    owner,
    work: ({ restoreInspection }) => restoreInspection.currentSourceIdOf({ externalReference: RENDERED_SOURCE_REFERENCE }),
  });
  if (sourceId === null) throw new Error('rendered source missing');
  await inspectBrain({
    owner,
    work: ({ restoreSeeding }) =>
      restoreSeeding.seedRendition({
        rendition: {
          sourceId,
          originalSha256: MEDIA_SHA,
          originalBytes: BYTES.byteLength,
          renditionSha256: RENDITION_SHA,
          renditionMime: RENDITION_MIME,
          renditionBytes: RENDITION_BYTES.byteLength,
          at: RENDITION_AT,
        },
      }),
  });
}

async function seedBrain({ owner, token }: { owner: TestOwner; token: string }): Promise<void> {
  await call({ token, name: Tool.CreateBox, args: CLIENT_BOX });
  await call({ token, name: Tool.CreateBox, args: ARCHIVED_BOX });
  await uploadMedia({ token });
  const imported = (await call({ token, name: Tool.ImportSources, args: { items: ITEMS } })) as { counts: Record<string, number> };
  expect(imported.counts).toMatchObject({ created: 5, superseded: 1, error: 0 });
  await call({ token, name: Tool.ArchiveBox, args: { slug: ARCHIVED_BOX.slug } });
  await inspectBrain({
    owner,
    work: ({ restoreSeeding }) =>
      restoreSeeding.seedClientRows({
        rows: {
          box: CLIENT_BOX,
          sourceExternalReference: RENDERED_SOURCE_REFERENCE,
          windowSha256: WINDOW_SHA256,
          judgmentKind: ChunkKind.PersonalNote,
          judgmentStage: ChunkJudgmentStage.Full,
        },
      }),
  });
  const linked = await inspectBrain({ owner, work: ({ restoreSeeding }) => restoreSeeding.findLinkablePair() });
  if (linked === null) throw new Error('no pair of entities to link');
  await inspectBrain({ owner, work: ({ restoreSeeding }) => restoreSeeding.seedFriendEdge({ pair: linked }) });
  await call({ token, name: Tool.LinkIdentity, args: { entityAId: linked.entityAId, entityBId: linked.entityBId } });
  const accepted = await inspectBrain({
    owner,
    work: ({ restoreInspection }) => restoreInspection.factIdByObject({ predicate: 'role', objectText: 'product lead' }),
  });
  await call({ token, name: Tool.CorrectFact, args: { factId: accepted, newObject: 'head of product', validFrom: '2020-01-01' } });
  await seedExtras({ owner });
  await call({ token, name: Tool.Forget, args: { sourceId: await sourceIdOf({ owner, externalReference: 'tmp:gone' }) } });
  await seedRendition({ owner });
  const handoff = (await call({
    token,
    name: Tool.Handoff,
    args: {
      title: 'Client alpha handoff',
      goal: 'Close the alpha contract',
      currentState: 'Terms agreed',
      decisions: [],
      nextSteps: ['Sign the contract'],
      openQuestions: [],
      sourceIds: [],
      model: 'seed',
      box: CLIENT_BOX.slug,
      domain: Domain.Work,
      sensitivity: Sensitivity.Secret,
    },
  })) as { handoffId: number };
  await call({ token, name: Tool.ResumeHandoff, args: { handoffId: handoff.handoffId, model: 'seed-reader' } });
}

async function seedJudgedEdges({ owner }: { owner: TestOwner }): Promise<void> {
  const judgedEdges = [
    { validFrom: '2026-01-01', windowIndex: 2, windowSha256: WINDOW_SHA256, kind: ChunkKind.Financial },
    { validFrom: '2026-02-01', windowIndex: 3, windowSha256: OTHER_WINDOW_SHA256, kind: ChunkKind.Code },
  ];
  await inspectBrain({
    owner,
    work: ({ restoreSeeding }) => restoreSeeding.seedJudgedEdges({ sourceExternalReference: RENDERED_SOURCE_REFERENCE, judgedEdges }),
  });
}

function restoreRecordsOf({ exported }: { exported: ExportedRecord[] }): RestoreRecord[] {
  return z.array(restoreRecordSchema).parse(exported);
}

async function pendingSourcesOf({ token }: { token: string }): Promise<number> {
  const status = toolContent(await callTool({ token, name: Tool.Status, args: {} })) as {
    vectorBackfill: { pendingSources: number };
  };
  return status.vectorBackfill.pendingSources;
}

async function restoreAll({
  token,
  records,
  batchSize = BATCH_SIZE,
}: {
  token: string;
  records: RestoreRecord[];
  batchSize?: number;
}): Promise<Restored[]> {
  const batches = await restoreBatchesOf({ records, maxRecords: batchSize, digest: fakeRecordDigest });
  return batches.reduce<Promise<Restored[]>>(async (previous, batch, index) => {
    const done = await previous;
    const isLastBatch = index === batches.length - 1;
    return [
      ...done,
      (await call({ token, name: Tool.RestoreRecords, args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch } })) as Restored,
    ];
  }, Promise.resolve([]));
}

function idsOf({ records, kind }: { records: ExportedRecord[]; kind: ExportRecordKind }): number[] {
  return records.flatMap((record) => {
    if (record.record === kind) return [record.id as number];
    if (kind === ExportRecordKind.Entity && record.record === ExportRecordKind.EntityIdReservation) return [record.entityId as number];
    return [];
  });
}

function ordinalsOf({ records }: { records: ExportedRecord[] }): Map<ExportRecordKind, Map<number, number>> {
  return new Map(OWN_ID_KINDS.map((kind) => [kind, new Map(idsOf({ records, kind }).map((id, index) => [id, index]))]));
}

const LEDGER_ID_KEYS = [
  'id',
  'entity_id',
  'from_entity_id',
  'to_entity_id',
  'box_id',
  'edge_id',
  'evidence_id',
  'subject_entity_id',
  'object_entity_id',
  'owner_entity_id',
];
function withoutLedgerIds({ record }: { record: ExportedRecord }): ExportedRecord {
  if (record.record !== ExportRecordKind.EntityMergeMove) return record;
  const fields: Record<string, unknown> = JSON.parse(record.beforeJson as string);
  const kept = Object.fromEntries(Object.entries(fields).filter(([key]) => !LEDGER_ID_KEYS.includes(key)));
  return { ...record, movedRowId: 0, beforeJson: JSON.stringify(kept) };
}

function normalize({ records: exported }: { records: ExportedRecord[] }): { records: ExportedRecord[]; fields: string[] } {
  const records = exported.map((record) => withoutLedgerIds({ record }));
  const ordinals = ordinalsOf({ records });
  const changed = new Set<string>();
  const normalized = records.map((record) => {
    const entries = Object.entries(record).map(([field, value]): [string, unknown] => {
      const isOwnId = field === 'id' && OWN_ID_KINDS.includes(record.record);
      const isSupersession = field === 'supersededBy' && record.record === ExportRecordKind.Fact && value !== null;
      const kind = isOwnId ? record.record : isSupersession ? ExportRecordKind.Fact : REFERENCE_KINDS[field];
      if (kind === undefined || value === null) return [field, value];
      changed.add(field);
      return [field, `${kind}#${ordinals.get(kind)?.get(value as number)}`];
    });
    return Object.fromEntries(entries) as ExportedRecord;
  });
  return { records: normalized, fields: [...changed].sort() };
}

describe('restore_records', () => {
  it('restores judged edge origins so an ignored edge stays ignored and a visible one stays visible', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    await seedJudgedEdges({ owner: source });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });

    const originKindsOf = (owner: TestOwner) =>
      inspectBrain({ owner, work: ({ restoreInspection }) => restoreInspection.originKindTotals() });
    const sourceKinds = await originKindsOf(source);
    expect(sourceKinds.map((row) => row.kind)).toEqual(expect.arrayContaining([ChunkKind.Code, ChunkKind.Financial]));
    expect(await originKindsOf(target)).toEqual(sourceKinds);
  });

  it('embeds the sources it restored without waiting for another write', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });

    await runTestObjectAlarm(brainOf({ owner: target }));
    expect(await pendingSourcesOf({ token: targetToken })).toBe(0);
  });

  it('restores merge redirects and candidates to the same survivor, and never reuses a dead entity id', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });

    const redirectsOf = (owner: TestOwner) => inspectBrain({ owner, work: ({ restoreInspection }) => restoreInspection.redirectRows() });
    const sourceRedirects = await redirectsOf(source);
    expect(sourceRedirects.length).toBeGreaterThan(0);
    expect(await redirectsOf(target)).toEqual(sourceRedirects);
    expect(await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.redirectsOfLiveEntities() })).toBe(0);

    const freshAndDead = await inspectBrain({
      owner: target,
      work: async ({ restoreInspection, restoreSeeding }) => {
        const deadIds = await restoreInspection.redirectedEntityIds();
        return { freshId: await restoreSeeding.createFreshEntity(), deadIds };
      },
    });
    expect(freshAndDead.deadIds).not.toContain(freshAndDead.freshId);
    expect(freshAndDead.freshId).toBeGreaterThan(Math.max(...freshAndDead.deadIds));
  });

  it('keeps identity_of after export and restore, and unmerging the restored link gives the names back', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const sourceIdentity = await call({
      token: sourceToken,
      name: Tool.IdentityOf,
      args: { box: CLIENT_BOX.slug, entity: 'Ana Souza' },
    });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });
    const targetIdentity = await call({
      token: targetToken,
      name: Tool.IdentityOf,
      args: { box: CLIENT_BOX.slug, entity: 'Ana Souza' },
    });
    expect(withoutIdFields({ value: targetIdentity })).toEqual(withoutIdFields({ value: sourceIdentity }));

    const [redirectedEntityId] = await inspectBrain({
      owner: target,
      work: ({ restoreInspection }) => restoreInspection.ownerApprovedRedirectSources(),
    });
    if (redirectedEntityId === undefined) throw new Error('restored brain has no owner approved redirect');
    await inspectBrain({
      owner: target,
      work: ({ repositories }) =>
        repositories.unitOfWork.commit({
          operations: [repositories.unifiedEntityRepository.unmergeOperation({ mergedEntityId: redirectedEntityId })],
        }),
    });
    expect(
      await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.ownerApprovedRedirectSources() }),
    ).toEqual([]);
    expect(
      await inspectBrain({
        owner: target,
        work: ({ restoreInspection }) => restoreInspection.entityNameTotal({ entityId: redirectedEntityId }),
      }),
    ).not.toBe(0);
  });

  it('refuses a restore whose merge ledger names an entity that is never restored, and writes nothing', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const tampered = original.map((record) => {
      if (record.record !== ExportRecordKind.EntityMergeMove) return record;
      const fields: Record<string, unknown> = JSON.parse(record.beforeJson as string);
      return { ...record, beforeJson: JSON.stringify({ ...fields, entity_id: MISSING_ENTITY_ID }) };
    });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const batches = await restoreBatchesOf({
      records: restoreRecordsOf({ exported: tampered }),
      maxRecords: BATCH_SIZE,
      digest: fakeRecordDigest,
    });
    const errors = await batches.reduce<Promise<(string | null)[]>>(async (previous, batch, index) => {
      const done = await previous;
      const response = await callTool({
        token: targetToken,
        name: Tool.RestoreRecords,
        args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch: index === batches.length - 1 },
      });
      return [...done, toolError(response)];
    }, Promise.resolve([]));

    expect(errors.join('\n')).toContain(`entity ${MISSING_ENTITY_ID}`);
    expect(await countOf({ owner: target, table: BrainTable.EntitiesUnified })).toBe(0);
  });

  it('restores an export into an empty brain so that a second export is identical but for the remapped ids', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const kinds = new Set(original.map((record) => record.record));
    expect([...kinds].sort()).toEqual(Object.values(ExportRecordKind).sort());

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const results = await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });
    expect(results.at(-1)).toMatchObject({ finished: true });
    expect(results.slice(0, -1).every((result) => !result.finished)).toBe(true);
    expect(results.reduce((sum, result) => sum + result.restored, 0)).toBe(original.length);

    const rebuilt = await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT });
    expect(rebuilt).toHaveLength(original.length);
    const before = normalize({ records: original });
    const after = normalize({ records: rebuilt });
    expect(before.fields).toEqual(NORMALIZED_FIELDS);
    expect(after.fields).toEqual(NORMALIZED_FIELDS);
    expect(after.records).toEqual(before.records);
    expect(JSON.stringify(after.records)).toBe(JSON.stringify(before.records));
    expect(JSON.stringify(before.records)).not.toContain('#undefined');
    expect(JSON.stringify(after.records)).not.toContain('#undefined');
    expect(rebuilt.map((record) => record.id).join()).not.toBe(original.map((record) => record.id).join());
    expect((await exportPageOf({ token: targetToken })).counts).toEqual((await exportPageOf({ token: sourceToken })).counts);
  });

  it('restores what the app wrote itself, not only migrated data: import, export, restore into an empty brain gives the same export', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await call({ token: sourceToken, name: Tool.ImportSources, args: { items: ITEMS } });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    expect(original.some((record) => record.record === ExportRecordKind.Fact)).toBe(true);

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });
    const rebuilt = await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT });
    expect(normalize({ records: rebuilt }).records).toEqual(normalize({ records: original }).records);
  });

  it('restores a split text with its parts tied to the original and in order', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    const split = {
      externalReference: 'split:whole',
      originalDate: '2019-03-04',
      box: 'work-personal',
      sourceType: MediaType.Note,
      title: 'Long note',
      text: 'whole text',
      model: 'split-test',
    };
    const parts = [2, 1].map((partIndex) => ({
      externalReference: `split:part-${partIndex}`,
      originalDate: '2019-03-04',
      box: 'work-personal',
      sourceType: MediaType.Note,
      title: `Long note (parte ${partIndex} de 2)`,
      text: `part ${partIndex} text`,
      model: 'split-test',
    }));
    await call({ token: sourceToken, name: Tool.ImportSources, args: { items: [split, ...parts] } });
    const originalId = await sourceIdOf({ owner: source, externalReference: 'split:whole' });
    await inspectBrain({
      owner: source,
      work: ({ restoreSeeding }) =>
        restoreSeeding.linkSplitParts({
          parentSourceId: originalId,
          parts: [
            { externalReference: 'split:part-1', partIndex: 1 },
            { externalReference: 'split:part-2', partIndex: 2 },
          ],
        }),
    });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported }) });

    const restoredParts = await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.splitParts() });
    const restoredOriginalId = await sourceIdOf({ owner: target, externalReference: 'split:whole' });
    expect(restoredParts).toEqual([
      { parent: restoredOriginalId, partIndex: 1 },
      { parent: restoredOriginalId, partIndex: 2 },
    ]);
  });

  it('restores rendered media and its renditions without rendering or extracting them again', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const exportedPreparations = original.filter((record) => record.record === ExportRecordKind.MediaPreparation);
    const exportedRenditions = original.filter((record) => record.record === ExportRecordKind.MediaRendition);
    expect(exportedPreparations).toHaveLength(1);
    expect(exportedRenditions).toHaveLength(1);

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });

    const restoredPreparations = await inspectBrain({
      owner: target,
      work: ({ restoreInspection }) => restoreInspection.preparationRows(),
    });
    expect(restoredPreparations).toEqual([{ originalSha256: MEDIA_SHA, status: 'done', renderedBy: 'server' }]);
    const restoredRenditions = await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.renditionRows() });
    expect(restoredRenditions).toEqual([{ originalSha256: MEDIA_SHA, renditionSha256: RENDITION_SHA }]);

    const calls: string[] = [];
    const refusingPort = {
      isAvailable: true,
      async upload() {
        calls.push('upload');
        throw new Error('container must not be used');
      },
      async start() {
        calls.push('start');
        throw new Error('container must not be used');
      },
      async status() {
        calls.push('status');
        throw new Error('container must not be used');
      },
      async download() {
        calls.push('download');
        throw new Error('container must not be used');
      },
      async tile() {
        calls.push('tile');
        throw new Error('container must not be used');
      },
      async cleanup() {
        calls.push('cleanup');
        throw new Error('container must not be used');
      },
    };
    const refusingExtractor: MediaTextExtractor = {
      async extract() {
        calls.push('extract');
        throw new Error('extraction must not run');
      },
    };
    await runInTestObject(testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(target.ownerId)), (instance) =>
      instance.runMediaExtractionSlice({
        random: testRandom,
        clock: systemClock,
        extractor: refusingExtractor,
        htmlText: htmlTextPortOf(),
        verify: async () => null,
        port: refusingPort,
      }),
    );
    expect(calls).toEqual([]);

    const exportedJobs = (await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT })).filter(
      (record) => record.record === ExportRecordKind.MediaJob,
    );
    expect(exportedJobs).toEqual(original.filter((record) => record.record === ExportRecordKind.MediaJob));
  });

  it('keeps what is lost by an import replay: kinds, superseded history, occurred_at and box state', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const target = await createOwner();
    await restoreAll({ token: await tokenOf({ owner: target }), records: restoreRecordsOf({ exported: original }) });
    expect(
      await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.entityKindsOf({ name: 'Bruno Lima' }) }),
    ).toEqual(['company']);
    expect(await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.supersededSourceTotal() })).toBe(1);
    expect(
      await inspectBrain({
        owner: target,
        work: ({ restoreInspection }) => restoreInspection.sourceDatesOf({ externalReference: 'drive:vault' }),
      }),
    ).toEqual([{ occurredAt: '2018-12-31', originalDate: '2020-02-02' }]);
    expect(
      await inspectBrain({
        owner: target,
        work: ({ restoreInspection }) => restoreInspection.boxFlagsOf({ slugs: [CLIENT_BOX.slug, ARCHIVED_BOX.slug] }),
      }),
    ).toEqual([
      { restricted: 1, archived: 0 },
      { restricted: 0, archived: 1 },
    ]);
    expect(
      await inspectBrain({ owner: target, work: ({ sources }) => sources.existingSourceIds({ sourceIds: [FLOOR_SOURCE_ID] }) }),
    ).toEqual([FLOOR_SOURCE_ID]);
  });

  it('rebuilds the search index and leaves no restore state behind', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });
    const indexOf = ({ owner }: { owner: TestOwner }) =>
      inspectBrain({ owner, work: ({ restoreInspection }) => restoreInspection.searchIndexRows() });
    expect(await indexOf({ owner: target })).toEqual(await indexOf({ owner: source }));
    expect((await indexOf({ owner: target })).length).toBeGreaterThan(0);
    expect((await indexOf({ owner: target })).some((row) => row.kind === SearchKind.Title)).toBe(true);
    expect(await inspectBrain({ owner: target, work: ({ restoreInspection }) => restoreInspection.restoreLeftovers() })).toBe(0);
  });

  it('refuses a brain that already has sources, finished restore included', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const refused = await callTool({
      token: sourceToken,
      name: Tool.RestoreRecords,
      args: { records: records.slice(0, 3), format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    expect(toolError(refused)).toContain('empty brain');
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records });
    const again = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: records.slice(0, 3), format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    expect(toolError(again)).toContain('empty brain');
    expect(await countOf({ owner: target, table: BrainTable.Sources })).toBe(await countOf({ owner: source, table: BrainTable.Sources }));
  });

  it('restores verbatim without the keyword floor, classification or Jev', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const target = await createOwner();
    await restoreAll({ token: await tokenOf({ owner: target }), records });
    const restored = await inspectBrain({
      owner: target,
      work: ({ restoreInspection }) => restoreInspection.sourceBoxOf({ sourceId: FLOOR_SOURCE_ID }),
    });
    expect(restored).toEqual([{ sensitivity: Sensitivity.Personal, domain: Domain.Home }]);
  });

  it('refuses a batch that points at records not restored yet, and writes nothing', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const facts = records.filter((record) => record.record === ExportRecordKind.Fact);
    const refused = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: facts, format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    expect(toolError(refused)).toContain('not restored yet');
    expect(await countOf({ owner: target, table: BrainTable.FactsUnified })).toBe(0);
  });

  it('refuses a restore whose format is malformed or of another version, and writes nothing', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const boxes = records.filter((record) => record.record === ExportRecordKind.Box);
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const malformed = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: boxes, format: { record: 'format' }, isLastBatch: false },
    });
    expect(toolError(malformed)).not.toBeNull();
    const otherVersion = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: boxes, format: { record: 'format', version: UNSUPPORTED_EXPORT_VERSION }, isLastBatch: false },
    });
    expect(toolError(otherVersion)).toContain(`Export format ${UNSUPPORTED_EXPORT_VERSION} is not supported`);
    expect(await countOf({ owner: target, table: BrainTable.Sources })).toBe(0);
  });

  it('discards a restore once a batch is refused, refuses a new attempt without restart, and restores everything when restarted', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const batches = await restoreBatchesOf({ records, digest: fakeRecordDigest, maxRecords: BATCH_SIZE });
    const [firstBatch] = batches;
    if (firstBatch === undefined) throw new Error('The export has no batch');
    const facts = records.filter((record) => record.record === ExportRecordKind.Fact);

    const acceptedFirst = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: firstBatch, format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    expect(toolError(acceptedFirst)).toBeNull();
    const refusedFacts = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: facts, format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    expect(toolError(refusedFacts)).toContain('not restored yet');

    const withoutRestart = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: firstBatch, format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    expect(toolError(withoutRestart)).toBe(SESSION_DISCARDED_REPLY);
    expect(await countOf({ owner: target, table: BrainTable.EntitiesUnified })).toBe(0);
    expect(await countOf({ owner: target, table: BrainTable.Sources })).toBe(0);

    const restarted = await sendSequence({ token: targetToken, batches, restartFirst: true });
    expect(await lastErrorOf({ replies: restarted })).toBeNull();
    expect(restarted.map((reply) => toolError(reply)).every((error) => error === null)).toBe(true);
    expect(await countOf({ owner: target, table: BrainTable.Sources })).toBe(
      records.filter((record) => record.record === ExportRecordKind.Source).length,
    );
  });

  it('refuses a batch whose format differs from the open restore session', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const boxes = records.filter((record) => record.record === ExportRecordKind.Box);
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: boxes, format: CURRENT_EXPORT_FORMAT, isLastBatch: false },
    });
    const legacyBatch = await callTool({ token: targetToken, name: Tool.RestoreRecords, args: { records: boxes, isLastBatch: false } });
    expect(toolError(legacyBatch)).toContain('another export format');
  });

  it('refuses to close a restore whose superseding fact never arrived', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const factIds = records.flatMap((record) =>
      record.record === ExportRecordKind.Fact && record.supersededBy !== null ? [record.supersededBy] : [],
    );
    expect(factIds).toHaveLength(1);
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const withoutTarget = records.filter((record) => !(record.record === ExportRecordKind.Fact && record.id === factIds[0]));
    const batches = await restoreBatchesOf({ records: withoutTarget, digest: fakeRecordDigest });
    const closing = await batches.reduce<Promise<string | null>>(async (previous, batch, index) => {
      await previous;
      const response = await callTool({
        token: targetToken,
        name: Tool.RestoreRecords,
        args: {
          records: batch,
          format: CURRENT_EXPORT_FORMAT,
          isLastBatch: index === batches.length - 1,
        },
      });
      return toolError(response);
    }, Promise.resolve(null));
    expect(closing).toContain('superseding fact');
  });

  it('rejects records with unknown fields, wrong enums or more than the batch bound', async () => {
    const owner = await createOwner();
    const token = await tokenOf({ owner });
    const box = {
      record: 'box',
      id: 99,
      slug: 'extra',
      name: 'Extra',
      description: null,
      domain: 'work',
      sensitivity: 'personal',
      restricted: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      archivedAt: null,
    };
    expect(
      toolError(
        await callTool({
          token,
          name: Tool.RestoreRecords,
          args: { records: [{ ...box, surprise: 1 }], format: CURRENT_EXPORT_FORMAT, isLastBatch: true },
        }),
      ),
    ).toContain('surprise');
    expect(
      toolError(
        await callTool({
          token,
          name: Tool.RestoreRecords,
          args: { records: [{ ...box, domain: 'nowhere' }], format: CURRENT_EXPORT_FORMAT, isLastBatch: true },
        }),
      ),
    ).not.toBeNull();
    expect(
      toolError(
        await callTool({
          token,
          name: Tool.RestoreRecords,
          args: { records: Array.from({ length: 201 }, () => box), format: CURRENT_EXPORT_FORMAT, isLastBatch: true },
        }),
      ),
    ).not.toBeNull();
    expect(await inspectBrain({ owner, work: ({ restoreInspection }) => restoreInspection.boxTotalWithSlug({ slug: 'extra' }) })).toBe(0);
  });

  it('is listed for the owner only and refused to every other role', async () => {
    const owner = await createOwner();
    expect((await listTools({ token: await tokenOf({ owner }) })).map((tool) => tool.name)).toContain(Tool.RestoreRecords);
    const others = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
    for (const role of others) {
      const token = (await obtainToken({ owner, role })).access_token;
      expect((await listTools({ token })).map((tool) => tool.name)).not.toContain(Tool.RestoreRecords);
      const response = await callProtocol({
        token,
        method: 'tools/call',
        params: { name: Tool.RestoreRecords, arguments: { records: [], isLastBatch: true } },
      });
      expect(await response.text()).toContain('not found');
    }
  });
});

const LARGE_SOURCE_BYTES = 2 * 1024 * 1024;
const LARGE_EVIDENCE_BYTES = 2 * 1024 * 1024;
const LARGE_TEXT_UNIT = 'extrato ação 🙂 ';
const LARGE_TEXT_QUEUED_AT = '2026-12-01T00:00:00.000Z';
const TEXT_PART_MISSING_PATTERN = /missing/;
const SESSION_DISCARDED_REPLY =
  'restore session discarded after a refused batch; to start again, send restart: true on the first batch of the new attempt';

function largeTextOf({ bytes }: { bytes: number }): string {
  const unitBytes = new TextEncoder().encode(LARGE_TEXT_UNIT).length;
  return LARGE_TEXT_UNIT.repeat(Math.ceil(bytes / unitBytes));
}

function withLargeTextOf({ records }: { records: ExportedRecord[] }): {
  records: ExportedRecord[];
  sourceId: unknown;
  sourceText: string;
  evidenceQuote: string;
} {
  const sourceText = largeTextOf({ bytes: LARGE_SOURCE_BYTES });
  const evidenceQuote = largeTextOf({ bytes: LARGE_EVIDENCE_BYTES });
  const sourceId = records.find((record) => record.record === ExportRecordKind.Source)?.id;
  const evidenceId = records.find((record) => record.record === ExportRecordKind.Evidence)?.id;
  const large = records.map((record) => {
    if (record.record === ExportRecordKind.Source && record.id === sourceId)
      return { ...record, text: sourceText, queueStatus: EnrichmentStatus.Done, queuedAt: LARGE_TEXT_QUEUED_AT };
    if (record.record === ExportRecordKind.Evidence && record.id === evidenceId) return { ...record, quote: evidenceQuote };
    return record;
  });
  return { records: large, sourceId, sourceText, evidenceQuote };
}

function partOffsetOf({ record }: { record: RestoreRecord }): number | null {
  if (!('textPart' in record)) return null;
  return (record.textPart as { offset: number }).offset;
}

function isLaterPartOf({ record }: { record: RestoreRecord }): boolean {
  const offset = partOffsetOf({ record });
  return offset !== null && offset > 0;
}

function partBatchesOf({ batches }: { batches: RestoreRecord[][] }): RestoreRecord[][] {
  return batches.map((batch) => batch.filter((record) => 'textPart' in record)).filter((batch) => batch.length > 0);
}

function withTamperedText({ record }: { record: RestoreRecord }): RestoreRecord {
  if (!('textPart' in record)) return record;
  const { field } = record.textPart as { field: string };
  const text = (record as Record<string, unknown>)[field];
  if (typeof text !== 'string') throw new Error('Tampering needs a text part');
  return { ...record, [field]: `Z${text.slice(1)}` };
}

async function sendSequence({
  token,
  batches,
  restartFirst,
}: {
  token: string;
  batches: RestoreRecord[][];
  restartFirst?: boolean;
}): Promise<ProtocolResponse[]> {
  return batches.reduce<Promise<ProtocolResponse[]>>(async (previous, batch, index) => {
    const done = await previous;
    const reply = await callTool({
      token,
      name: Tool.RestoreRecords,
      args: {
        records: batch,
        format: CURRENT_EXPORT_FORMAT,
        isLastBatch: index === batches.length - 1,
        restart: index === 0 && restartFirst === true,
      },
    });
    return [...done, reply];
  }, Promise.resolve([]));
}

async function lastErrorOf({ replies }: { replies: ProtocolResponse[] }): Promise<string | null> {
  const [last] = replies.slice(-1);
  return last === undefined ? null : toolError(last);
}

async function firstErrorOf({ replies }: { replies: ProtocolResponse[] }): Promise<string | null> {
  const errors = replies.flatMap((reply) => {
    const error = toolError(reply);
    return error === null ? [] : [error];
  });
  const [first] = errors;
  return first === undefined ? null : first;
}

async function sourcesWithTextOf({ owner, text }: { owner: TestOwner; text: string }): Promise<number> {
  return inspectBrain({ owner, work: ({ restoreInspection }) => restoreInspection.enrichmentTotalWithText({ text }) });
}

describe('restore_records of records above one request', () => {
  it(
    'restores a 2 MB source and a 2 MB evidence byte for byte',
    async () => {
      const source = await createOwner();
      const sourceToken = await tokenOf({ owner: source });
      await seedBrain({ owner: source, token: sourceToken });
      const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
      const { records, sourceText, evidenceQuote } = withLargeTextOf({ records: exported });

      const target = await createOwner();
      const targetToken = await tokenOf({ owner: target });
      await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: records }) });

      const restored = joinExportTextParts({ records: await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT }) });
      expect(restored.find((record) => record.record === ExportRecordKind.Source && record.text === sourceText)).toBeDefined();
      expect(restored.find((record) => record.record === ExportRecordKind.Evidence && record.quote === evidenceQuote)).toBeDefined();
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );

  it(
    'refuses the last batch when a text part of a large source is missing, and restores none of that source',
    async () => {
      const source = await createOwner();
      const sourceToken = await tokenOf({ owner: source });
      await seedBrain({ owner: source, token: sourceToken });
      const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
      const { records, sourceId } = withLargeTextOf({ records: exported });
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: records }), digest: fakeRecordDigest });
      const withGap = batches.map((batch) =>
        batch.filter((record) => !(record.record === ExportRecordKind.Source && record.id === sourceId && isLaterPartOf({ record }))),
      );

      const target = await createOwner();
      const targetToken = await tokenOf({ owner: target });
      const replies = await withGap.reduce<Promise<ProtocolResponse[]>>(async (previous, batch, index) => {
        const done = await previous;
        const reply = await callTool({
          token: targetToken,
          name: Tool.RestoreRecords,
          args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch: index === withGap.length - 1 },
        });
        return [...done, reply];
      }, Promise.resolve([]));

      const [lastReply] = replies.slice(-1);
      expect(lastReply === undefined ? null : toolError(lastReply)).toMatch(TEXT_PART_MISSING_PATTERN);
      const restoredLarge = await inspectBrain({
        owner: target,
        work: ({ restoreInspection }) => restoreInspection.enrichmentTotalLongerThan({ length: LARGE_TEXT_LENGTH }),
      });
      expect(restoredLarge).toBe(0);
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );
  it(
    'accepts a text part sent again on retry and restores the record byte for byte',
    async () => {
      const source = await createOwner();
      const sourceToken = await tokenOf({ owner: source });
      await seedBrain({ owner: source, token: sourceToken });
      const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
      const { records, sourceText } = withLargeTextOf({ records: exported });
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: records }), digest: fakeRecordDigest });
      const retried = batches.flatMap((batch) => (batch.every((record) => 'textPart' in record) ? [batch, batch] : [batch]));

      const target = await createOwner();
      const targetToken = await tokenOf({ owner: target });
      await retried.reduce<Promise<void>>(async (previous, batch, index) => {
        await previous;
        await call({
          token: targetToken,
          name: Tool.RestoreRecords,
          args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch: index === retried.length - 1 },
        });
      }, Promise.resolve());

      const restored = joinExportTextParts({ records: await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT }) });
      expect(restored.filter((record) => record.record === ExportRecordKind.Source && record.text === sourceText)).toHaveLength(1);
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );

  it(
    'refuses a record whose parts do not match its digest, applies nothing, and restores the export when started again',
    async () => {
      const source = await createOwner();
      const sourceToken = await tokenOf({ owner: source });
      await seedBrain({ owner: source, token: sourceToken });
      const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
      const { records, sourceId, sourceText } = withLargeTextOf({ records: exported });
      const subset = records.filter(
        (record) => record.record === ExportRecordKind.Box || (record.record === ExportRecordKind.Source && record.id === sourceId),
      );
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: subset }), digest: fakeRecordDigest });
      const tampered = batches.map((batch) =>
        batch.map((record) => (partOffsetOf({ record }) === 0 ? withTamperedText({ record }) : record)),
      );

      const target = await createOwner();
      const targetToken = await tokenOf({ owner: target });
      const replies = await sendSequence({ token: targetToken, batches: tampered });
      expect(await firstErrorOf({ replies })).toMatch(/digest/);
      expect(await sourcesWithTextOf({ owner: target, text: sourceText })).toBe(0);

      expect(await lastErrorOf({ replies: await sendSequence({ token: targetToken, batches }) })).toBeNull();
      const restored = joinExportTextParts({ records: await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT }) });
      expect(restored.filter((record) => record.record === ExportRecordKind.Source && record.text === sourceText)).toHaveLength(1);
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );

  it(
    'refuses a part that differs from the part already sent at its offset, and restores the export when started again',
    async () => {
      const source = await createOwner();
      const sourceToken = await tokenOf({ owner: source });
      await seedBrain({ owner: source, token: sourceToken });
      const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
      const { records, sourceId, sourceText } = withLargeTextOf({ records: exported });
      const subset = records.filter(
        (record) => record.record === ExportRecordKind.Box || (record.record === ExportRecordKind.Source && record.id === sourceId),
      );
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: subset }), digest: fakeRecordDigest });
      const partBatches = partBatchesOf({ batches });
      const divergentBatches = partBatches.slice(0, 1).map((batch) => batch.map((record) => withTamperedText({ record })));

      const target = await createOwner();
      const targetToken = await tokenOf({ owner: target });
      const replies = await sendSequence({ token: targetToken, batches: [...batches.slice(0, 1), ...divergentBatches] });
      expect(await lastErrorOf({ replies })).toMatch(/disagree/);

      expect(await lastErrorOf({ replies: await sendSequence({ token: targetToken, batches }) })).toBeNull();
      const restored = joinExportTextParts({ records: await exportEverything({ token: targetToken, limit: EXPORT_PAGE_LIMIT }) });
      expect(restored.filter((record) => record.record === ExportRecordKind.Source && record.text === sourceText)).toHaveLength(1);
    },
    STRESS_TIMEOUT_MILLISECONDS,
  );
});

describe('restore_records of a record sent again under the same id', () => {
  it('refuses the batch that changes it, and nothing of that batch is kept', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const records = z.array(restoreRecordSchema).parse(exported);
    const [box] = records.filter((record) => record.record === ExportRecordKind.Box);
    if (box === undefined) throw new Error('The export has no box to change');

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const batches = await restoreBatchesOf({ records, digest: fakeRecordDigest, maxRecords: BATCH_SIZE });
    const [firstBatch] = batches;
    if (firstBatch === undefined) throw new Error('The export has no batch');
    const first = await callTool({ token: targetToken, name: Tool.RestoreRecords, args: { records: firstBatch, isLastBatch: false } });
    expect(toolError(first)).toBeNull();

    const changed = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: { records: [{ ...box, name: `${box.name} (other)` }], isLastBatch: false },
    });
    expect(toolError(changed)).toMatch(/same id/);
  });
});

describe('restore_records of a source sent again under the same id', () => {
  it('refuses a source whose string id is sent again with other content', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const records = z.array(restoreRecordSchema).parse(exported);

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const batches = await restoreBatchesOf({ records, digest: fakeRecordDigest, maxRecords: BATCH_SIZE });
    const sourceBatchIndex = batches.findIndex((batch) => batch.some((record) => record.record === ExportRecordKind.Source));
    const sourceBatch = batches[sourceBatchIndex];
    if (sourceBatch === undefined || sourceBatchIndex === batches.length - 1)
      throw new Error('The export has no source before its last batch');
    await batches.slice(0, sourceBatchIndex + 1).reduce<Promise<void>>(async (previous, batch) => {
      await previous;
      const reply = await callTool({ token: targetToken, name: Tool.RestoreRecords, args: { records: batch, isLastBatch: false } });
      expect(toolError(reply)).toBeNull();
    }, Promise.resolve());

    const resent = await callTool({
      token: targetToken,
      name: Tool.RestoreRecords,
      args: {
        records: sourceBatch.map((record) =>
          record.record === ExportRecordKind.Source ? { ...record, title: `${record.title} (other)` } : record,
        ),
        isLastBatch: false,
      },
    });
    expect(toolError(resent)).toMatch(/same id/);
  });
});

describe('restore_records whose final commit fails', () => {
  it('discards the restore and lets the owner start it again from the first batch', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    const records = z.array(restoreRecordSchema).parse(exported);
    const [original] = records.filter((record) => record.record === ExportRecordKind.Source);
    if (original === undefined) throw new Error('The export has no source to copy');
    const copy = { ...original, id: `${original.id}-copy` };

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const batches = await restoreBatchesOf({ records, digest: fakeRecordDigest, maxRecords: BATCH_SIZE });
    const sendAll = async (sent: RestoreRecord[][]): Promise<ProtocolResponse[]> => sendSequence({ token: targetToken, batches: sent });

    const failed = await sendAll([...batches, [copy]]);
    await expect(lastErrorOf({ replies: failed })).resolves.toMatch(/discarded/);
    const again = await sendAll(batches);
    expect(await lastErrorOf({ replies: again })).toBeNull();
  });
});
