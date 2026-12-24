import { createHash } from 'node:crypto';
import {
  ChunkJudgmentStage,
  ChunkKind,
  DATABASE_TRUE,
  DEFAULT_IGNORED_CHUNK_KINDS,
  FactStatus,
  placeholders,
  RelationKind,
  type ChunkJudgment,
  type SqlParameter,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { sqlChunkJudgmentRepository, sqlEdgeOriginRepository, sqlUnitOfWork } from '../src';
import { edgeVisibilitySql } from '../src/edge-visibility-sql';
import { insertEdgeStatement } from '../src/graph-statements';
import { boxIdBySlug, CAREER_BOX, CLIENT_BOX, CUSTOM_BOXES, OLD_BOX, seedBoxEntity, seedBoxes, type BoxSeed } from './box-fixture';
import { NOW } from './graph-fixture';

function oldEdgeVisibilitySql({ prefix, ignoredChunkKinds }: { prefix: string; ignoredChunkKinds: ChunkKind[] }): {
  sql: string;
  params: SqlParameter[];
} {
  const ignored = placeholders({ values: ignoredChunkKinds });
  const visibleOrigin = `k.kind NOT IN (${ignored}) AND (k.injection_signal <> ${DATABASE_TRUE} OR '${ChunkKind.ManipulationAttempt}' NOT IN (${ignored}))`;
  return {
    sql: ` AND (NOT EXISTS (SELECT 1 FROM edge_origins o WHERE o.edge_id = ${prefix}id)
      OR EXISTS (SELECT 1 FROM edge_origin_kinds k WHERE k.edge_id = ${prefix}id AND ${visibleOrigin}))`,
    params: [...ignoredChunkKinds, ...ignoredChunkKinds],
  };
}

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
const READER_SETS: BoxSeed[][] = [
  [CAREER_BOX],
  [CLIENT_BOX],
  [OLD_BOX],
  [CAREER_BOX, CLIENT_BOX],
  [CLIENT_BOX, OLD_BOX],
  [CAREER_BOX, CLIENT_BOX, OLD_BOX],
];
const IGNORED_SETS: ChunkKind[][] = [DEFAULT_IGNORED_CHUNK_KINDS, [ChunkKind.Legal], []];

let database: NodeSqliteDatabase;

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: CUSTOM_BOXES });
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
    operations: [sqlEdgeOriginRepository().originOperation({ edgeKey, sourceId, windowIndex: 0, windowSha256 })],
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

async function visibleEdgeIds({
  boxes,
  ignoredChunkKinds,
  visibility,
}: {
  boxes: BoxSeed[];
  ignoredChunkKinds: ChunkKind[];
  visibility: typeof edgeVisibilitySql;
}): Promise<number[]> {
  const boxIds = await Promise.all(boxes.map((box) => boxIdBySlug({ database, slug: box.slug })));
  const filter = visibility({ prefix: 'e.', ignoredChunkKinds });
  const rows = await database.all<{ id: number }>({
    sql: `SELECT e.id AS id FROM edges e WHERE e.box_id IN (${placeholders({ values: boxIds })})${filter.sql} ORDER BY e.id`,
    params: [...boxIds, ...filter.params],
  });
  return rows.map((row) => row.id);
}

describe('edge visibility after the same-box hotfix, without cross-box origins', () => {
  it('shows the same edges as before for every reader and every ignored set', async () => {
    const entities = await seedEntities();
    await seedEdgesAndOrigins(entities);
    const total = await database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM edges', params: [] });
    if (total === null) throw new Error('Edges not counted');
    const everything = await visibleEdgeIds({
      boxes: CUSTOM_BOXES,
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
      visibility: edgeVisibilitySql,
    });
    expect(everything.length).toBeGreaterThan(0);
    expect(everything.length).toBeLessThan(total.total);
    for (const boxes of READER_SETS) {
      for (const ignoredChunkKinds of IGNORED_SETS) {
        const before = await visibleEdgeIds({ boxes, ignoredChunkKinds, visibility: oldEdgeVisibilitySql });
        const after = await visibleEdgeIds({ boxes, ignoredChunkKinds, visibility: edgeVisibilitySql });
        expect(after).toEqual(before);
      }
    }
  });
});

type VisibilityChange = { readers: string; ignoredChunkKinds: string; removed: number[]; added: number[] };

const EXPECTED_CROSS_BOX_CHANGES: VisibilityChange[] = [
  { readers: 'old-job', ignoredChunkKinds: 'code,template,technical-spec', removed: [8], added: [] },
  { readers: 'client-alpha+old-job', ignoredChunkKinds: 'code,template,technical-spec', removed: [8], added: [] },
  { readers: 'career+client-alpha+old-job', ignoredChunkKinds: 'code,template,technical-spec', removed: [8], added: [] },
];

describe('edge visibility after the same-box hotfix, with cross-box origins', () => {
  it('changes only the reads that the origins from another box decided', async () => {
    const entities = await seedEntities();
    await seedEdgesAndOrigins(entities);
    const crossBoxOrigins: { edgeId: number; sourceBox: BoxSeed; name: string }[] = [
      { edgeId: 1, sourceBox: CLIENT_BOX, name: 'Carla' },
      { edgeId: 2, sourceBox: OLD_BOX, name: 'Erika' },
      { edgeId: 4, sourceBox: OLD_BOX, name: 'Erika' },
      { edgeId: 5, sourceBox: CAREER_BOX, name: 'Ana' },
      { edgeId: 7, sourceBox: CLIENT_BOX, name: 'Carla' },
      { edgeId: 8, sourceBox: CAREER_BOX, name: 'Ana' },
    ];
    for (const origin of crossBoxOrigins) {
      const sourceId = sourceIdOf({ box: origin.sourceBox, name: origin.name });
      await database.run({
        sql: 'INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)',
        params: [origin.edgeId, sourceId, shaOf({ text: sourceId })],
      });
    }
    const changes: VisibilityChange[] = [];
    for (const boxes of READER_SETS) {
      for (const ignoredChunkKinds of IGNORED_SETS) {
        const before = await visibleEdgeIds({ boxes, ignoredChunkKinds, visibility: oldEdgeVisibilitySql });
        const after = await visibleEdgeIds({ boxes, ignoredChunkKinds, visibility: edgeVisibilitySql });
        const removed = before.filter((id) => !after.includes(id));
        const added = after.filter((id) => !before.includes(id));
        if (removed.length + added.length === 0) continue;
        changes.push({
          readers: boxes.map((box) => box.slug).join('+'),
          ignoredChunkKinds: ignoredChunkKinds.join(','),
          removed,
          added,
        });
      }
    }
    expect(changes).toEqual(EXPECTED_CROSS_BOX_CHANGES);
  });
});
