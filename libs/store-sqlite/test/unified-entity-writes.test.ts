import { AgentRole, Domain, EntityKind, EntityRole, normalizeText, Sensitivity } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlEntityRepository, sqlUnifiedEntityRepository, sqlUnitOfWork } from '../src';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { CAREER_BOX, CLIENT_BOX, boxIdBySlug, seedBoxes } from './box-fixture';

const OWNER_GRANT = { role: AgentRole.Owner, allowedBoxes: null };
const CAREER_ONLY_GRANT = { role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] };
const ANA = 'Ana Souza';
const ANA_KEY = normalizeText({ text: ANA });
const SOURCE_ID = 'source-intake';
const AT = '2026-12-01T00:00:00.000Z';

async function setupBoxes(database: NodeSqliteDatabase): Promise<{ careerId: number; clientId: number }> {
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX] });
  return {
    careerId: await boxIdBySlug({ database, slug: CAREER_BOX.slug }),
    clientId: await boxIdBySlug({ database, slug: CLIENT_BOX.slug }),
  };
}

async function createAna({ database, boxId }: { database: NodeSqliteDatabase; boxId: number }): Promise<number> {
  const operation = sqlEntityRepository({ database }).createEntityOperation({
    request: { name: ANA, aliases: ['Ana'], kind: EntityKind.Person },
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId,
    originSourceId: SOURCE_ID,
    at: AT,
    mergeCandidates: [],
    role: EntityRole.None,
  });
  await sqlUnitOfWork({ database }).commit({ operations: [operation] });
  const created = await database.first<{ id: number }>({
    sql: 'SELECT entity_id AS id FROM entity_names WHERE box_id = ?',
    params: [boxId],
  });
  if (created === null) throw new Error('entity name row was not written');
  return created.id;
}

describe('unified entity writes', () => {
  it('creates the person, its name row for the box and its alias rows, and no legacy entity', async () => {
    const database = new NodeSqliteDatabase();
    const { careerId } = await setupBoxes(database);

    await createAna({ database, boxId: careerId });

    const names = await database.all<{ name: string; normalizedName: string; kind: string; boxId: number }>({
      sql: 'SELECT name, normalized_name AS normalizedName, kind, box_id AS boxId FROM entity_names',
      params: [],
    });
    const aliases = await database.all<{ alias: string }>({
      sql: 'SELECT alias FROM entity_aliases_unified ORDER BY alias',
      params: [],
    });
    const legacy = await database.all<{ id: number }>({ sql: 'SELECT id FROM entities', params: [] });

    expect(names).toEqual([{ name: ANA, normalizedName: ANA_KEY, kind: EntityKind.Person, boxId: careerId }]);
    expect(aliases.map((row) => row.alias)).toEqual(['Ana', ANA]);
    expect(legacy).toEqual([]);
  });

  it('attaches a second box to the same person through its name row, and adds the box name row', async () => {
    const database = new NodeSqliteDatabase();
    const { careerId, clientId } = await setupBoxes(database);
    const entityId = await createAna({ database, boxId: careerId });
    const repository = sqlUnifiedEntityRepository({ database });

    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.attachNameOperation({
          entityId,
          boxId: clientId,
          name: ANA,
          normalizedName: ANA_KEY,
          kind: EntityKind.Person,
          domain: Domain.Work,
          sensitivity: Sensitivity.Secret,
          originSourceId: SOURCE_ID,
          at: AT,
        }),
      ],
    });

    const boxes = await database.all<{ entityId: number; boxId: number }>({
      sql: 'SELECT entity_id AS entityId, box_id AS boxId FROM entity_names ORDER BY box_id',
      params: [],
    });

    expect(boxes).toEqual([
      { entityId, boxId: careerId },
      { entityId, boxId: clientId },
    ]);
  });

  it('adds the box name row only once when the same attach runs twice', async () => {
    const database = new NodeSqliteDatabase();
    const { careerId, clientId } = await setupBoxes(database);
    const entityId = await createAna({ database, boxId: careerId });
    const attach = sqlUnifiedEntityRepository({ database }).attachNameOperation({
      entityId,
      boxId: clientId,
      name: ANA,
      normalizedName: ANA_KEY,
      kind: EntityKind.Person,
      domain: Domain.Work,
      sensitivity: Sensitivity.Secret,
      originSourceId: SOURCE_ID,
      at: AT,
    });

    await sqlUnitOfWork({ database }).commit({ operations: [attach] });
    await sqlUnitOfWork({ database }).commit({ operations: [attach] });

    const rows = await database.all<{ count: number }>({
      sql: 'SELECT COUNT(*) AS count FROM entity_names WHERE box_id = ?',
      params: [clientId],
    });

    expect(rows).toEqual([{ count: 1 }]);
  });

  it('returns only the names in boxes the grant can see', async () => {
    const database = new NodeSqliteDatabase();
    const { careerId, clientId } = await setupBoxes(database);
    const entityId = await createAna({ database, boxId: careerId });
    const attach = sqlUnifiedEntityRepository({ database }).attachNameOperation({
      entityId,
      boxId: clientId,
      name: ANA,
      normalizedName: ANA_KEY,
      kind: EntityKind.Person,
      domain: Domain.Work,
      sensitivity: Sensitivity.Secret,
      originSourceId: SOURCE_ID,
      at: AT,
    });
    await sqlUnitOfWork({ database }).commit({ operations: [attach] });

    const repository = sqlUnifiedEntityRepository({ database });
    const visibleToCareer = await repository.visibleNamesByNormalizedName({ grant: CAREER_ONLY_GRANT, normalizedName: ANA_KEY });
    const visibleToOwner = await repository.visibleNamesByNormalizedName({ grant: OWNER_GRANT, normalizedName: ANA_KEY });

    expect(visibleToCareer.map((name) => name.boxSlug)).toEqual([CAREER_BOX.slug]);
    expect(visibleToOwner.map((name) => name.boxSlug)).toEqual([CAREER_BOX.slug, CLIENT_BOX.slug]);
  });
});
