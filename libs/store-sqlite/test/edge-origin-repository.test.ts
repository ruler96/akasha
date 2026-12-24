import { Domain, FactStatus, RelationKind, Sensitivity, EntityRole } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { runEdgeOriginRepositoryContract } from '../../core/test/contract/edge-origin-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { BOX_SLUG, databaseWithBox, seedSource } from './edge-job-fixture';
import { createEntityStatements } from '../src/graph-statements';
import { createBoxStatement } from '../src/boxes';
import { sqlEdgeOriginRepository, sqlGraphRepository, sqlUnitOfWork } from '../src';

const CONTRACT_SOURCE_ID = 'source-contract';

async function seedEntity({ database, name, boxId }: { database: NodeSqliteDatabase; name: string; boxId: number }): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases: [] },
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
      originSourceId: CONTRACT_SOURCE_ID,
      role: EntityRole.None,
    }),
  );
  const row = await database.first<{ id: number }>({
    sql: 'SELECT id FROM entities WHERE canonical_name = ? AND box_id = ?',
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
          const row = await database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM edge_origins', params: [] });
          if (row === null) throw new Error('No origin count');
          return row.total;
        },
      };
    },
  });
});

const OTHER_BOX_SLUG = 'clinic-north';
const CITING_BOX_SOURCE_ID = 'source-clinic';
const EDGE_BOX_SOURCE_ID = 'source-work';
const EDGE_VALID_FROM = '2026-12-20T10:00:00.000Z';
const WINDOW = { windowIndex: 0, windowSha256: 'c'.repeat(64) };

describe('an origin never attaches to an edge of another box', () => {
  async function fixtureWithTwoBoxes(): Promise<{
    database: NodeSqliteDatabase;
    boxId: number;
    from: number;
    to: number;
  }> {
    const database = await databaseWithBox();
    await database.transaction([
      createBoxStatement({
        slug: OTHER_BOX_SLUG,
        name: OTHER_BOX_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: EDGE_VALID_FROM,
      }),
    ]);
    await seedSource({ database, sourceId: EDGE_BOX_SOURCE_ID });
    await seedSource({ database, sourceId: CITING_BOX_SOURCE_ID, boxSlug: OTHER_BOX_SLUG });
    const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
    if (box === null) throw new Error(`Box not seeded: ${BOX_SLUG}`);
    const from = await seedEntity({ database, name: 'Ana', boxId: box.id });
    const to = await seedEntity({ database, name: 'Bruno', boxId: box.id });
    return { database, boxId: box.id, from, to };
  }

  function edgeKeyOf({ from, to }: { from: number; to: number }) {
    return { from: { entityId: from }, to: { entityId: to }, relation: RelationKind.Friend, validFrom: EDGE_VALID_FROM };
  }

  function originCountOf({ database }: { database: NodeSqliteDatabase }): Promise<number> {
    return database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM edge_origins', params: [] }).then((row) => {
      if (row === null) throw new Error('No origin count');
      return row.total;
    });
  }

  it('a source of another box that cites an edge of box A attaches no origin and the commit still succeeds', async () => {
    const { database, boxId, from, to } = await fixtureWithTwoBoxes();
    const graph = sqlGraphRepository();
    const repository = sqlEdgeOriginRepository();
    await sqlUnitOfWork({ database }).commit({
      operations: [
        graph.insertEdgeOperation({
          from: { entityId: from },
          to: { entityId: to },
          relationship: {
            relation: RelationKind.Friend,
            label: null,
            validFrom: EDGE_VALID_FROM,
            validTo: null,
            confidence: 1,
            evidence: 'store',
          },
          originModel: 'store-test',
          sourceId: EDGE_BOX_SOURCE_ID,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
          status: FactStatus.Proposed,
        }),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CITING_BOX_SOURCE_ID, ...WINDOW }),
      ],
    });
    expect(await originCountOf({ database })).toBe(0);
  });

  it('a source of box A that cites the same edge attaches its origin as usual', async () => {
    const { database, boxId, from, to } = await fixtureWithTwoBoxes();
    const graph = sqlGraphRepository();
    const repository = sqlEdgeOriginRepository();
    await sqlUnitOfWork({ database }).commit({
      operations: [
        graph.insertEdgeOperation({
          from: { entityId: from },
          to: { entityId: to },
          relationship: {
            relation: RelationKind.Friend,
            label: null,
            validFrom: EDGE_VALID_FROM,
            validTo: null,
            confidence: 1,
            evidence: 'store',
          },
          originModel: 'store-test',
          sourceId: EDGE_BOX_SOURCE_ID,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
          status: FactStatus.Proposed,
        }),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: EDGE_BOX_SOURCE_ID, ...WINDOW }),
      ],
    });
    expect(await originCountOf({ database })).toBe(1);
  });
});
