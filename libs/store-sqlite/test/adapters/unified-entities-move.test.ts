import { describe, expect, it } from 'vitest';
import { Domain, Sensitivity, newEdgeReviewOf, RelationshipReview } from '@akasha/core';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';
import { unifiedEntitiesMigrationSql } from '../../src/adapters/unified-entities-migration-schema';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { sqlSourceMoveRepository } from '../../src';
import { boxIdBySlug } from './box-fixture';
import { seedTwoBoxPeople } from './unified-entities-fixture';

const UNREFERENCED_IN_OWN_BOX_SQL = `SELECT COUNT(*) AS total FROM facts_unified f
  WHERE NOT EXISTS (SELECT 1 FROM entity_names n WHERE n.entity_id = f.subject_entity_id AND n.box_id = f.box_id)
  OR (f.object_entity_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entity_names n WHERE n.entity_id = f.object_entity_id AND n.box_id = f.box_id))`;

async function migratedDatabase(): Promise<NodeSqliteDatabase> {
  const unifiedIndex = SCHEMA_MIGRATIONS.indexOf(unifiedEntitiesMigrationSql());
  const database = new NodeSqliteDatabase({ migrations: SCHEMA_MIGRATIONS.slice(0, unifiedIndex) });
  await seedTwoBoxPeople({ database });
  SCHEMA_MIGRATIONS.slice(unifiedIndex).forEach((migration) => database.exec(migration));
  return database;
}

async function anaCareerSourceOf({ database }: { database: NodeSqliteDatabase }): Promise<string> {
  const row = await database.first<{ sourceId: string }>({
    sql: `SELECT n.origin_source_id AS sourceId FROM entity_names n JOIN boxes b ON b.id = n.box_id
      WHERE n.normalized_name = 'ana souza' AND b.slug = 'career'`,
    params: [],
  });
  if (row === null) throw new Error('Ana has no career name row');
  return row.sourceId;
}

const MANY_PEOPLE_COUNT = 600;
const MANY_PEOPLE_FIRST_ID = 100000;

describe('moving a source on migrated data', () => {
  it('moves the source rows and its name rows to the target box', async () => {
    const database = await migratedDatabase();
    const sourceId = await anaCareerSourceOf({ database });
    const clientBoxId = await boxIdBySlug({ database, slug: 'client-alpha' });

    await sqlSourceMoveRepository({ database }).moveSources({
      newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
      sources: [{ sourceId, fromBoxId: await boxIdBySlug({ database, slug: 'career' }) }],
      target: { boxId: clientBoxId, domain: Domain.Work, sensitivity: Sensitivity.Secret },
      audits: [],
    });

    const movedFacts = await database.all<{ box_id: number }>({
      sql: 'SELECT box_id FROM facts_unified WHERE source_id = ?',
      params: [sourceId],
    });
    expect(movedFacts.length).toBeGreaterThan(0);
    expect(movedFacts.every((fact) => fact.box_id === clientBoxId)).toBe(true);
    const leftInCareer = await database.first<{ total: number }>({
      sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE origin_source_id = ? AND box_id <> ?',
      params: [sourceId, clientBoxId],
    });
    expect(leftInCareer).toEqual({ total: 0 });
  });

  it('keeps every fact in a box that has a name row for its subject and object', async () => {
    const database = await migratedDatabase();
    const sourceId = await anaCareerSourceOf({ database });

    await sqlSourceMoveRepository({ database }).moveSources({
      newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
      sources: [{ sourceId, fromBoxId: await boxIdBySlug({ database, slug: 'career' }) }],
      target: { boxId: await boxIdBySlug({ database, slug: 'client-alpha' }), domain: Domain.Work, sensitivity: Sensitivity.Secret },
      audits: [],
    });

    expect(await database.first<{ total: number }>({ sql: UNREFERENCED_IN_OWN_BOX_SQL, params: [] })).toEqual({ total: 0 });
  });

  it('keeps the same entity id for the person across the moved box', async () => {
    const database = await migratedDatabase();
    const sourceId = await anaCareerSourceOf({ database });
    const entityIdsBefore = await database.all<{ entity_id: number }>({
      sql: "SELECT DISTINCT entity_id FROM entity_names WHERE normalized_name = 'ana souza' ORDER BY entity_id",
      params: [],
    });

    await sqlSourceMoveRepository({ database }).moveSources({
      newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
      sources: [{ sourceId, fromBoxId: await boxIdBySlug({ database, slug: 'career' }) }],
      target: { boxId: await boxIdBySlug({ database, slug: 'client-alpha' }), domain: Domain.Work, sensitivity: Sensitivity.Secret },
      audits: [],
    });

    const entityIdsAfter = await database.all<{ entity_id: number }>({
      sql: "SELECT DISTINCT entity_id FROM entity_names WHERE normalized_name = 'ana souza' ORDER BY entity_id",
      params: [],
    });
    expect(entityIdsAfter).toEqual(entityIdsBefore);
  });

  it('moves a source that references 600 people in one move', async () => {
    const database = await migratedDatabase();
    const careerBoxId = await boxIdBySlug({ database, slug: 'career' });
    const clientBoxId = await boxIdBySlug({ database, slug: 'client-alpha' });
    const sourceId = await anaCareerSourceOf({ database });
    const people = Array.from({ length: MANY_PEOPLE_COUNT }, (_, index) => ({ id: MANY_PEOPLE_FIRST_ID + index, name: `Person ${index}` }));
    await Promise.all(
      people.map((person) =>
        database.run({ sql: 'INSERT INTO entities_unified (id, created_at) VALUES (?, ?)', params: [person.id, '2026-01-01'] }),
      ),
    );
    await Promise.all(
      people.map((person) =>
        database.run({
          sql: `INSERT INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
            VALUES (?, ?, ?, 'person', ?, '2026-01-01', 'work', 'personal', ?)`,
          params: [person.id, person.name, person.name.toLowerCase(), sourceId, careerBoxId],
        }),
      ),
    );
    await Promise.all(
      people.map((person) =>
        database.run({
          sql: `INSERT INTO facts_unified (subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id)
            VALUES (?, 'role', 'works here', NULL, '2026-01-01', NULL, 0.9, 'test', 'accepted', ?, NULL, 'work', 'personal', ?)`,
          params: [person.id, sourceId, careerBoxId],
        }),
      ),
    );

    await sqlSourceMoveRepository({ database }).moveSources({
      newEdgeReview: newEdgeReviewOf({ mode: RelationshipReview.AcceptAutomatically }),
      sources: [{ sourceId, fromBoxId: careerBoxId }],
      target: { boxId: clientBoxId, domain: Domain.Work, sensitivity: Sensitivity.Secret },
      audits: [],
    });

    const movedNames = await database.first<{ total: number }>({
      sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE box_id = ? AND entity_id >= ? AND entity_id < ?',
      params: [clientBoxId, MANY_PEOPLE_FIRST_ID, MANY_PEOPLE_FIRST_ID + MANY_PEOPLE_COUNT],
    });
    expect(movedNames).toEqual({ total: MANY_PEOPLE_COUNT });
  });
});
