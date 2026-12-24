import { NOW } from './graph-fixture';
import { EntityKind, Domain, FactStatus, RelationKind, Sensitivity, EntityRole, ReviewOrigin } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { runEdgeOriginRepositoryContract } from '../../core/test/contract/edge-origin-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { BOX_SLUG, databaseWithBox, seedSource } from './edge-job-fixture';
import { expectNoOriginAcrossBoxes } from './edge-box-invariant';
import { createBoxStatement } from '../src/boxes';
import { createEntityStatements } from '../src/graph-statements';
import { sqlEdgeOriginRepository, sqlGraphRepository, sqlUnitOfWork } from '../src';

const CONTRACT_SOURCE_ID = 'source-contract';

async function seedEntity({ database, name, boxId }: { database: NodeSqliteDatabase; name: string; boxId: number }): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases: [], kind: EntityKind.Person },
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
      originSourceId: CONTRACT_SOURCE_ID,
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

describe('sqlEdgeOriginRepository', () => {
  runEdgeOriginRepositoryContract({
    createFixture: async () => {
      const database = await databaseWithBox();
      await seedSource({ database, sourceId: CONTRACT_SOURCE_ID });
      const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
      if (box === null) throw new Error(`Box not seeded: ${BOX_SLUG}`);
      return {
        repository: sqlEdgeOriginRepository(),
        graph: sqlGraphRepository(),
        unitOfWork: sqlUnitOfWork({ database }),
        seedEndpoints: async () => {
          const from = await seedEntity({ database, name: 'Ana', boxId: box.id });
          const to = await seedEntity({ database, name: 'Bruno', boxId: box.id });
          return { boxId: box.id, from: { entityId: from }, to: { entityId: to } };
        },
        originCount: async () => {
          const row = await database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified', params: [] });
          if (row === null) throw new Error('No origin count');
          return row.total;
        },
      };
    },
  });
});

describe('an origin from a source in another box', () => {
  it('is not attached to the same-key edge of the first box', async () => {
    const database = await databaseWithBox();
    await seedSource({ database, sourceId: CONTRACT_SOURCE_ID });
    const OTHER_SLUG = 'work-other';
    await database.transaction([
      createBoxStatement({
        slug: OTHER_SLUG,
        name: OTHER_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: NOW,
      }),
    ]);
    const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
    const other = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [OTHER_SLUG] });
    if (box === null || other === null) throw new Error('Boxes not seeded');
    const from = await seedEntity({ database, name: 'Ana', boxId: box.id });
    const to = await seedEntity({ database, name: 'Bruno', boxId: box.id });
    const OTHER_SOURCE_ID = 'source-other';
    await seedSource({ database, sourceId: OTHER_SOURCE_ID });
    await database.run({ sql: 'UPDATE sources SET box_id = ? WHERE id = ?', params: [other.id, OTHER_SOURCE_ID] });
    const unitOfWork = sqlUnitOfWork({ database });
    const edgeKey = { from: { entityId: from }, to: { entityId: to }, relation: RelationKind.Other, validFrom: NOW };
    await unitOfWork.commit({
      operations: [
        sqlGraphRepository().insertEdgeOperation({
          from: edgeKey.from,
          to: edgeKey.to,
          relationship: { relation: RelationKind.Other, label: null, validFrom: NOW, validTo: null, confidence: 1, evidence: 'test' },
          originModel: 'test',
          sourceId: CONTRACT_SOURCE_ID,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId: box.id,
          status: FactStatus.Proposed,
        }),
      ],
    });

    await unitOfWork.commit({
      operations: [
        sqlEdgeOriginRepository().originOperation({
          edgeKey,
          sourceId: OTHER_SOURCE_ID,
          windowIndex: 0,
          windowSha256: 'e'.repeat(64),
          promptVersion: 'v1',
        }),
      ],
    });

    const row = await database.first<{ total: number }>({
      sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified WHERE source_id = ?',
      params: [OTHER_SOURCE_ID],
    });
    expect(row).toEqual({ total: 0 });
    await expectNoOriginAcrossBoxes({ database });
  });
});

describe('edge origin retirement keeps every origin in its source box', () => {
  it('re-reads an edge under the new version and leaves its origin in the source box', async () => {
    const database = await databaseWithBox();
    await seedSource({ database, sourceId: CONTRACT_SOURCE_ID });
    const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
    if (box === null) throw new Error(`Box not seeded: ${BOX_SLUG}`);
    const from = await seedEntity({ database, name: 'Ana', boxId: box.id });
    const to = await seedEntity({ database, name: 'Bruno', boxId: box.id });
    const edgeKey = { from: { entityId: from }, to: { entityId: to }, relation: RelationKind.Friend, validFrom: NOW };
    const edgeRequest = {
      from: edgeKey.from,
      to: edgeKey.to,
      relationship: { relation: RelationKind.Friend, label: null, validFrom: NOW, validTo: null, confidence: 1, evidence: 'contract' },
      originModel: 'contract-model',
      sourceId: CONTRACT_SOURCE_ID,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId: box.id,
      status: FactStatus.Proposed,
      reviewOrigin: ReviewOrigin.Automatic,
    };
    const window = { windowIndex: 0, windowSha256: 'a'.repeat(64) };
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlGraphRepository().insertEdgeOperation(edgeRequest),
        sqlEdgeOriginRepository().originOperation({ edgeKey, sourceId: CONTRACT_SOURCE_ID, ...window, promptVersion: 'v2' }),
      ],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlGraphRepository().insertEdgeOperation(edgeRequest),
        sqlEdgeOriginRepository().originOperation({ edgeKey, sourceId: CONTRACT_SOURCE_ID, ...window, promptVersion: 'v3' }),
        sqlEdgeOriginRepository().retireOlderOriginsOperation({ sourceId: CONTRACT_SOURCE_ID, promptVersion: 'v3' }),
      ],
    });
    const origins = await database.all<{ promptVersion: string }>({
      sql: 'SELECT prompt_version AS promptVersion FROM edge_origins_unified',
      params: [],
    });
    expect(origins).toEqual([{ promptVersion: 'v3' }]);
    await expectNoOriginAcrossBoxes({ database });
  });
});
