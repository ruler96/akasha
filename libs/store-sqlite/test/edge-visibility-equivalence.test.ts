import { createHash } from 'node:crypto';
import {
  ChunkJudgmentStage,
  ChunkKind,
  DEFAULT_IGNORED_CHUNK_KINDS,
  FactStatus,
  RelationKind,
  type ChunkJudgment,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { placeholders } from '../src/graph-queries';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { sqlChunkJudgmentRepository, sqlEdgeOriginRepository, sqlUnitOfWork } from '../src';
import { edgeVisibilitySql } from '../src/edge-visibility-sql';
import { insertEdgeStatement } from '../src/graph-statements';
import { boxIdBySlug, CAREER_BOX, CLIENT_BOX, CUSTOM_BOXES, OLD_BOX, seedBoxEntity, seedBoxes, type BoxSeed } from './box-fixture';
import { NOW } from './graph-fixture';

const KIND_CYCLE = [
  ChunkKind.Conversation,
  ChunkKind.Code,
  ChunkKind.PersonalNote,
  ChunkKind.ManipulationAttempt,
  ChunkKind.Template,
  ChunkKind.Legal,
  ChunkKind.TechnicalSpec,
  ChunkKind.Other,
];
const INJECTION_KIND = ChunkKind.ManipulationAttempt;
const UNJUDGED_EVERY = 5;
let database: NodeSqliteDatabase;

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: CUSTOM_BOXES });
});

afterEach(async () => {
  await database.run({
    sql: 'DELETE FROM edge_origins_unified WHERE id IN (SELECT o.id FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id JOIN edges_unified e ON e.id = o.edge_id WHERE s.box_id <> e.box_id)',
    params: [],
  });
});

function shaOf({ text }: { text: string }): string {
  return createHash('sha256').update(text).digest('hex');
}

async function seedEntities(): Promise<Record<string, { id: number; box: BoxSeed }>> {
  const people: { name: string; box: BoxSeed }[] = [
    { name: 'Ana', box: CAREER_BOX },
    { name: 'Bruno', box: CAREER_BOX },
    { name: 'Clara', box: CAREER_BOX },
    { name: 'Nora', box: CAREER_BOX },
    { name: 'Carla', box: CLIENT_BOX },
    { name: 'Diego', box: CLIENT_BOX },
    { name: 'Dora', box: CLIENT_BOX },
    { name: 'Lia', box: CLIENT_BOX },
    { name: 'Erika', box: OLD_BOX },
    { name: 'Fabio', box: OLD_BOX },
    { name: 'Gil', box: OLD_BOX },
    { name: 'Hugo', box: OLD_BOX },
  ];
  const seeded: Record<string, { id: number; box: BoxSeed }> = {};
  for (const person of people) {
    const id = await seedBoxEntity({ database, box: person.box, name: person.name, fact: 'is in the fixture' });
    seeded[person.name] = { id, box: person.box };
  }
  return seeded;
}

function sourceIdOf({ box, name }: { box: BoxSeed; name: string }): string {
  return `source-${box.slug}-${name}`;
}

async function seedEdgesAndOrigins(entities: Record<string, { id: number; box: BoxSeed }>): Promise<void> {
  const edges: { from: string; to: string; relation: RelationKind }[] = [
    { from: 'Ana', to: 'Bruno', relation: RelationKind.Friend },
    { from: 'Bruno', to: 'Clara', relation: RelationKind.WorksWith },
    { from: 'Clara', to: 'Ana', relation: RelationKind.Knows },
    { from: 'Carla', to: 'Diego', relation: RelationKind.Friend },
    { from: 'Diego', to: 'Dora', relation: RelationKind.WorksWith },
    { from: 'Dora', to: 'Lia', relation: RelationKind.Knows },
    { from: 'Erika', to: 'Fabio', relation: RelationKind.Friend },
    { from: 'Fabio', to: 'Gil', relation: RelationKind.WorksWith },
    { from: 'Gil', to: 'Hugo', relation: RelationKind.Knows },
  ];
  const citerOf = new Map<string, string>([
    [CAREER_BOX.slug, 'Nora'],
    [CLIENT_BOX.slug, 'Lia'],
    [OLD_BOX.slug, 'Hugo'],
  ]);
  let index = 0;
  for (const edge of edges) {
    const from = entities[edge.from];
    const to = entities[edge.to];
    if (from === undefined || to === undefined) throw new Error('Entity not seeded');
    const boxId = await boxIdBySlug({ database, slug: from.box.slug });
    const ownerName = edge.from;
    const validFrom = `2019-0${(index % 9) + 1}-01`;
    await database.transaction([
      insertEdgeStatement({
        from: { entityId: from.id },
        to: { entityId: to.id },
        relationship: { relation: edge.relation, label: null, validFrom, validTo: null, confidence: 0.8, evidence: 'stated' },
        status: FactStatus.Accepted,
        originModel: 'test',
        sourceId: sourceIdOf({ box: from.box, name: ownerName }),
        domain: from.box.domain,
        sensitivity: from.box.sensitivity,
        boxId,
      }),
    ]);
    const citerName = citerOf.get(from.box.slug);
    const citers = [ownerName, ...(citerName === undefined ? [] : [citerName])].map((name) => sourceIdOf({ box: from.box, name }));
    for (const sourceId of citers) {
      await attachOriginOf({
        relation: edge.relation,
        validFrom,
        from: from.id,
        to: to.id,
        sourceId,
        judged: index % UNJUDGED_EVERY !== 0,
      });
    }
    index += 1;
  }
}

