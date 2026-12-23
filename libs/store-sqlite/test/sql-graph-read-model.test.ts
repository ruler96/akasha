import { describe } from 'vitest';
import { Domain, EntityKind, Sensitivity } from '@akasha/core';
import { runGraphReadModelContract, type GraphStore } from '../../core/test/contract/graph-read-model-contract';
import { NOW, seedSources } from '../../core/test/graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { sqlGraphReadModel } from '../src';
import { linkIdentityStatement } from '../src/graph-statements';
import { createBoxStatement } from '../src/boxes';

const CONTRACT_SOURCE_ID = 'contract-source';

async function idOf({
  database,
  sql,
  params,
}: {
  database: NodeSqliteDatabase;
  sql: string;
  params: (string | number)[];
}): Promise<number> {
  const row = await database.first<{ id: number }>({ sql, params });
  if (row === null) throw new Error(`Row not found: ${sql}`);
  return row.id;
}

async function createSqlStore(): Promise<GraphStore> {
  const database = new NodeSqliteDatabase();
  await seedSources({
    database,
    sources: [{ id: CONTRACT_SOURCE_ID, text: 'contract', domain: Domain.Work, sensitivity: Sensitivity.Public }],
  });
  return {
    seedBox: async (box) => {
      await database.transaction([
        createBoxStatement({
          slug: box.slug,
          name: box.slug,
          description: null,
          domain: box.domain,
          sensitivity: box.sensitivity,
          restricted: box.restricted,
          at: NOW,
        }),
      ]);
      if (box.archived) await database.run({ sql: 'UPDATE boxes SET archived_at = ? WHERE slug = ?', params: [NOW, box.slug] });
      return idOf({ database, sql: 'SELECT id FROM boxes WHERE slug = ?', params: [box.slug] });
    },
    seedEntity: async ({ name, boxId }) => {
      await database.transaction([
        {
          sql: `INSERT INTO entities (canonical_name, kind, domain, sensitivity, box_id, origin_source_id)
            SELECT ?, ?, domain, sensitivity, id, ? FROM boxes WHERE id = ?`,
          params: [name, EntityKind.Person, CONTRACT_SOURCE_ID, boxId],
        },
      ]);
      return idOf({ database, sql: 'SELECT id FROM entities WHERE canonical_name = ? AND box_id = ?', params: [name, boxId] });
    },
    seedEdge: async (edge) => {
      await database.transaction([
        {
          sql: `INSERT INTO edges (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id)
            SELECT ?, ?, ?, NULL, ?, ?, 1, 'contract', ?, '', ?, domain, sensitivity, id FROM boxes WHERE id = ?`,
          params: [
            edge.fromEntityId,
            edge.toEntityId,
            edge.relation,
            edge.validFrom,
            edge.validTo,
            edge.status,
            CONTRACT_SOURCE_ID,
            edge.boxId,
          ],
        },
      ]);
      return idOf({
        database,
        sql: 'SELECT id FROM edges WHERE from_entity_id = ? AND to_entity_id = ? AND relation = ? AND valid_from = ?',
        params: [edge.fromEntityId, edge.toEntityId, edge.relation, edge.validFrom],
      });
    },
    seedIdentityLink: async ({ entityAId, entityBId }) => {
      await database.transaction([linkIdentityStatement({ entityAId, entityBId, at: NOW })]);
    },
    graphReadModel: sqlGraphReadModel({ database }),
  };
}

describe('sqlGraphReadModel', () => {
  runGraphReadModelContract({ createStore: createSqlStore });
});
