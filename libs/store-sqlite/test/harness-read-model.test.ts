import { AgentRole, boxScopeOf, Domain, Sensitivity, type GrantScope, enrichmentEligibilityOf, visibleOriginPolicyOf } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlHarnessReadModel } from '../src';
import { createBoxStatement } from '../src/boxes';
import { NodeSqliteDatabase } from './node-sqlite-database';

const NOW = '2026-12-20T10:00:00.000Z';
const OPEN_BOX = 'work-open';
const VAULT_BOX = 'work-vault';

function ownerScopeOf({ allowedBoxes }: { allowedBoxes: string[] | null }): GrantScope {
  return { role: AgentRole.Owner, allowedBoxes };
}

async function seededDatabase(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    createBoxStatement({
      slug: OPEN_BOX,
      name: OPEN_BOX,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: false,
      at: NOW,
    }),
    createBoxStatement({
      slug: VAULT_BOX,
      name: VAULT_BOX,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: true,
      at: NOW,
    }),
  ]);
  return database;
}

describe('sqlHarnessReadModel', () => {
  it('counts an empty brain as zero everywhere and lists the owner every box with zero counts', async () => {
    const readModel = sqlHarnessReadModel({ database: await seededDatabase() });
    const boxScope = boxScopeOf({ scope: ownerScopeOf({ allowedBoxes: null }) });

    expect(await readModel.recentFacts({ boxScope, limit: 5 })).toEqual([]);
    expect(await readModel.pendingEnrichmentCount({ boxScope, eligibility: enrichmentEligibilityOf() })).toBe(0);
    expect(await readModel.proposedCounts({ boxScope, visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }) })).toEqual({
      facts: 0,
      relationships: 0,
      automaticRelationships: 0,
    });
    const boxes = await readModel.boxCounts({ boxScope });
    expect(boxes.map((box) => box.slug)).toEqual(expect.arrayContaining([OPEN_BOX, VAULT_BOX]));
    expect(boxes.every((box) => box.sources === 0 && box.facts === 0 && box.entities === 0)).toBe(true);
  });

  it('lists only the boxes the scope names', async () => {
    const readModel = sqlHarnessReadModel({ database: await seededDatabase() });

    const boxes = await readModel.boxCounts({ boxScope: boxScopeOf({ scope: ownerScopeOf({ allowedBoxes: [OPEN_BOX] }) }) });

    expect(boxes.map((box) => box.slug)).toEqual([OPEN_BOX]);
  });
});
