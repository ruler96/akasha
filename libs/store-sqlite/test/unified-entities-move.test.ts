import { describe, expect, it } from 'vitest';
import { Domain, SCHEMA_MIGRATIONS, Sensitivity, UNIFIED_ENTITIES_MIGRATION_SQL } from '@akasha/core';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { sqlSourceMoveRepository } from '../src';
import { boxIdBySlug } from './box-fixture';
import { seedTwoBoxPeople } from './unified-entities-fixture';

const UNREFERENCED_IN_OWN_BOX_SQL = `SELECT COUNT(*) AS total FROM facts_unified f
  WHERE NOT EXISTS (SELECT 1 FROM entity_names n WHERE n.entity_id = f.subject_entity_id AND n.box_id = f.box_id)
  OR (f.object_entity_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entity_names n WHERE n.entity_id = f.object_entity_id AND n.box_id = f.box_id))`;

async function migratedDatabase(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase({
    migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
  });
  await seedTwoBoxPeople({ database });
  database.exec(UNIFIED_ENTITIES_MIGRATION_SQL);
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

describe('moving a source on migrated data', () => {
  it('moves the source rows and its name rows to the target box', async () => {
    const database = await migratedDatabase();
    const sourceId = await anaCareerSourceOf({ database });
    const clientBoxId = await boxIdBySlug({ database, slug: 'client-alpha' });

    await sqlSourceMoveRepository({ database }).moveSources({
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
});
