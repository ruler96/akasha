import {
  archiveBoxStatement,
  createBoxStatement,
  createEntityStatements,
  insertEdgeStatement,
  insertFactStatements,
  intakeStatements,
  MediaType,
  segmentsOf,
} from '@akasha/core';
import { describe } from 'vitest';
import { runHarnessReadModelContract, type HarnessSeed } from '../../core/test/contract/harness-read-model-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { NOW } from '../../core/test/graph-fixture';
import { sqlHarnessReadModel } from '../src';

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
      await database.transaction(
        intakeStatements({
          sourceId: id,
          mediaType: MediaType.Note,
          contentHash: id,
          domain,
          sensitivity,
          boxId,
          at: NOW,
          excerpts: segmentsOf({ text: id }),
          title: id,
          occurredAt: null,
          url: null,
          intakeModel: 'test',
          injectionSuspected,
          divergences: [],
          originalDate: null,
          externalReference: null,
        }),
      );
      if (supersededBy !== null) {
        await database.run({ sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: [supersededBy, id] });
      }
    },
    entity: async ({ name, boxId, domain, sensitivity }) => {
      await database.transaction(
        createEntityStatements({ request: { name, aliases: [] }, domain, sensitivity, boxId, originSourceId: ORIGIN_SOURCE_ID }),
      );
      const row = await database.first<{ id: number }>({
        sql: 'SELECT id FROM entities WHERE canonical_name = ? AND box_id = ?',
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