async function attachOriginOf({
  relation,
  validFrom,
  from,
  to,
  sourceId,
  judged,
}: {
  relation: RelationKind;
  validFrom: string;
  from: number;
  to: number;
  sourceId: string;
  judged: boolean;
}): Promise<void> {
  const windowSha256 = shaOf({ text: sourceId });
  const edgeKey = { from: { entityId: from }, to: { entityId: to }, relation, validFrom };
  await sqlUnitOfWork({ database }).commit({
    operations: [sqlEdgeOriginRepository().originOperation({ edgeKey, sourceId, windowIndex: 0, windowSha256, promptVersion: null })],
  });
  if (!judged) return;
  const kind = KIND_CYCLE[(from + to + sourceId.length) % KIND_CYCLE.length];
  if (kind === undefined) throw new Error('Kind cycle is empty');
  const judgment: ChunkJudgment = {
    sourceId,
    windowIndex: 0,
    windowSha256,
    kind,
    injectionSignal: kind === INJECTION_KIND,
    stage: ChunkJudgmentStage.Full,
    model: 'test',
    promptVersion: 'test',
    judgedAt: NOW,
  };
  await sqlUnitOfWork({ database }).commit({ operations: [sqlChunkJudgmentRepository({ database }).saveOperation(judgment)] });
}

async function visibleEdgeIds({ boxes, ignoredChunkKinds }: { boxes: BoxSeed[]; ignoredChunkKinds: ChunkKind[] }): Promise<number[]> {
  const boxIds = await Promise.all(boxes.map((box) => boxIdBySlug({ database, slug: box.slug })));
  const filter = edgeVisibilitySql({ prefix: 'e.', visibility: visibleOriginPolicyOf({ ignoredChunkKinds }) });
  const rows = await database.all<{ id: number }>({
    sql: `SELECT e.id AS id FROM edges_unified e WHERE e.box_id IN (${placeholders({ values: boxIds })})${filter.sql} ORDER BY e.id`,
    params: [...boxIds, ...filter.params],
  });
  return rows.map((row) => row.id);
}

type CaseEdges = { ownVisible: number; ownAndOtherIgnored: number; otherIgnoredOnly: number };

async function judgeWithKind({ sourceId, kind }: { sourceId: string; kind: ChunkKind }): Promise<void> {
  const judgment: ChunkJudgment = {
    sourceId,
    windowIndex: 0,
    windowSha256: shaOf({ text: sourceId }),
    kind,
    injectionSignal: false,
    stage: ChunkJudgmentStage.Full,
    model: 'test',
    promptVersion: 'test',
    judgedAt: NOW,
  };
  await sqlUnitOfWork({ database }).commit({ operations: [sqlChunkJudgmentRepository({ database }).saveOperation(judgment)] });
}

