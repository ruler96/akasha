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
  newEdgeReviewOf,
  RelationshipReview,
  ReviewOrigin,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { BOX_SLUG, databaseWithBox, seedSource } from './edge-job-fixture';

const MOVE_TARGET_SLUG = 'work-moved';
import { createEntityStatements, insertFactStatements } from '../../src/adapters/graph-statements';
import { ownerMergeStatements } from '../../src/adapters/entity-merge-statements';
import { createBoxStatement } from '../../src/adapters/boxes';
import { sqlChunkJudgmentRepository, sqlEdgeOriginRepository, sqlGraphRepository, sqlSourceMoveRepository, sqlUnitOfWork } from '../../src';

const FORGOTTEN_SOURCE_ID = 'source-forgotten';
const KEPT_SOURCE_ID = 'source-kept';
const WINDOW_SHA256 = 'd'.repeat(64);
const VALID_FROM = '2026-12-20T10:00:00.000Z';

let database: NodeSqliteDatabase;
let boxId: number;
let ana: number;
let bruno: number;

async function seedEntity(name: string): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases: [], kind: EntityKind.Person },
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
      originSourceId: FORGOTTEN_SOURCE_ID,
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

async function seedEntityOf({ name, originSourceId }: { name: string; originSourceId: string }): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases: [], kind: EntityKind.Person },
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
      originSourceId,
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

async function insertEdgeBetween({ from, to, sourceId }: { from: number; to: number; sourceId: string }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({
    operations: [
      sqlGraphRepository().insertEdgeOperation({
        from: { entityId: from },
        to: { entityId: to },
        relationship: { relation: RelationKind.Other, label: null, validFrom: VALID_FROM, validTo: null, confidence: 1, evidence: 'test' },
        originModel: 'test',
        sourceId,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId,
        status: FactStatus.Proposed,
      }),
    ],
  });
}

async function insertEdge({ from, to, sourceId }: { from: number; to: number; sourceId: string }): Promise<void> {
  await insertEdgeBetween({ from, to, sourceId });
}

async function citeEdge({ from, to, sourceId }: { from: number; to: number; sourceId: string }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({
    operations: [
      sqlEdgeOriginRepository().originOperation({
        edgeKey: { from: { entityId: from }, to: { entityId: to }, relation: RelationKind.Other, validFrom: VALID_FROM },
        sourceId,
        windowIndex: 0,
        windowSha256: WINDOW_SHA256,
        promptVersion: 'v1',
      }),
    ],
  });
}

async function judge({ sourceId }: { sourceId: string }): Promise<void> {
  const judgment: ChunkJudgment = {
    sourceId,
    windowIndex: 0,
    windowSha256: WINDOW_SHA256,
    kind: ChunkKind.Conversation,
    injectionSignal: false,
    stage: ChunkJudgmentStage.Full,
    model: 'test',
    promptVersion: 'v1',
    judgedAt: VALID_FROM,
  };
  await sqlUnitOfWork({ database }).commit({ operations: [sqlChunkJudgmentRepository({ database }).saveOperation(judgment)] });
}

async function countOf({ sql, params = [] }: { sql: string; params?: (string | number)[] }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql, params });
  if (row === null) throw new Error(`No count for: ${sql}`);
  return row.total;
}

async function forget({ sourceId }: { sourceId: string }): Promise<void> {
  await sqlUnitOfWork({ database }).commit({ operations: [sqlGraphRepository().forgetSourceOperation({ sourceId })] });
}

beforeEach(async () => {
  database = await databaseWithBox();
  await seedSource({ database, sourceId: FORGOTTEN_SOURCE_ID });
  await seedSource({ database, sourceId: KEPT_SOURCE_ID });
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
  if (box === null) throw new Error(`Box not seeded: ${BOX_SLUG}`);
  boxId = box.id;
  ana = await seedEntity('Ana');
  bruno = await seedEntity('Bruno');
});

