import { NOW } from './graph-fixture';
import {
  EntityKind,
  ChunkJudgmentStage,
  ChunkKind,
  Domain,
  FactStatus,
  RelationKind,
  Sensitivity,
  type ChunkJudgment,
  EntityRole,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { BOX_SLUG, databaseWithBox, seedSource } from './edge-job-fixture';
import { createEntityStatements } from '../src/graph-statements';
import { sqlChunkJudgmentRepository, sqlEdgeOriginRepository, sqlGraphRepository, sqlUnitOfWork } from '../src';
import { edgeVisibilitySql } from '../src/edge-visibility-sql';
import { createBoxStatement } from '../src/boxes';

const SOURCE_ID = 'source-kinds';
const WINDOW_SHA256 = 'c'.repeat(64);
const VALID_FROM = '2026-12-20T10:00:00.000Z';

let database: NodeSqliteDatabase;
let boxId: number;
let edgeId: number;

async function seedEntity(name: string): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases: [], kind: EntityKind.Person },
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
      originSourceId: SOURCE_ID,
      at: NOW,
      mergeCandidates: [],
      role: EntityRole.None,
    }),
  );
  const row = await database.first<{ id: number }>({
    sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
    params: [name, boxId],
  });
  if (row === null) throw new Error(`Entity not seeded: ${name}`);
  return row.id;
}

function judgmentOf({
  kind,
  stage,
  injectionSignal,
}: {
  kind: ChunkKind;
  stage: ChunkJudgmentStage;
  injectionSignal: boolean;
}): ChunkJudgment {
  return {
    sourceId: SOURCE_ID,
    windowIndex: 0,
    windowSha256: WINDOW_SHA256,
    kind,
    injectionSignal,
    stage,
    model: 'test',
    promptVersion: 'v1',
    judgedAt: VALID_FROM,
  };
}

async function visibleKindOf(): Promise<{ kind: string; injectionSignal: number }> {
  const row = await database.first<{ kind: string; injectionSignal: number }>({
    sql: 'SELECT kind, injection_signal AS injectionSignal FROM edge_origin_kinds WHERE edge_id = ?',
    params: [edgeId],
  });
  if (row === null) throw new Error('No origin kind');
  return row;
}

beforeEach(async () => {
  database = await databaseWithBox();
  await seedSource({ database, sourceId: SOURCE_ID });
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
  if (box === null) throw new Error(`Box not seeded: ${BOX_SLUG}`);
  boxId = box.id;
  const from = await seedEntity('Ana');
  const to = await seedEntity('Bruno');
  const unitOfWork = sqlUnitOfWork({ database });
  await unitOfWork.commit({
    operations: [
      sqlGraphRepository().insertEdgeOperation({
        from: { entityId: from },
        to: { entityId: to },
        relationship: { relation: RelationKind.Other, label: null, validFrom: VALID_FROM, validTo: null, confidence: 1, evidence: 'test' },
        originModel: 'test',
        sourceId: SOURCE_ID,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId,
        status: FactStatus.Proposed,
      }),
    ],
  });
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM edges_unified', params: [] });
  if (row === null) throw new Error('Edge not seeded');
  edgeId = row.id;
});

describe('edge origin kinds', () => {
  it('reads an unjudged origin as unjudged and never as ignored', async () => {
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlEdgeOriginRepository().originOperation({
          edgeKey: { from: { entityId: 1 }, to: { entityId: 2 }, relation: RelationKind.Other, validFrom: VALID_FROM },
          sourceId: SOURCE_ID,
          windowIndex: null,
          windowSha256: null,
          promptVersion: null,
        }),
      ],
    });
    expect(await visibleKindOf()).toEqual({ kind: ChunkKind.Unjudged, injectionSignal: 0 });
  });

  it('takes the full judgment of a window over its sample judgment', async () => {
    const judgments = sqlChunkJudgmentRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [judgments.saveOperation(judgmentOf({ kind: ChunkKind.Code, stage: ChunkJudgmentStage.Sample, injectionSignal: false }))],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        judgments.saveOperation(judgmentOf({ kind: ChunkKind.Conversation, stage: ChunkJudgmentStage.Full, injectionSignal: true })),
      ],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlEdgeOriginRepository().originOperation({
          edgeKey: { from: { entityId: 1 }, to: { entityId: 2 }, relation: RelationKind.Other, validFrom: VALID_FROM },
          sourceId: SOURCE_ID,
          windowIndex: 0,
          windowSha256: WINDOW_SHA256,
          promptVersion: 'v1',
        }),
      ],
    });
    expect(await visibleKindOf()).toEqual({ kind: ChunkKind.Conversation, injectionSignal: 1 });
  });
});

describe('edge visibility counts only origins from the edge box', () => {
  const CROSS_SOURCE_ID = 'source-cross';
  const CROSS_SLUG = 'work-cross';

  async function visibleEdgeCount(): Promise<number> {
    const filter = edgeVisibilitySql({ prefix: 'e.', visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [ChunkKind.Code] }) });
    const row = await database.first<{ total: number }>({
      sql: `SELECT COUNT(*) AS total FROM edges_unified e WHERE 1 = 1${filter.sql}`,
      params: filter.params,
    });
    if (row === null) throw new Error('No visibility count');
    return row.total;
  }

  async function seedCrossSource(): Promise<void> {
    await database.transaction([
      createBoxStatement({
        slug: CROSS_SLUG,
        name: CROSS_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: VALID_FROM,
      }),
    ]);
    await seedSource({ database, sourceId: CROSS_SOURCE_ID });
    const cross = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [CROSS_SLUG] });
    if (cross === null) throw new Error('Cross box not seeded');
    await database.run({ sql: 'UPDATE sources SET box_id = ? WHERE id = ?', params: [cross.id, CROSS_SOURCE_ID] });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlChunkJudgmentRepository({ database }).saveOperation({
          ...judgmentOf({ kind: ChunkKind.Conversation, stage: ChunkJudgmentStage.Full, injectionSignal: false }),
          sourceId: CROSS_SOURCE_ID,
        }),
      ],
    });
    await database.run({
      sql: `INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, 0, ?)`,
      params: [edgeId, CROSS_SOURCE_ID, WINDOW_SHA256],
    });
  }

  it('hides an edge whose only visible origin is in another box', async () => {
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlChunkJudgmentRepository({ database }).saveOperation(
          judgmentOf({ kind: ChunkKind.Code, stage: ChunkJudgmentStage.Full, injectionSignal: false }),
        ),
        sqlEdgeOriginRepository().originOperation({
          edgeKey: { from: { entityId: 1 }, to: { entityId: 2 }, relation: RelationKind.Other, validFrom: VALID_FROM },
          sourceId: SOURCE_ID,
          windowIndex: 0,
          windowSha256: WINDOW_SHA256,
          promptVersion: 'v1',
        }),
      ],
    });
    await seedCrossSource();

    expect(await visibleEdgeCount()).toBe(0);
    await database.run({ sql: 'DELETE FROM edge_origins_unified WHERE source_id = ?', params: [CROSS_SOURCE_ID] });
  });
});