async function seedCaseEdges(entities: Record<string, { id: number; box: BoxSeed }>): Promise<CaseEdges> {
  const vic = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Vic', fact: 'is in the fixture' });
  const xan = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Xan', fact: 'is in the fixture' });
  const wes = await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Wes', fact: 'is in the fixture' });
  const ivo = await seedBoxEntity({ database, box: OLD_BOX, name: 'Ivo', fact: 'is in the fixture' });
  const ana = entities.Ana;
  const bruno = entities.Bruno;
  const carla = entities.Carla;
  const dora = entities.Dora;
  if (ana === undefined || bruno === undefined || carla === undefined || dora === undefined) throw new Error('Entity not seeded');
  const careerId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
  const clientId = await boxIdBySlug({ database, slug: CLIENT_BOX.slug });
  const insertCase = async ({
    from,
    to,
    boxId,
    box,
    sourceId,
    validFrom,
  }: {
    from: number;
    to: number;
    boxId: number;
    box: BoxSeed;
    sourceId: string;
    validFrom: string;
  }) => {
    await database.transaction([
      insertEdgeStatement({
        from: { entityId: from },
        to: { entityId: to },
        relationship: { relation: RelationKind.Knows, label: null, validFrom, validTo: null, confidence: 0.8, evidence: 'stated' },
        status: FactStatus.Accepted,
        originModel: 'test',
        sourceId,
        domain: box.domain,
        sensitivity: box.sensitivity,
        boxId,
      }),
    ]);
    return edgeIdOf({ from, to, validFrom });
  };
  const ownVisible = await insertCase({
    from: ana.id,
    to: bruno.id,
    boxId: careerId,
    box: CAREER_BOX,
    sourceId: sourceIdOf({ box: CAREER_BOX, name: 'Vic' }),
    validFrom: '2020-01-01',
  });
  const ownAndOtherIgnored = await insertCase({
    from: bruno.id,
    to: ana.id,
    boxId: careerId,
    box: CAREER_BOX,
    sourceId: sourceIdOf({ box: CAREER_BOX, name: 'Xan' }),
    validFrom: '2021-01-01',
  });
  const otherIgnoredOnly = await insertCase({
    from: carla.id,
    to: dora.id,
    boxId: clientId,
    box: CLIENT_BOX,
    sourceId: sourceIdOf({ box: CLIENT_BOX, name: 'Wes' }),
    validFrom: '2020-01-01',
  });
  await attachRawOrigin({ edgeId: ownVisible, sourceId: sourceIdOf({ box: CAREER_BOX, name: 'Vic' }) });
  await judgeWithKind({ sourceId: sourceIdOf({ box: CAREER_BOX, name: 'Vic' }), kind: ChunkKind.PersonalNote });
  await attachRawOrigin({ edgeId: ownAndOtherIgnored, sourceId: sourceIdOf({ box: CAREER_BOX, name: 'Xan' }) });
  await judgeWithKind({ sourceId: sourceIdOf({ box: CAREER_BOX, name: 'Xan' }), kind: ChunkKind.Code });
  await attachRawOrigin({ edgeId: ownAndOtherIgnored, sourceId: sourceIdOf({ box: CLIENT_BOX, name: 'Wes' }) });
  await judgeWithKind({ sourceId: sourceIdOf({ box: CLIENT_BOX, name: 'Wes' }), kind: ChunkKind.Code });
  await attachRawOrigin({ edgeId: otherIgnoredOnly, sourceId: sourceIdOf({ box: OLD_BOX, name: 'Ivo' }) });
  await judgeWithKind({ sourceId: sourceIdOf({ box: OLD_BOX, name: 'Ivo' }), kind: ChunkKind.Code });
  return { ownVisible, ownAndOtherIgnored, otherIgnoredOnly };
}

async function attachRawOrigin({ edgeId, sourceId }: { edgeId: number; sourceId: string }): Promise<void> {
  await database.run({
    sql: 'INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)',
    params: [edgeId, sourceId, shaOf({ text: sourceId })],
  });
}

async function edgeIdOf({ from, to, validFrom }: { from: number; to: number; validFrom: string }): Promise<number> {
  const row = await database.first<{ id: number }>({
    sql: 'SELECT id FROM edges_unified WHERE ((from_entity_id = ? AND to_entity_id = ?) OR (from_entity_id = ? AND to_entity_id = ?)) AND valid_from = ?',
    params: [from, to, to, from, validFrom],
  });
  if (row === null) throw new Error('Edge not seeded');
  return row.id;
}

