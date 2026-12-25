import { EntityKind, MediaType, segmentsOf, EntityRole } from '@akasha/core';
import { createEntityStatements, insertEdgeStatement, insertFactStatements, intakeStatements } from '../../src/adapters/graph-statements';
import { describe } from 'vitest';
import { runHarnessReadModelContract, type HarnessSeed } from '../../../core/test/contract/harness-read-model-contract';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { NOW } from './graph-fixture';
import { archiveBoxStatement, createBoxStatement } from '../../src/adapters/boxes';
import { sqlHarnessReadModel } from '../../src';
import { sourceIntakeStatements } from './contract-seeds';

const ORIGIN_SOURCE_ID = 'source-contract';

function sqlSeedOf({ database }: { database: NodeSqliteDatabase }): HarnessSeed {
  const idOfBox = async ({ slug }: { slug: string }): Promise<number> => {
    const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
    if (row === null) throw new Error(`Box not seeded: ${slug}`);
    return row.id;
  };
  return {
    box: async ({ slug, domain, sensitivity, restricted, archived }) => {
      await database.transaction([createBoxStatement({ slug, name: slug, description: null, domain, sensitivity, restricted, at: NOW })]);
      const boxId = await idOfBox({ slug });
      if (archived) await database.transaction([archiveBoxStatement({ boxId, at: NOW })]);
      return boxId;
    },
    source: async ({ id, boxId, domain, sensitivity, injectionSuspected, supersededBy }) => {
      await database.transaction(sourceIntakeStatements({ id, boxId, domain, sensitivity, injectionSuspected }));
      if (supersededBy !== null) {
        await database.run({ sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: [supersededBy, id] });
      }
    },
    entity: async ({ name, boxId, domain, sensitivity }) => {
      await database.transaction(
        createEntityStatements({
          request: { name, aliases: [], kind: EntityKind.Person },
          domain,
          sensitivity,
          boxId,
          originSourceId: ORIGIN_SOURCE_ID,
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
    },
  };
}

describe('sqlHarnessReadModel contract', () => {
  runHarnessReadModelContract({
    createFixture: async () => {
      const database = new NodeSqliteDatabase();
      return { readModel: sqlHarnessReadModel({ database }), seed: sqlSeedOf({ database }) };
    },
  });
});
