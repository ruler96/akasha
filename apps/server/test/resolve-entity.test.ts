import { AgentRole, type GrantScope } from '@akasha/core';
import { sqlUnifiedEntityRepository } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { resolveEntity } from '../src/entities';
import { withBrain } from './adapters/brain';
import { createOwner } from './owners';
import { seedBrain } from './seed';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const SEEDED_ALIAS = 'Rafael';
const SEEDED_ENTITY_ID = 1;
const UNKNOWN_NAME = 'Ninguem da Silva';

describe('resolveEntity reads through the entity repository', () => {
  it('resolves a seeded entity by its alias and misses an unknown name', async () => {
    const owner = await createOwner();
    const found = await withBrain({
      owner,
      work: async (database) => {
        await seedBrain({ database });
        const unifiedEntities = sqlUnifiedEntityRepository({ database });
        return {
          alias: await resolveEntity({ unifiedEntities, grant: OWNER_SCOPE, name: SEEDED_ALIAS, scope: null }),
          unknown: await resolveEntity({ unifiedEntities, grant: OWNER_SCOPE, name: UNKNOWN_NAME, scope: null }),
        };
      },
    });
    expect(found.alias).toMatchObject({ entityId: SEEDED_ENTITY_ID });
    expect(found.unknown).toBeNull();
  });
});
