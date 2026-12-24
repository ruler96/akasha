import { NOW } from './graph-fixture';
import { EntityKind, Domain, Sensitivity, EntityRole } from '@akasha/core';
import { describe } from 'vitest';
import { runEdgeOriginRepositoryContract } from '../../core/test/contract/edge-origin-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { BOX_SLUG, databaseWithBox, seedSource } from './edge-job-fixture';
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
