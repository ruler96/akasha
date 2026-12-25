import { EntityKind, normalizeText, EntityRole } from '@akasha/core';
import { createEntityStatements, insertEdgeStatement, insertFactStatements } from '../../src/adapters/graph-statements';
import { describe } from 'vitest';
import { runGraphRepositoryContract, type GraphInspector, type GraphSeed } from '../../../core/test/contract/graph-repository-contract';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { NOW } from './graph-fixture';
import { sqlGraphRepository, sqlUnitOfWork } from '../../src';
import { seedBoxWork, sourceIntakeStatements } from './contract-seeds';

async function lastIdOf({
  database,
  table,
}: {
  database: NodeSqliteDatabase;
  table: 'facts_unified' | 'edges' | 'edges_unified';
}): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: `SELECT MAX(id) AS id FROM ${table}`, params: [] });
  if (row === null) throw new Error(`No row in ${table}`);
  return row.id;
}

function sqlSeedOf({ database }: { database: NodeSqliteDatabase }): GraphSeed {
  return {
    source: async ({ id, boxId, domain, sensitivity }) => {
      await database.transaction(sourceIntakeStatements({ id, boxId, domain, sensitivity, injectionSuspected: false }));
    },
    entity: async ({ name, boxId, domain, sensitivity, originSourceId }) => {
      await database.transaction(
        createEntityStatements({
          request: { name, aliases: [], kind: EntityKind.Person },
          domain,
          sensitivity,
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
    },
    alias: async ({ entityId, alias, originSourceId }) => {
      await database.run({
        sql: `INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id)
          SELECT ?, ?, entity_id, domain, sensitivity, box_id, ? FROM entity_names WHERE entity_id = ? ORDER BY id LIMIT 1`,
        params: [normalizeText({ text: alias }), alias, originSourceId, entityId],
      });
    },
    fact: async ({ subjectEntityId, predicate, objectText, validFrom, status, sourceId, boxId, domain, sensitivity }) => {
      await database.transaction(
        insertFactStatements({
          entity: { entityId: subjectEntityId },
          predicate,
          object: objectText,
          validFrom,
          validTo: null,
          confidence: 1,
          originModel: 'test',
          status,
          sourceId,
          domain,
          sensitivity,
          boxId,
          indexText: objectText,
        }),
      );
      return lastIdOf({ database, table: 'facts_unified' });
    },
    edge: async ({ fromEntityId, toEntityId, relation, status, sourceId, boxId, domain, sensitivity }) => {
      await database.transaction([
        insertEdgeStatement({
          from: { entityId: fromEntityId },
          to: { entityId: toEntityId },
          relationship: { relation, label: null, validFrom: NOW, validTo: null, confidence: 1, evidence: 'contract' },
          originModel: 'test',
          sourceId,
          domain,
          sensitivity,
          boxId,
          status,
        }),
      ]);
      return lastIdOf({ database, table: 'edges_unified' });
    },
  };
}

function sqlInspectorOf({ database }: { database: NodeSqliteDatabase }): GraphInspector {
  return {
    sources: () => database.all({ sql: 'SELECT id FROM sources ORDER BY id', params: [] }),
    queue: () => database.all({ sql: 'SELECT source_id AS sourceId, status FROM enrichment_queue ORDER BY source_id', params: [] }),
    entities: () =>
      database.all({
        sql: 'SELECT entity_id AS id, name AS canonicalName, origin_source_id AS originSourceId FROM entity_names ORDER BY entity_id',
        params: [],
      }),
    aliases: () =>
      database.all({
        sql: 'SELECT entity_id AS entityId, alias, origin_source_id AS originSourceId FROM entity_aliases_unified ORDER BY rowid',
        params: [],
      }),
    facts: () =>
      database.all({
        sql: `SELECT id, subject_entity_id AS subjectEntityId, predicate, object_text AS objectText, valid_to AS validTo,
          superseded_by AS supersededBy, status, source_id AS sourceId, box_id AS boxId FROM facts_unified ORDER BY id`,
        params: [],
      }),
    edges: () =>
      database.all({
        sql: 'SELECT id, from_entity_id AS fromEntityId, to_entity_id AS toEntityId, relation, status, review_origin AS reviewOrigin, source_id AS sourceId FROM edges_unified ORDER BY id',
        params: [],
      }),
    evidence: () =>
      database.all({
        sql: 'SELECT id, source_id AS sourceId, kind, quote, iso_date AS isoDate, box_id AS boxId FROM evidence_unified ORDER BY id',
        params: [],
      }),
    commitments: () =>
      database.all({
        sql: `SELECT id, owner_entity_id AS ownerEntityId, description, due_date AS dueDate, status, source_id AS sourceId,
          box_id AS boxId FROM commitments_unified ORDER BY id`,
        params: [],
      }),
    entityRedirects: () =>
      database.all({
        sql: 'SELECT from_entity_id AS fromEntityId, to_entity_id AS toEntityId, merge_origin AS mergeOrigin FROM entity_redirects ORDER BY from_entity_id',
        params: [],
      }),
    entityNames: () =>
      database.all({ sql: 'SELECT entity_id AS entityId, name, box_id AS boxId FROM entity_names ORDER BY id', params: [] }),
  };
}

describe('sqlGraphRepository contract', () => {
  runGraphRepositoryContract({
    createFixture: async () => {
      const database = new NodeSqliteDatabase();
      const boxId = await seedBoxWork({ database, slug: 'graph-open', restricted: false });
      const restrictedBoxId = await seedBoxWork({ database, slug: 'graph-vault', restricted: true });
      return {
        repository: sqlGraphRepository(),
        unitOfWork: sqlUnitOfWork({ database }),
        seed: sqlSeedOf({ database }),
        inspect: sqlInspectorOf({ database }),
        boxId,
        restrictedBoxId,
      };
    },
  });
});