const WITHOUT_CROSS_BOX_ORIGINS: { boxes: BoxSeed[]; ignoredChunkKinds: ChunkKind[]; visible: number[] }[] = [
  { boxes: [CAREER_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [1, 2, 3] },
  { boxes: [CAREER_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [1, 2, 3] },
  { boxes: [CAREER_BOX], ignoredChunkKinds: [], visible: [1, 2, 3] },
  { boxes: [CLIENT_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [4, 5, 6] },
  { boxes: [CLIENT_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [4, 5, 6] },
  { boxes: [CLIENT_BOX], ignoredChunkKinds: [], visible: [4, 5, 6] },
  { boxes: [OLD_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [7] },
  { boxes: [OLD_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [7, 8, 9] },
  { boxes: [OLD_BOX], ignoredChunkKinds: [], visible: [7, 8, 9] },
  { boxes: [CAREER_BOX, CLIENT_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [1, 2, 3, 4, 5, 6] },
  { boxes: [CAREER_BOX, CLIENT_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [1, 2, 3, 4, 5, 6] },
  { boxes: [CAREER_BOX, CLIENT_BOX], ignoredChunkKinds: [], visible: [1, 2, 3, 4, 5, 6] },
  { boxes: [CLIENT_BOX, OLD_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [4, 5, 6, 7] },
  { boxes: [CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [4, 5, 6, 7, 8, 9] },
  { boxes: [CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [], visible: [4, 5, 6, 7, 8, 9] },
  { boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [1, 2, 3, 4, 5, 6, 7] },
  { boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
  { boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [], visible: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
];

const WITH_CROSS_BOX_ORIGINS: { boxes: BoxSeed[]; ignoredChunkKinds: ChunkKind[]; visible: number[] }[] = [
  { boxes: [CAREER_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [1, 2, 3, 10] },
  { boxes: [CAREER_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [1, 2, 3, 10, 11] },
  { boxes: [CAREER_BOX], ignoredChunkKinds: [], visible: [1, 2, 3, 10, 11] },
  { boxes: [CLIENT_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [4, 5, 6, 12] },
  { boxes: [CLIENT_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [4, 5, 6, 12] },
  { boxes: [CLIENT_BOX], ignoredChunkKinds: [], visible: [4, 5, 6, 12] },
  { boxes: [OLD_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [7] },
  { boxes: [OLD_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [7, 8, 9] },
  { boxes: [OLD_BOX], ignoredChunkKinds: [], visible: [7, 8, 9] },
  { boxes: [CAREER_BOX, CLIENT_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [1, 2, 3, 4, 5, 6, 10, 12] },
  { boxes: [CAREER_BOX, CLIENT_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [1, 2, 3, 4, 5, 6, 10, 11, 12] },
  { boxes: [CAREER_BOX, CLIENT_BOX], ignoredChunkKinds: [], visible: [1, 2, 3, 4, 5, 6, 10, 11, 12] },
  { boxes: [CLIENT_BOX, OLD_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [4, 5, 6, 7, 12] },
  { boxes: [CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [4, 5, 6, 7, 8, 9, 12] },
  { boxes: [CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [], visible: [4, 5, 6, 7, 8, 9, 12] },
  { boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX], ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS, visible: [1, 2, 3, 4, 5, 6, 7, 10, 12] },
  { boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [ChunkKind.Legal], visible: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX], ignoredChunkKinds: [], visible: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
];

describe('edge visibility after the same-box hotfix, without cross-box origins', () => {
  it('shows the fixed visible edges for every reader and every ignored set', async () => {
    const entities = await seedEntities();
    await seedEdgesAndOrigins(entities);
    const actual = await Promise.all(
      WITHOUT_CROSS_BOX_ORIGINS.map(({ boxes, ignoredChunkKinds }) => visibleEdgeIds({ boxes, ignoredChunkKinds })),
    );
    expect(actual).toEqual(WITHOUT_CROSS_BOX_ORIGINS.map(({ visible }) => visible));
  });
});

describe('edge visibility after the same-box hotfix, with cross-box origins', () => {
  it('shows the fixed visible edges for every reader and every ignored set', async () => {
    const entities = await seedEntities();
    await seedEdgesAndOrigins(entities);
    await seedCaseEdges(entities);
    const crossBoxOrigins: { edgeId: number; sourceBox: BoxSeed; name: string }[] = [
      { edgeId: 1, sourceBox: CLIENT_BOX, name: 'Carla' },
      { edgeId: 2, sourceBox: OLD_BOX, name: 'Erika' },
      { edgeId: 4, sourceBox: OLD_BOX, name: 'Erika' },
      { edgeId: 5, sourceBox: CAREER_BOX, name: 'Ana' },
      { edgeId: 7, sourceBox: CLIENT_BOX, name: 'Carla' },
      { edgeId: 8, sourceBox: CAREER_BOX, name: 'Ana' },
    ];
    for (const origin of crossBoxOrigins) {
      await attachRawOrigin({ edgeId: origin.edgeId, sourceId: sourceIdOf({ box: origin.sourceBox, name: origin.name }) });
    }
    const actual = await Promise.all(
      WITH_CROSS_BOX_ORIGINS.map(({ boxes, ignoredChunkKinds }) => visibleEdgeIds({ boxes, ignoredChunkKinds })),
    );
    expect(actual).toEqual(WITH_CROSS_BOX_ORIGINS.map(({ visible }) => visible));
  });
});
