import { AgentRole, type GrantScope, boxScopeOf, enrichmentEligibilityOf, sourceEligibilityOf } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlRoleReadModel } from '../src';
import { NodeSqliteDatabase } from './node-sqlite-database';

const UNKNOWN_ID = 'source-missing';
const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };

describe('sqlRoleReadModel on an empty brain', () => {
  it('answers absent sources and facts with null and empty lists', async () => {
    const readModel = sqlRoleReadModel({ database: new NodeSqliteDatabase() });

    expect(await readModel.source({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }), sourceId: UNKNOWN_ID })).toBeNull();
    expect(await readModel.readableSource({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }), sourceId: UNKNOWN_ID })).toBeNull();
    expect(await readModel.queueItem({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }), sourceId: UNKNOWN_ID })).toBeNull();
    expect(await readModel.fact({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }), factId: 1 })).toBeNull();
    expect(await readModel.sourceMedia({ sourceId: UNKNOWN_ID })).toEqual([]);
    expect(
      await readModel.pending({ boxScope: boxScopeOf({ scope: OWNER_SCOPE }), eligibility: enrichmentEligibilityOf(), limit: 5 }),
    ).toEqual([]);
    expect(
      await readModel.queuedSources({
        boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        sourceIds: [UNKNOWN_ID],
        eligibility: enrichmentEligibilityOf(),
        limit: 5,
      }),
    ).toEqual([]);
    expect(
      await readModel.recentSources({
        boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        boxId: 1,
        sourceEligibility: sourceEligibilityOf(),
        limit: 5,
      }),
    ).toEqual([]);
  });
});
