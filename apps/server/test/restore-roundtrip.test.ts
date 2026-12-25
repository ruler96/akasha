import { createHash } from 'node:crypto';
import { testEnvironment, runInTestObject, testWorker } from './adapters/test-worker';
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
  systemClock,
} from '@akasha/core';
import { sqlIntakeRepository, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MEDIA_ROUTE } from '../src/constants';
import { STRESS_TIMEOUT_MILLISECONDS } from './constants';
import { serverRecordDigest } from '../src/sha256-hex';
import { queryBrain, withBrain } from './adapters/brain';
import { callProtocol, callTool, listTools, obtainToken, ORIGIN_ADDRESS, toolContent, toolError, type ProtocolResponse } from './client';
import { defaultBoxIdOf } from './default-boxes';
import { exportEverything, exportPageOf, type ExportedRecord } from './export-everything';
import { createOwner, type TestOwner } from './owners';
import { testRandom } from './system-random';

type Restored = { restored: number; finished: boolean };
type Row = Record<string, unknown>;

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
const MAX_BACKFILL_POLLS = 200;
const BACKFILL_POLL_MILLISECONDS = 50;
const BATCH_SIZE = 5;
const UNSUPPORTED_EXPORT_VERSION = 3;
const EXPORT_PAGE_LIMIT = 7;
const MISSING_ENTITY_ID = 987654;
const FLOOR_TEXT = 'Cotas da sociedade e minuta do aditivo';
const FLOOR_SOURCE_ID = 'legacy-floor-source';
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

function rowsOf({ owner, sql, params = [] }: { owner: TestOwner; sql: string; params?: (string | number)[] }): Promise<Row[]> {
  return queryBrain({ owner, sql, params });
}

async function idOf({ owner, sql, params = [] }: { owner: TestOwner; sql: string; params?: (string | number)[] }): Promise<number> {
  const [row] = await rowsOf({ owner, sql, params });
  expect(row).toBeDefined();
  return Number(Object.values(row as Row)[0]);
}

