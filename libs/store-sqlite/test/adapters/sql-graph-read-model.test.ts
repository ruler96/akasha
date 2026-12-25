import { describe } from 'vitest';
import { Domain, EntityKind, MediaType, normalizeText, ReviewOrigin, Sensitivity } from '@akasha/core';
import { runGraphReadModelContract, type GraphStore } from '../../../core/test/contract/graph-read-model-contract';
import { NOW, seedSources } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { sqlGraphReadModel } from '../../src';
import { createBoxStatement } from '../../src/adapters/boxes';
import { intakeStatements } from '../../src/adapters/graph-statements';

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

async function ownerSourceOfBox({ database, boxId }: { database: NodeSqliteDatabase; boxId: number }): Promise<string> {
  const sourceId = `${CONTRACT_SOURCE_ID}-box-${boxId}`;
  const existing = await database.first<{ id: string }>({ sql: 'SELECT id FROM sources WHERE id = ?', params: [sourceId] });
  if (existing !== null) return sourceId;
  const box = await database.first<{ domain: Domain; sensitivity: Sensitivity }>({
    sql: 'SELECT domain, sensitivity FROM boxes WHERE id = ?',
    params: [boxId],
  });
  if (box === null) throw new Error(`Box not seeded: ${boxId}`);
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: sourceId.padEnd(64, '0'),
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId,
      at: NOW,
      excerpts: [],
      title: sourceId,
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate: null,
      externalReference: null,
    }),
  );
  return sourceId;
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
        { sql: 'INSERT INTO entities_unified (created_at) VALUES (?)', params: [NOW] },
        {
          sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
            SELECT last_insert_rowid(), ?, ?, ?, ?, ?, domain, sensitivity, id FROM boxes WHERE id = ?`,
          params: [name, normalizeText({ text: name }), EntityKind.Person, CONTRACT_SOURCE_ID, NOW, boxId],
        },
      ]);
      return idOf({ database, sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?', params: [name, boxId] });
    },
    seedEdge: async (edge) => {
      const ownerSourceId = await ownerSourceOfBox({ database, boxId: edge.boxId });
      await database.transaction([
        {
          sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin)
            SELECT ?, ?, ?, NULL, ?, ?, 1, 'contract', ?, '', ?, domain, sensitivity, id, ? FROM boxes WHERE id = ?`,
          params: [
            edge.fromEntityId,
            edge.toEntityId,
            edge.relation,
            edge.validFrom,
            edge.validTo,
            edge.status,
            ownerSourceId,
            ReviewOrigin.Owner,
            edge.boxId,
          ],
        },
      ]);
      return idOf({
        database,
        sql: 'SELECT id FROM edges_unified WHERE from_entity_id = ? AND to_entity_id = ? AND relation = ? AND valid_from = ?',
        params: [edge.fromEntityId, edge.toEntityId, edge.relation, edge.validFrom],
      });
    },
    seedNameInBox: async ({ entityId, name, boxId }) => {
      await database.transaction([
        {
          sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
            SELECT ?, ?, ?, n.kind, n.origin_source_id, ?, b.domain, b.sensitivity, b.id FROM entity_names n JOIN boxes b ON b.id = ?
            WHERE n.entity_id = ? ORDER BY n.id LIMIT 1`,
          params: [entityId, name, normalizeText({ text: name }), NOW, boxId, entityId],
        },
      ]);
    },
    graphReadModel: sqlGraphReadModel({ database }),
  };
}

describe('sqlGraphReadModel', () => {
  runGraphReadModelContract({ createStore: createSqlStore });
});
