import { AgentRole, type GrantScope } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlRoleReadModel } from '../src';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const UNKNOWN_ID = 'source-missing';
const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };

describe('sqlRoleReadModel on an empty brain', () => {
  it('answers absent sources and facts with null and empty lists', async () => {
    const readModel = sqlRoleReadModel({ database: new NodeSqliteDatabase() });

    expect(await readModel.source({ scope: OWNER_SCOPE, sourceId: UNKNOWN_ID })).toBeNull();
    expect(await readModel.readableSource({ scope: OWNER_SCOPE, sourceId: UNKNOWN_ID })).toBeNull();
    expect(await readModel.queueItem({ scope: OWNER_SCOPE, sourceId: UNKNOWN_ID })).toBeNull();
    expect(await readModel.fact({ scope: OWNER_SCOPE, factId: 1 })).toBeNull();
    expect(await readModel.sourceMedia({ sourceId: UNKNOWN_ID })).toEqual([]);
    expect(await readModel.pending({ scope: OWNER_SCOPE, limit: 5 })).toEqual([]);
    expect(await readModel.queuedSources({ scope: OWNER_SCOPE, sourceIds: [UNKNOWN_ID], limit: 5 })).toEqual([]);
    expect(await readModel.recentSources({ scope: OWNER_SCOPE, boxId: 1, limit: 5 })).toEqual([]);
  });
});

describe('sqlRoleReadModel relationships on an empty brain', () => {
  it('answers the edges of an entity and between two entities with empty lists', async () => {
    const readModel = sqlRoleReadModel({ database: new NodeSqliteDatabase() });
    const asOf = '2026-12-22';

    expect(await readModel.neighborEdges({ scope: OWNER_SCOPE, entityId: 1, boxId: 1, asOf, limit: 5 })).toEqual([]);
    expect(await readModel.edgesBetween({ scope: OWNER_SCOPE, entityId: 1, otherEntityId: 2, boxId: 1, limit: 5 })).toEqual([]);
  });
});
