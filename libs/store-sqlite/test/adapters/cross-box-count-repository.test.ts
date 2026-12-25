import { NOW } from './graph-fixture';
import { Domain, EntityKind, EntityRole, FactStatus, RelationKind, Sensitivity } from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { BOX_SLUG, databaseWithBox, seedSource } from './edge-job-fixture';
import { createEntityStatements } from '../../src/adapters/graph-statements';
import { createBoxStatement } from '../../src/adapters/boxes';
import { sqlCrossBoxCountRepository, sqlGraphRepository, sqlUnitOfWork } from '../../src';

const OWNER_SOURCE_ID = 'source-owner';
const CAREER_SOURCE_ID = 'source-career';
const CAREER_BOX_SLUG = 'career-box';
const VALID_FROM = '2026-12-20T10:00:00.000Z';
const WINDOW_SHA256 = 'd'.repeat(64);

let database: NodeSqliteDatabase;
let workBoxId: number;
let careerBoxId: number;

async function boxIdOf({ slug }: { slug: string }): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (row === null) throw new Error(`Box not seeded: ${slug}`);
  return row.id;
}

async function seedEntity({ name }: { name: string }): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases: [], kind: EntityKind.Person },
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId: workBoxId,
      originSourceId: OWNER_SOURCE_ID,
      at: NOW,
      mergeCandidates: [],
      role: EntityRole.None,
    }),
  );
  const row = await database.first<{ id: number }>({
    sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
    params: [name, workBoxId],
  });
  if (row === null) throw new Error(`Entity not seeded: ${name}`);
  return row.id;
}

async function countsOf(): Promise<{ originsAcrossBoxes: number; edgesOwnedAcrossBoxes: number }> {
  return sqlCrossBoxCountRepository({ database }).counts();
}

async function moveSourceToBox({ sourceId, boxId }: { sourceId: string; boxId: number }): Promise<void> {
  await database.run({ sql: 'UPDATE sources SET box_id = ? WHERE id = ?', params: [boxId, sourceId] });
}

beforeEach(async () => {
  database = await databaseWithBox();
  await seedSource({ database, sourceId: OWNER_SOURCE_ID });
  await seedSource({ database, sourceId: CAREER_SOURCE_ID });
  await database.transaction([
    createBoxStatement({
      slug: CAREER_BOX_SLUG,
      name: CAREER_BOX_SLUG,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: false,
      at: NOW,
    }),
  ]);
  workBoxId = await boxIdOf({ slug: BOX_SLUG });
  careerBoxId = await boxIdOf({ slug: CAREER_BOX_SLUG });
  const from = await seedEntity({ name: 'Ana' });
  const to = await seedEntity({ name: 'Bruno' });
  await sqlUnitOfWork({ database }).commit({
    operations: [
      sqlGraphRepository().insertEdgeOperation({
        from: { entityId: from },
        to: { entityId: to },
        relationship: { relation: RelationKind.Other, label: null, validFrom: VALID_FROM, validTo: null, confidence: 1, evidence: 'test' },
        originModel: 'test',
        sourceId: OWNER_SOURCE_ID,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId: workBoxId,
        status: FactStatus.Proposed,
      }),
    ],
  });
});

describe('cross-box count repository', () => {
  it('counts nothing when every origin and owner sits in the edge box', async () => {
    expect(await countsOf()).toEqual({ originsAcrossBoxes: 0, edgesOwnedAcrossBoxes: 0 });
  });

  it('counts an origin cited from a source in another box', async () => {
    await moveSourceToBox({ sourceId: CAREER_SOURCE_ID, boxId: careerBoxId });
    await database.run({
      sql: `INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256)
        SELECT id, ?, 0, ? FROM edges_unified`,
      params: [CAREER_SOURCE_ID, WINDOW_SHA256],
    });
    expect(await countsOf()).toEqual({ originsAcrossBoxes: 1, edgesOwnedAcrossBoxes: 0 });
    await database.run({ sql: 'DELETE FROM edge_origins_unified WHERE source_id = ?', params: [CAREER_SOURCE_ID] });
    await moveSourceToBox({ sourceId: CAREER_SOURCE_ID, boxId: workBoxId });
  });

  it('counts an edge whose owner sits in another box', async () => {
    await moveSourceToBox({ sourceId: OWNER_SOURCE_ID, boxId: careerBoxId });
    expect((await countsOf()).edgesOwnedAcrossBoxes).toBe(1);
    await moveSourceToBox({ sourceId: OWNER_SOURCE_ID, boxId: workBoxId });
  });
});