describe('forgetting a source in the middle of a media split', () => {
  it('deletes its split progress with no error', async () => {
    await database.run({
      sql: "INSERT INTO media_split_progress (source_id, sha256, phase, byte_offset, parts_done, part_count, held_reason, duplicate_count, characters) VALUES (?, ?, 'check', 0, 0, NULL, NULL, 0, 0)",
      params: [FORGOTTEN_SOURCE_ID, WINDOW_SHA256],
    });

    await forget({ sourceId: FORGOTTEN_SOURCE_ID });

    expect(
      await countOf({ sql: 'SELECT COUNT(*) AS total FROM media_split_progress WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] }),
    ).toBe(0);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE id = ?', params: [FORGOTTEN_SOURCE_ID] })).toBe(0);
  });
});

describe('forgetting a source that was judged and extracted', () => {
  it('deletes the judgment, the edge and its origin with no error', async () => {
    await insertEdge({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
    await citeEdge({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
    await judge({ sourceId: FORGOTTEN_SOURCE_ID });

    await forget({ sourceId: FORGOTTEN_SOURCE_ID });

    expect(
      await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_chunk_judgments WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] }),
    ).toBe(0);
    expect(
      await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] }),
    ).toBe(0);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] })).toBe(
      0,
    );
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE id = ?', params: [FORGOTTEN_SOURCE_ID] })).toBe(0);
  });

  it('keeps an edge of another source when its origin from the forgotten source is the only thing removed', async () => {
    await insertEdge({ from: bruno, to: ana, sourceId: KEPT_SOURCE_ID });
    await citeEdge({ from: bruno, to: ana, sourceId: FORGOTTEN_SOURCE_ID });
    await citeEdge({ from: bruno, to: ana, sourceId: KEPT_SOURCE_ID });
    await judge({ sourceId: FORGOTTEN_SOURCE_ID });

    await forget({ sourceId: FORGOTTEN_SOURCE_ID });

    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE source_id = ?', params: [KEPT_SOURCE_ID] })).toBe(1);
    expect(
      await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] }),
    ).toBe(0);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified WHERE source_id = ?', params: [KEPT_SOURCE_ID] })).toBe(
      1,
    );
  });

  it('deletes an edge of the forgotten source that another source also cites, with that origin', async () => {
    await insertEdge({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
    await citeEdge({ from: ana, to: bruno, sourceId: KEPT_SOURCE_ID });

    await forget({ sourceId: FORGOTTEN_SOURCE_ID });

    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified', params: [] })).toBe(0);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified', params: [] })).toBe(0);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE id = ?', params: [KEPT_SOURCE_ID] })).toBe(1);
  });
});

describe('other paths that delete edges with origins', () => {
  it('merges two entities whose edge is cited by a chunk, with no error', async () => {
    await insertEdge({ from: ana, to: bruno, sourceId: KEPT_SOURCE_ID });
    await citeEdge({ from: ana, to: bruno, sourceId: KEPT_SOURCE_ID });

    await database.transaction(ownerMergeStatements({ fromEntityId: ana, intoEntityId: bruno, at: VALID_FROM }));

    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE from_entity_id = ?', params: [ana] })).toBe(0);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified', params: [] })).toBe(0);
  });
});

