import { EntityKind, AgentRole, normalizeText, EntityRole, boxScopeOf } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlEntityRepository, sqlUnitOfWork } from '../src';
import { NOW, WORK_SOURCE, boxIdOf, seedEntity, seedSources } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const OWNER_GRANT = { role: AgentRole.Owner, allowedBoxes: null };

describe('sqlEntityRepository', () => {
  it('lists the entities whose alias matches, and every entity visible in the grant', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: ['Rafa'], source: WORK_SOURCE });
    const repository = sqlEntityRepository({ database });

    const byAlias = await repository.aliasCandidates({
      boxScope: boxScopeOf({ scope: OWNER_GRANT }),
      normalizedAlias: normalizeText({ text: 'Rafa' }),
    });
    const visible = await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });

    expect(byAlias.map((candidate) => candidate.entityId)).toEqual([entityId]);
    expect(visible.map((candidate) => candidate.name)).toEqual(['Rafael Lima']);
    expect(visible[0]?.boxId).toBe(boxIdOf({ source: WORK_SOURCE }));
  });

  it('reads the canonical name, domain, sensitivity and box of one entity', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const entityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });

    expect(await sqlEntityRepository({ database }).entityScope({ entityId })).toEqual({
      canonicalName: 'Rafael Lima',
      domain: WORK_SOURCE.domain,
      sensitivity: WORK_SOURCE.sensitivity,
      boxId: boxIdOf({ source: WORK_SOURCE }),
    });
  });

  it('creates an entity and its aliases keyed by canonical name and box, as one unit', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const boxId = boxIdOf({ source: WORK_SOURCE });

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlEntityRepository({ database }).createEntityOperation({
          request: { name: 'Carla', aliases: ['Carlinha'], kind: EntityKind.Person },
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId,
          originSourceId: WORK_SOURCE.id,
          at: NOW,
          mergeCandidates: [],
          role: EntityRole.None,
        }),
      ],
    });

    expect(
      await database.all({
        sql: 'SELECT normalized_alias AS alias FROM entity_aliases_unified WHERE box_id = ? ORDER BY alias',
        params: [boxId],
      }),
    ).toEqual(expect.arrayContaining([{ alias: 'carla' }, { alias: 'carlinha' }]));
  });

  it('merges one entity into another as one unit', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const fromEntityId = await seedEntity({ database, name: 'Rafael', aliases: [], source: WORK_SOURCE });
    const intoEntityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlEntityRepository({ database }).mergeEntitiesOperation({ fromEntityId, intoEntityId, at: '2026-12-22T00:00:00.000Z' }),
      ],
    });

    expect(await database.first({ sql: 'SELECT id FROM entities_unified WHERE id = ?', params: [fromEntityId] })).toBeNull();
  });
});