async function seedExtras({ owner }: { owner: TestOwner }): Promise<void> {
  await withBrain({
    owner,
    work: async (database) => {
      await database.run({ sql: "UPDATE entity_names SET kind = 'company' WHERE name = 'Bruno Lima'", params: [] });
      await database.run({
        sql: `INSERT INTO evidence_unified (source_id, kind, quote, entity_id, domain, sensitivity, box_id)
          SELECT s.id, 'mention', 'Bruno', e.entity_id, s.domain, s.sensitivity, s.box_id FROM sources s JOIN entity_names e ON e.box_id = s.box_id
          WHERE s.external_reference = 'notion:roadmap' AND s.superseded_by IS NULL AND e.name = 'Bruno Lima'`,
        params: [],
      });
      await database.run({
        sql: `UPDATE facts_unified SET object_entity_id = (SELECT entity_id FROM entity_names WHERE name = 'Ana Souza' AND box_id = facts_unified.box_id),
          evidence_id = (SELECT id FROM evidence_unified WHERE source_id = facts_unified.source_id AND kind = 'excerpt' ORDER BY id LIMIT 1)
          WHERE predicate = 'works_at'`,
        params: [],
      });
      await database.run({
        sql: `UPDATE commitments_unified SET evidence_id = (SELECT id FROM evidence_unified WHERE source_id = commitments_unified.source_id AND kind = 'excerpt' ORDER BY id LIMIT 1)
          WHERE status = 'open'`,
        params: [],
      });
      await database.run({
        sql: "UPDATE sources SET occurred_at = '2018-12-31', injection_suspected = 1, divergences = '[\"higher_sensitivity\"]' WHERE external_reference = 'drive:vault'",
        params: [],
      });
      await database.run({
        sql: "UPDATE enrichment_queue SET status = 'done' WHERE source_id IN (SELECT id FROM sources WHERE title = 'Garden')",
        params: [],
      });
      await sqlUnitOfWork({ database }).commit({
        operations: [
          sqlIntakeRepository({ database }).insertOperation({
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
  const [source] = await rowsOf({
    owner,
    sql: 'SELECT id FROM sources WHERE external_reference = ? AND superseded_by IS NULL',
    params: [RENDERED_SOURCE_REFERENCE],
  });
  const sourceId = String(source?.id);
  await withBrain({
    owner,
    work: async (database) => {
      await database.transaction([
        {
          sql: 'INSERT OR IGNORE INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)',
          params: [RENDITION_SHA, RENDITION_MIME, RENDITION_BYTES.byteLength, RENDITION_AT],
        },
        { sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: [sourceId, RENDITION_SHA] },
        {
          sql: 'INSERT OR IGNORE INTO media_renditions (original_sha256, rendition_sha256) VALUES (?, ?)',
          params: [MEDIA_SHA, RENDITION_SHA],
        },
      ]);
      await database.run({
        sql: `INSERT INTO media_preparations (original_sha256, status, attempts, uploaded_bytes, next_attempt_at, last_error, rendered_by, updated_at)
          VALUES (?, 'done', 0, ?, ?, NULL, 'server', ?)`,
        params: [MEDIA_SHA, BYTES.byteLength, RENDITION_AT, RENDITION_AT],
      });
      await database.run({
        sql: "UPDATE media_jobs SET status = 'rendered', updated_at = ? WHERE source_id = ? AND sha256 = ?",
        params: [RENDITION_AT, sourceId, MEDIA_SHA],
      });
    },
  });
}

async function seedBrain({ owner, token }: { owner: TestOwner; token: string }): Promise<void> {
  await call({ token, name: Tool.CreateBox, args: CLIENT_BOX });
  await call({ token, name: Tool.CreateBox, args: ARCHIVED_BOX });
  await uploadMedia({ token });
  const imported = (await call({ token, name: Tool.ImportSources, args: { items: ITEMS } })) as { counts: Record<string, number> };
  expect(imported.counts).toMatchObject({ created: 5, superseded: 1, error: 0 });
  await call({ token, name: Tool.ArchiveBox, args: { slug: ARCHIVED_BOX.slug } });
  await withBrain({
    owner,
    work: async (database) => {
      const clientBox = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [CLIENT_BOX.slug] });
      const source = await database.first<{ id: string }>({
        sql: 'SELECT id FROM sources WHERE external_reference = ? AND superseded_by IS NULL',
        params: [RENDERED_SOURCE_REFERENCE],
      });
      await database.run({ sql: "INSERT INTO entities_unified (created_at) VALUES ('2020-01-01T00:00:00.000Z')", params: [] });
      const clientEntity = await database.first<{ id: number }>({ sql: 'SELECT MAX(id) AS id FROM entities_unified', params: [] });
      if (clientBox === null || source === null || clientEntity === null) throw new Error('client seed rows missing');
      await database.run({
        sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
          VALUES (?, 0, ?, ?, 0, ?, 'test', 'v1', '2020-01-01T00:00:00.000Z')`,
        params: [source.id, WINDOW_SHA256, ChunkKind.PersonalNote, ChunkJudgmentStage.Full],
      });
      await database.run({
        sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
          VALUES (?, 'Ana Souza', 'ana souza', ?, ?, '2020-01-01T00:00:00.000Z', ?, ?, ?)`,
        params: [clientEntity.id, EntityKind.Person, source.id, CLIENT_BOX.domain, CLIENT_BOX.sensitivity, clientBox.id],
      });
      await database.run({ sql: "INSERT INTO entities_unified (created_at) VALUES ('2020-01-01T00:00:00.000Z')", params: [] });
      const doraEntity = await database.first<{ id: number }>({ sql: 'SELECT MAX(id) AS id FROM entities_unified', params: [] });
      await database.run({ sql: "INSERT INTO entities_unified (created_at) VALUES ('2020-01-01T00:00:00.000Z')", params: [] });
      const nunesEntity = await database.first<{ id: number }>({ sql: 'SELECT MAX(id) AS id FROM entities_unified', params: [] });
      if (doraEntity === null || nunesEntity === null) throw new Error('candidate seed entities missing');
      await database.transaction([
        {
          sql: "INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id) VALUES (?, 'Dora Nunes', 'dora nunes', ?, ?, '2020-01-01T00:00:00.000Z', ?, ?, ?)",
          params: [doraEntity.id, EntityKind.Person, source.id, CLIENT_BOX.domain, CLIENT_BOX.sensitivity, clientBox.id],
        },
        {
          sql: "INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id) VALUES (?, 'D. Nunes', 'd nunes', ?, ?, '2020-01-01T00:00:00.000Z', ?, ?, ?)",
          params: [nunesEntity.id, EntityKind.Person, source.id, CLIENT_BOX.domain, CLIENT_BOX.sensitivity, clientBox.id],
        },
        {
          sql: 'INSERT INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status) VALUES (?, ?, ?, ?, ?, ?)',
          params: [
            Math.min(doraEntity.id, nunesEntity.id),
            clientBox.id,
            Math.max(doraEntity.id, nunesEntity.id),
            clientBox.id,
            CandidateReason.AliasOnly,
            CandidateStatus.Pending,
          ],
        },
      ]);
    },
  });
  const linked = await withBrain({
    owner,
    work: (database) =>
      database.first<{ entityAId: number; entityBId: number }>({
        sql: `SELECT work.entity_id AS entityAId, client.entity_id AS entityBId FROM entity_names work JOIN entity_names client ON client.normalized_name = work.normalized_name
          WHERE work.normalized_name = 'ana souza' AND work.box_id <> client.box_id AND work.entity_id <> client.entity_id ORDER BY work.entity_id LIMIT 1`,
        params: [],
      }),
  });
  if (linked === null) throw new Error('no pair of entities to link');
  await withBrain({
    owner,
    work: async (database) => {
      const source = await database.first<{ id: string; box_id: number; domain: string; sensitivity: string }>({
        sql: "SELECT id, box_id, domain, sensitivity FROM sources WHERE external_reference IS NOT 'tmp:gone' ORDER BY id LIMIT 1",
        params: [],
      });
      if (source === null) throw new Error('link seed source missing');
      await database.run({
        sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
          VALUES (?, ?, ?, NULL, '2026-01-01', NULL, 0.9, 'test', ?, 'quote', ?, ?, ?, ?, ?)`,
        params: [
          linked.entityAId,
          linked.entityBId,
          RelationKind.Friend,
          FactStatus.Accepted,
          source.id,
          ReviewOrigin.Owner,
          source.domain,
          source.sensitivity,
          source.box_id,
        ],
      });
    },
  });
  await call({ token, name: Tool.LinkIdentity, args: { entityAId: linked.entityAId, entityBId: linked.entityBId } });
  const accepted = await idOf({
    owner,
    sql: "SELECT id FROM facts_unified WHERE predicate = 'role' AND object_text = 'product lead'",
  });
  await call({ token, name: Tool.CorrectFact, args: { factId: accepted, newObject: 'head of product', validFrom: '2020-01-01' } });
  await seedExtras({ owner });
  const [gone] = await rowsOf({ owner, sql: "SELECT id FROM sources WHERE external_reference = 'tmp:gone'" });
  await call({ token, name: Tool.Forget, args: { sourceId: gone?.id } });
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
  await withBrain({
    owner,
    work: async (database) => {
      const source = await database.first<{ id: string; box_id: number; domain: string; sensitivity: string }>({
        sql: 'SELECT id, box_id, domain, sensitivity FROM sources WHERE external_reference = ? AND superseded_by IS NULL',
        params: [RENDERED_SOURCE_REFERENCE],
      });
      const entities = await database.all<{ id: number }>({ sql: 'SELECT id FROM entities_unified ORDER BY id LIMIT 2', params: [] });
      const [fromEntity, toEntity] = entities;
      if (source === null || fromEntity === undefined || toEntity === undefined) throw new Error('judged edge seed rows missing');
      await database.transaction(
        judgedEdges.flatMap((judged) => [
          {
            sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
              VALUES (?, ?, ?, NULL, ?, NULL, 0.9, 'test', ?, 'quote', ?, ?, ?, ?, ?)`,
            params: [
              fromEntity.id,
              toEntity.id,
              RelationKind.Friend,
              judged.validFrom,
              FactStatus.Accepted,
              source.id,
              ReviewOrigin.Owner,
              source.domain,
              source.sensitivity,
              source.box_id,
            ],
          },
          {
            sql: `INSERT INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
              VALUES (?, ?, ?, ?, 0, ?, 'test', 'v1', '2020-01-01T00:00:00.000Z')`,
            params: [source.id, judged.windowIndex, judged.windowSha256, judged.kind, ChunkJudgmentStage.Full],
          },
          {
            sql: 'INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES ((SELECT MAX(id) FROM edges_unified), ?, ?, ?)',
            params: [source.id, judged.windowIndex, judged.windowSha256],
          },
        ]),
      );
    },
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

async function pendingSourcesAfterBackfill({ token }: { token: string }): Promise<number> {
  return Array.from({ length: MAX_BACKFILL_POLLS }).reduce<Promise<number>>(async (previous, _, index) => {
    const current = await previous;
    if (current === 0 || index === MAX_BACKFILL_POLLS - 1) return current;
    await new Promise((resolve) => setTimeout(resolve, BACKFILL_POLL_MILLISECONDS));
    return pendingSourcesOf({ token });
  }, pendingSourcesOf({ token }));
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
  const batches = await restoreBatchesOf({ records, maxRecords: batchSize, digest: serverRecordDigest });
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

    const originKindsOf = (owner: TestOwner): Promise<Row[]> =>
      rowsOf({
        owner,
        sql: 'SELECT kind, injection_signal AS injectionSignal, COUNT(*) AS total FROM edge_origin_kinds GROUP BY kind, injection_signal ORDER BY kind',
      });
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

    expect(await pendingSourcesAfterBackfill({ token: targetToken })).toBe(0);
  });

  it('restores merge redirects and candidates to the same survivor, and never reuses a dead entity id', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const original = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported: original }) });

    const redirectsOf = (owner: TestOwner): Promise<Row[]> =>
      rowsOf({
        owner,
        sql: `SELECT r.merge_origin AS mergeOrigin, r.review_state AS reviewState,
          (SELECT GROUP_CONCAT(name) FROM entity_names WHERE entity_id = r.to_entity_id) AS survivorNames
          FROM entity_redirects r ORDER BY survivorNames`,
      });
    const sourceRedirects = await redirectsOf(source);
    expect(sourceRedirects.length).toBeGreaterThan(0);
    expect(await redirectsOf(target)).toEqual(sourceRedirects);
    expect(
      await rowsOf({
        owner: target,
        sql: 'SELECT COUNT(*) AS total FROM entity_redirects r JOIN entities_unified e ON e.id = r.from_entity_id',
      }),
    ).toEqual([{ total: 0 }]);

    const freshAndDead = await withBrain({
      owner: target,
      work: async (database) => {
        const dead = await database.all<{ id: number }>({ sql: 'SELECT from_entity_id AS id FROM entity_redirects', params: [] });
        await database.run({ sql: "INSERT INTO entities_unified (created_at) VALUES ('2020-01-01T00:00:00.000Z')", params: [] });
        const fresh = await database.first<{ id: number }>({ sql: 'SELECT MAX(id) AS id FROM entities_unified', params: [] });
        if (fresh === null) throw new Error('fresh entity missing');
        return { freshId: fresh.id, deadIds: dead.map((row) => row.id) };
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

    const [redirect] = await rowsOf({
      owner: target,
      sql: "SELECT from_entity_id AS fromEntityId FROM entity_redirects WHERE merge_origin = 'owner_approved'",
    });
    if (redirect === undefined) throw new Error('restored brain has no owner approved redirect');
    await withBrain({
      owner: target,
      work: (database, _storage, repositories) =>
        sqlUnitOfWork({ database }).commit({
          operations: [repositories.unifiedEntityRepository.unmergeOperation({ mergedEntityId: redirect.fromEntityId as number })],
        }),
    });
    expect(
      await rowsOf({
        owner: target,
        sql: "SELECT COUNT(*) AS total FROM entity_redirects WHERE merge_origin = 'owner_approved'",
      }),
    ).toEqual([{ total: 0 }]);
    expect(
      await rowsOf({
        owner: target,
        sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE entity_id = ?',
        params: [redirect.fromEntityId as number],
      }),
    ).not.toEqual([{ total: 0 }]);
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
      digest: serverRecordDigest,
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
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM entities_unified' })).toEqual([{ total: 0 }]);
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
    const [original] = await rowsOf({ owner: source, sql: "SELECT id FROM sources WHERE external_reference = 'split:whole'" });
    const originalId = String(original?.id);
    await withBrain({
      owner: source,
      work: async (database) => {
        await database.run({
          sql: "UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE external_reference = 'split:part-1'",
          params: [originalId, 1],
        });
        await database.run({
          sql: "UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE external_reference = 'split:part-2'",
          params: [originalId, 2],
        });
      },
    });

    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const exported = await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT });
    await restoreAll({ token: targetToken, records: restoreRecordsOf({ exported }) });

    const restoredParts = await rowsOf({
      owner: target,
      sql: "SELECT part_of_source_id AS parent, part_index AS partIndex FROM sources WHERE external_reference LIKE 'split:part-%' ORDER BY part_index",
    });
    const [restoredOriginal] = await rowsOf({ owner: target, sql: "SELECT id FROM sources WHERE external_reference = 'split:whole'" });
    expect(restoredParts).toEqual([
      { parent: restoredOriginal?.id, partIndex: 1 },
      { parent: restoredOriginal?.id, partIndex: 2 },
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

    const restoredPreparations = await rowsOf({
      owner: target,
      sql: 'SELECT original_sha256 AS originalSha256, status, rendered_by AS renderedBy FROM media_preparations',
    });
    expect(restoredPreparations).toEqual([{ originalSha256: MEDIA_SHA, status: 'done', renderedBy: 'server' }]);
    const restoredRenditions = await rowsOf({
      owner: target,
      sql: 'SELECT original_sha256 AS originalSha256, rendition_sha256 AS renditionSha256 FROM media_renditions',
    });
    expect(restoredRenditions).toEqual([{ originalSha256: MEDIA_SHA, renditionSha256: RENDITION_SHA }]);

    const calls: string[] = [];
    const refusingPort = {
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
    expect(await rowsOf({ owner: target, sql: "SELECT kind FROM entity_names WHERE name = 'Bruno Lima'" })).toEqual([{ kind: 'company' }]);
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM sources WHERE superseded_by IS NOT NULL' })).toEqual([
      { total: 1 },
    ]);
    expect(
      await rowsOf({
        owner: target,
        sql: "SELECT occurred_at AS occurredAt, original_date AS originalDate FROM sources WHERE external_reference = 'drive:vault'",
      }),
    ).toEqual([{ occurredAt: '2018-12-31', originalDate: '2020-02-02' }]);
    expect(
      await rowsOf({
        owner: target,
        sql: "SELECT restricted, archived_at IS NOT NULL AS archived FROM boxes WHERE slug IN ('client-alpha', 'old-notes') ORDER BY slug",
      }),
    ).toEqual([
      { restricted: 1, archived: 0 },
      { restricted: 0, archived: 1 },
    ]);
    expect(await rowsOf({ owner: target, sql: 'SELECT id FROM sources WHERE id = ?', params: [FLOOR_SOURCE_ID] })).toEqual([
      { id: FLOOR_SOURCE_ID },
    ]);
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
      rowsOf({ owner, sql: 'SELECT text, kind, source_id AS sourceId FROM search_index ORDER BY kind, text' });
    expect(await indexOf({ owner: target })).toEqual(await indexOf({ owner: source }));
    expect((await indexOf({ owner: target })).length).toBeGreaterThan(0);
    expect((await indexOf({ owner: target })).some((row) => row.kind === SearchKind.Title)).toBe(true);
    const leftovers = await rowsOf({
      owner: target,
      sql: 'SELECT (SELECT COUNT(*) FROM restore_session) + (SELECT COUNT(*) FROM restore_map) + (SELECT COUNT(*) FROM restore_pending) AS total',
    });
    expect(leftovers).toEqual([{ total: 0 }]);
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
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM sources' })).toEqual(
      await rowsOf({ owner: source, sql: 'SELECT COUNT(*) AS total FROM sources' }),
    );
  });

  it('restores verbatim without the keyword floor, classification or Jev', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const target = await createOwner();
    await restoreAll({ token: await tokenOf({ owner: target }), records });
    const restored = await rowsOf({
      owner: target,
      sql: 'SELECT sensitivity, domain FROM sources WHERE id = ?',
      params: [FLOOR_SOURCE_ID],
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
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM facts_unified' })).toEqual([{ total: 0 }]);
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
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM sources' })).toEqual([{ total: 0 }]);
  });

  it('discards a restore once a batch is refused, refuses a new attempt without restart, and restores everything when restarted', async () => {
    const source = await createOwner();
    const sourceToken = await tokenOf({ owner: source });
    await seedBrain({ owner: source, token: sourceToken });
    const records = restoreRecordsOf({ exported: await exportEverything({ token: sourceToken, limit: EXPORT_PAGE_LIMIT }) });
    const target = await createOwner();
    const targetToken = await tokenOf({ owner: target });
    const batches = await restoreBatchesOf({ records, digest: serverRecordDigest, maxRecords: BATCH_SIZE });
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
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM entities_unified' })).toEqual([{ total: 0 }]);
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM sources' })).toEqual([{ total: 0 }]);

    const restarted = await sendSequence({ token: targetToken, batches, restartFirst: true });
    expect(await lastErrorOf({ replies: restarted })).toBeNull();
    expect(restarted.map((reply) => toolError(reply)).every((error) => error === null)).toBe(true);
    expect(await rowsOf({ owner: target, sql: 'SELECT COUNT(*) AS total FROM sources' })).toEqual([
      { total: records.filter((record) => record.record === ExportRecordKind.Source).length },
    ]);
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
    const batches = await restoreBatchesOf({ records: withoutTarget, digest: serverRecordDigest });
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
    expect(await rowsOf({ owner, sql: "SELECT COUNT(*) AS total FROM boxes WHERE slug = 'extra'" })).toEqual([{ total: 0 }]);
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

async function sourcesWithTextOf({ owner, text }: { owner: TestOwner; text: string }): Promise<Row[]> {
  return rowsOf({ owner, sql: 'SELECT COUNT(*) AS total FROM enrichment_queue WHERE text = ?', params: [text] });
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
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: records }), digest: serverRecordDigest });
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
      const restoredLarge = await rowsOf({
        owner: target,
        sql: 'SELECT COUNT(*) AS total FROM enrichment_queue WHERE length(text) > 1000000',
      });
      expect(restoredLarge).toEqual([{ total: 0 }]);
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
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: records }), digest: serverRecordDigest });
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
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: subset }), digest: serverRecordDigest });
      const tampered = batches.map((batch) =>
        batch.map((record) => (partOffsetOf({ record }) === 0 ? withTamperedText({ record }) : record)),
      );

      const target = await createOwner();
      const targetToken = await tokenOf({ owner: target });
      const replies = await sendSequence({ token: targetToken, batches: tampered });
      expect(await firstErrorOf({ replies })).toMatch(/digest/);
      expect(await sourcesWithTextOf({ owner: target, text: sourceText })).toEqual([{ total: 0 }]);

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
      const batches = await restoreBatchesOf({ records: restoreRecordsOf({ exported: subset }), digest: serverRecordDigest });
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
    const batches = await restoreBatchesOf({ records, digest: serverRecordDigest, maxRecords: BATCH_SIZE });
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
    const batches = await restoreBatchesOf({ records, digest: serverRecordDigest, maxRecords: BATCH_SIZE });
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
    const batches = await restoreBatchesOf({ records, digest: serverRecordDigest, maxRecords: BATCH_SIZE });
    const sendAll = async (sent: RestoreRecord[][]): Promise<ProtocolResponse[]> => sendSequence({ token: targetToken, batches: sent });

    const failed = await sendAll([...batches, [copy]]);
    await expect(lastErrorOf({ replies: failed })).resolves.toMatch(/discarded/);
    const again = await sendAll(batches);
    expect(await lastErrorOf({ replies: again })).toBeNull();
  });
});