describe('moving a source out of its box', () => {
  it('moves an edge with its origin when both endpoints have a name row in the target box', async () => {
    await database.transaction([
      createBoxStatement({
        slug: MOVE_TARGET_SLUG,
        name: MOVE_TARGET_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: VALID_FROM,
      }),
    ]);
    const target = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [MOVE_TARGET_SLUG] });
    if (target === null) throw new Error('Target box not seeded');
    const lia = await seedEntityOf({ name: 'Lia', originSourceId: KEPT_SOURCE_ID });
    const caio = await seedEntityOf({ name: 'Caio', originSourceId: FORGOTTEN_SOURCE_ID });
    await database.transaction(
      insertFactStatements({
        entity: { entityId: lia },
        predicate: 'conhece',
        object: 'Caio',
        validFrom: VALID_FROM,
        confidence: 1,
        originModel: 'test',
        status: FactStatus.Accepted,
        sourceId: KEPT_SOURCE_ID,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId,
        indexText: 'conhece Caio',
      }),
    );
    await database.transaction(
      createEntityStatements({
        request: { name: 'Lia', aliases: [], kind: EntityKind.Person },
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId: target.id,
        originSourceId: KEPT_SOURCE_ID,
        at: NOW,
        mergeCandidates: [],
        role: EntityRole.None,
      }),
    );
    const liaInTarget = await database.first<{ id: number }>({
      sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
      params: ['Lia', target.id],
    });
    if (liaInTarget === null) throw new Error('Lia not seeded in the target box');
    await insertEdgeBetween({ from: liaInTarget.id, to: caio, sourceId: KEPT_SOURCE_ID });
    await insertEdgeBetween({ from: lia, to: caio, sourceId: FORGOTTEN_SOURCE_ID });
    await citeEdge({ from: lia, to: caio, sourceId: FORGOTTEN_SOURCE_ID });

    const originsBefore = await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified', params: [] });
    await sqlSourceMoveRepository({ database }).moveSources({
      newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
      sources: [{ sourceId: FORGOTTEN_SOURCE_ID, fromBoxId: boxId }],
      target: { boxId: target.id, domain: Domain.Work, sensitivity: Sensitivity.Personal },
      audits: [],
    });

    const movedEdges = await database.all<{ boxId: number }>({
      sql: 'SELECT box_id AS boxId FROM edges_unified WHERE source_id = ?',
      params: [FORGOTTEN_SOURCE_ID],
    });
    expect(movedEdges).toEqual([{ boxId: target.id }]);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified', params: [] })).toBe(originsBefore);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE source_id = ?', params: [KEPT_SOURCE_ID] })).toBe(1);
  });

  it('deletes an edge whose endpoint has no name row in the target box, with its origin', async () => {
    const OTHER_SLUG = 'work-other';
    await database.transaction([
      createBoxStatement({
        slug: OTHER_SLUG,
        name: OTHER_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: VALID_FROM,
      }),
      createBoxStatement({
        slug: MOVE_TARGET_SLUG,
        name: MOVE_TARGET_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: VALID_FROM,
      }),
    ]);
    const other = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [OTHER_SLUG] });
    const target = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [MOVE_TARGET_SLUG] });
    if (other === null || target === null) throw new Error('Boxes not seeded');
    await database.transaction(
      createEntityStatements({
        request: { name: 'Vera', aliases: [], kind: EntityKind.Person },
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId: other.id,
        originSourceId: KEPT_SOURCE_ID,
        at: NOW,
        mergeCandidates: [],
        role: EntityRole.None,
      }),
    );
    const vera = await database.first<{ id: number }>({
      sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
      params: ['Vera', other.id],
    });
    if (vera === null) throw new Error('Vera not seeded in the other box');
    const caio = await seedEntityOf({ name: 'Caio', originSourceId: FORGOTTEN_SOURCE_ID });
    await insertEdgeBetween({ from: vera.id, to: caio, sourceId: FORGOTTEN_SOURCE_ID });
    await citeEdge({ from: vera.id, to: caio, sourceId: FORGOTTEN_SOURCE_ID });

    await sqlSourceMoveRepository({ database }).moveSources({
      newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
      sources: [{ sourceId: FORGOTTEN_SOURCE_ID, fromBoxId: boxId }],
      target: { boxId: target.id, domain: Domain.Work, sensitivity: Sensitivity.Personal },
      audits: [],
    });

    expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] })).toBe(
      0,
    );
    expect(
      await countOf({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified WHERE source_id = ?', params: [FORGOTTEN_SOURCE_ID] }),
    ).toBe(0);
  });

  describe('an edge that another source still cites', () => {
    async function seedUnnamedEndpointEdge(): Promise<{ veraId: number; caioId: number }> {
      const OTHER_SLUG = 'work-other';
      await database.transaction([
        createBoxStatement({
          slug: OTHER_SLUG,
          name: OTHER_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      const other = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [OTHER_SLUG] });
      if (other === null) throw new Error('Other box not seeded');
      await database.transaction(
        createEntityStatements({
          request: { name: 'Vera', aliases: [], kind: EntityKind.Person },
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId: other.id,
          originSourceId: KEPT_SOURCE_ID,
          at: NOW,
          mergeCandidates: [],
          role: EntityRole.None,
        }),
      );
      const vera = await database.first<{ id: number }>({
        sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
        params: ['Vera', other.id],
      });
      if (vera === null) throw new Error('Vera not seeded in the other box');
      const caioId = await seedEntityOf({ name: 'Caio', originSourceId: FORGOTTEN_SOURCE_ID });
      return { veraId: vera.id, caioId };
    }

    async function originsOfEdgesFrom({
      entityId,
    }: {
      entityId: number;
    }): Promise<{ boxId: number; ownerSourceId: string; originSourceId: string }[]> {
      return database.all({
        sql: `SELECT e.box_id AS boxId, e.source_id AS ownerSourceId, o.source_id AS originSourceId
          FROM edges_unified e JOIN edge_origins_unified o ON o.edge_id = e.id WHERE e.from_entity_id = ? ORDER BY o.id`,
        params: [entityId],
      });
    }

    async function evidenceOfEdgesFrom({ entityId }: { entityId: number }): Promise<{ boxId: number; evidence: string | null }[]> {
      return database.all({
        sql: 'SELECT box_id AS boxId, evidence FROM edges_unified WHERE from_entity_id = ? ORDER BY id',
        params: [entityId],
      });
    }

    async function reviewOfEdgesFrom({
      entityId,
    }: {
      entityId: number;
    }): Promise<{ boxId: number; status: string; reviewOrigin: string; confidence: number | null }[]> {
      return database.all({
        sql: 'SELECT box_id AS boxId, status, review_origin AS reviewOrigin, confidence FROM edges_unified WHERE from_entity_id = ? ORDER BY id',
        params: [entityId],
      });
    }

    async function legacyCrossBoxOrigin({ from, to, sourceId }: { from: number; to: number; sourceId: string }): Promise<void> {
      await database.run({
        sql: `INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256)
          SELECT e.id, ?, 0, ? FROM edges_unified e WHERE e.from_entity_id = ? AND e.to_entity_id = ? AND e.relation = ? AND e.valid_from = ?`,
        params: [sourceId, WINDOW_SHA256, from, to, RelationKind.Other, VALID_FROM],
      });
    }

    async function moveForgottenSource(): Promise<number> {
      const target = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [MOVE_TARGET_SLUG] });
      if (target === null) throw new Error('Target box not seeded');
      await sqlSourceMoveRepository({ database }).moveSources({
        newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
        sources: [{ sourceId: FORGOTTEN_SOURCE_ID, fromBoxId: boxId }],
        target: { boxId: target.id, domain: Domain.Work, sensitivity: Sensitivity.Personal },
        audits: [],
      });
      return target.id;
    }

    it('keeps the edge in the old box with the surviving origin when the moved source does not own it', async () => {
      const { veraId, caioId } = await seedUnnamedEndpointEdge();
      await database.transaction([
        createBoxStatement({
          slug: MOVE_TARGET_SLUG,
          name: MOVE_TARGET_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      await insertEdgeBetween({ from: veraId, to: caioId, sourceId: KEPT_SOURCE_ID });
      await citeEdge({ from: veraId, to: caioId, sourceId: KEPT_SOURCE_ID });
      await citeEdge({ from: veraId, to: caioId, sourceId: FORGOTTEN_SOURCE_ID });

      const targetId = await moveForgottenSource();

      expect(await originsOfEdgesFrom({ entityId: veraId })).toEqual([
        { boxId, ownerSourceId: KEPT_SOURCE_ID, originSourceId: KEPT_SOURCE_ID },
      ]);
      expect(
        await countOf({ sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE box_id = ? AND entity_id = ?', params: [targetId, veraId] }),
      ).toBe(0);
    });

    it('hands ownership to the surviving origin when the moved source owns the edge', async () => {
      const { veraId, caioId } = await seedUnnamedEndpointEdge();
      await database.transaction([
        createBoxStatement({
          slug: MOVE_TARGET_SLUG,
          name: MOVE_TARGET_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      await insertEdgeBetween({ from: veraId, to: caioId, sourceId: FORGOTTEN_SOURCE_ID });
      await citeEdge({ from: veraId, to: caioId, sourceId: KEPT_SOURCE_ID });

      const targetId = await moveForgottenSource();

      expect(await originsOfEdgesFrom({ entityId: veraId })).toEqual([
        { boxId, ownerSourceId: KEPT_SOURCE_ID, originSourceId: KEPT_SOURCE_ID },
      ]);
      expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE box_id = ?', params: [targetId] })).toBe(0);
    });

    it('splits an edge cited from both boxes into one row per box', async () => {
      await database.transaction([
        createBoxStatement({
          slug: MOVE_TARGET_SLUG,
          name: MOVE_TARGET_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      await insertEdgeBetween({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
      await citeEdge({ from: ana, to: bruno, sourceId: KEPT_SOURCE_ID });
      await citeEdge({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });

      const targetId = await moveForgottenSource();

      const rows = await originsOfEdgesFrom({ entityId: ana });
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(
        expect.arrayContaining([
          { boxId, ownerSourceId: KEPT_SOURCE_ID, originSourceId: KEPT_SOURCE_ID },
          { boxId: targetId, ownerSourceId: FORGOTTEN_SOURCE_ID, originSourceId: FORGOTTEN_SOURCE_ID },
        ]),
      );
    });

    it('hands ownership to a source in the edge box, not to an origin from another box', async () => {
      const THIRD_SOURCE_ID = 'source-third';
      const THIRD_SLUG = 'work-third';
      await database.transaction([
        createBoxStatement({
          slug: THIRD_SLUG,
          name: THIRD_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      await seedSource({ database, sourceId: THIRD_SOURCE_ID });
      await database.transaction([
        createBoxStatement({
          slug: MOVE_TARGET_SLUG,
          name: MOVE_TARGET_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      const third = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [THIRD_SLUG] });
      if (third === null) throw new Error('Third box not seeded');
      await database.run({ sql: 'UPDATE sources SET box_id = ? WHERE id = ?', params: [third.id, THIRD_SOURCE_ID] });
      await insertEdgeBetween({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
      await legacyCrossBoxOrigin({ from: ana, to: bruno, sourceId: THIRD_SOURCE_ID });
      await citeEdge({ from: ana, to: bruno, sourceId: KEPT_SOURCE_ID });
      await citeEdge({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });

      const targetId = await moveForgottenSource();

      expect(await originsOfEdgesFrom({ entityId: ana })).toEqual([
        { boxId: third.id, ownerSourceId: THIRD_SOURCE_ID, originSourceId: THIRD_SOURCE_ID },
        { boxId, ownerSourceId: KEPT_SOURCE_ID, originSourceId: KEPT_SOURCE_ID },
        { boxId: targetId, ownerSourceId: FORGOTTEN_SOURCE_ID, originSourceId: FORGOTTEN_SOURCE_ID },
      ]);
    });

    it('gives each source box its own row and origins when a legacy origin crosses boxes', async () => {
      const THIRD_SOURCE_ID = 'source-third';
      const THIRD_SLUG = 'work-third';
      await database.transaction([
        createBoxStatement({
          slug: THIRD_SLUG,
          name: THIRD_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
        createBoxStatement({
          slug: MOVE_TARGET_SLUG,
          name: MOVE_TARGET_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      await seedSource({ database, sourceId: THIRD_SOURCE_ID });
      const third = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [THIRD_SLUG] });
      if (third === null) throw new Error('Third box not seeded');
      await database.run({ sql: 'UPDATE sources SET box_id = ? WHERE id = ?', params: [third.id, THIRD_SOURCE_ID] });
      await insertEdgeBetween({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
      await citeEdge({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
      await legacyCrossBoxOrigin({ from: ana, to: bruno, sourceId: THIRD_SOURCE_ID });

      const targetId = await moveForgottenSource();

      expect(await originsOfEdgesFrom({ entityId: ana })).toEqual([
        { boxId: targetId, ownerSourceId: FORGOTTEN_SOURCE_ID, originSourceId: FORGOTTEN_SOURCE_ID },
        { boxId: third.id, ownerSourceId: THIRD_SOURCE_ID, originSourceId: THIRD_SOURCE_ID },
      ]);
      expect(await evidenceOfEdgesFrom({ entityId: ana })).toEqual([
        { boxId: targetId, evidence: 'test' },
        { boxId: third.id, evidence: null },
      ]);
      expect(await reviewOfEdgesFrom({ entityId: ana })).toEqual([
        { boxId: targetId, status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic, confidence: null },
        { boxId: third.id, status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic, confidence: null },
      ]);
    });

    it('leaves an edge owned by the moved source in the old box when only a staying source cites it', async () => {
      await database.transaction([
        createBoxStatement({
          slug: MOVE_TARGET_SLUG,
          name: MOVE_TARGET_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          restricted: false,
          at: VALID_FROM,
        }),
      ]);
      await insertEdgeBetween({ from: ana, to: bruno, sourceId: FORGOTTEN_SOURCE_ID });
      await citeEdge({ from: ana, to: bruno, sourceId: KEPT_SOURCE_ID });

      const targetId = await moveForgottenSource();

      expect(await originsOfEdgesFrom({ entityId: ana })).toEqual([
        { boxId, ownerSourceId: KEPT_SOURCE_ID, originSourceId: KEPT_SOURCE_ID },
      ]);
      expect(await countOf({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE box_id = ?', params: [targetId] })).toBe(0);
    });
  });
});
