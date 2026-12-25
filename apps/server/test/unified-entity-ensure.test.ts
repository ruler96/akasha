import {
  AgentRole,
  CandidateReason,
  CandidateStatus,
  Domain,
  EntityKind,
  Sensitivity,
  type GrantScope,
  type SqlDatabase,
} from '@akasha/core';
import { sqlAuditLog, sqlEntityRepository, sqlUnifiedEntityRepository, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { ensureEntities } from '../src/entities';
import { withBrain } from './adapters/brain';
import { createOwner } from './owners';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const AT = '2026-12-01T00:00:00.000Z';
const SOURCE_ID = 'source-ensure';
const CAREER_SLUG = 'work-personal';
const CLIENT_SLUG = 'work-secret';

async function boxIdOf({ database, slug }: { database: SqlDatabase; slug: string }): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (row === null) throw new Error(`box missing: ${slug}`);
  return row.id;
}

async function writeNames({
  database,
  slug,
  requests,
  sensitivity,
  grant = OWNER_SCOPE,
}: {
  database: SqlDatabase;
  slug: string;
  requests: { name: string; aliases: string[]; kind: EntityKind }[];
  sensitivity: Sensitivity;
  grant?: GrantScope;
}): Promise<void> {
  const ensured = await ensureEntities({
    entities: sqlEntityRepository({ database }),
    unifiedEntities: sqlUnifiedEntityRepository({ database }),
    auditLog: sqlAuditLog({ database }),
    grant,
    requests,
    domain: Domain.Work,
    sensitivity,
    boxId: await boxIdOf({ database, slug }),
    model: 'test',
    sourceId: SOURCE_ID,
    at: AT,
  });
  await sqlUnitOfWork({ database }).commit({ operations: ensured.operations });
}

describe('ensureEntities writes through the unified names', () => {
  it('attaches a name visible in another box to the same person, with no merge candidate', async () => {
    const owner = await createOwner();
    const counts = await withBrain({
      owner,
      work: async (database) => {
        await writeNames({
          database,
          slug: CAREER_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Personal,
        });
        await writeNames({
          database,
          slug: CLIENT_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Secret,
        });
        return {
          persons: await database.all<{ entityId: number }>({ sql: 'SELECT DISTINCT entity_id AS entityId FROM entity_names', params: [] }),
          names: await database.all<{ boxId: number }>({ sql: 'SELECT box_id AS boxId FROM entity_names', params: [] }),
          candidates: await database.all<{ id: number }>({ sql: 'SELECT id FROM entity_merge_candidates', params: [] }),
        };
      },
    });
    expect(counts.persons).toHaveLength(1);
    expect(counts.names).toHaveLength(2);
    expect(counts.candidates).toEqual([]);
  });

  it('creates a second person for an alias-only match and records one pending alias candidate, with no merge', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await writeNames({
          database,
          slug: CAREER_SLUG,
          requests: [{ name: 'Beatriz Souza', aliases: ['Bia'], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Personal,
        });
        await writeNames({
          database,
          slug: CLIENT_SLUG,
          requests: [{ name: 'Bia', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Secret,
        });
        return {
          persons: await database.all<{ entityId: number }>({ sql: 'SELECT DISTINCT entity_id AS entityId FROM entity_names', params: [] }),
          candidates: await database.all<{ reason: string; status: string }>({
            sql: 'SELECT reason, status FROM entity_merge_candidates',
            params: [],
          }),
          redirects: await database.all<{ legacyEntityId: number }>({
            sql: 'SELECT from_entity_id AS legacyEntityId FROM entity_redirects',
            params: [],
          }),
        };
      },
    });
    expect(result.persons).toHaveLength(2);
    expect(result.candidates).toEqual([{ reason: CandidateReason.AliasOnly, status: CandidateStatus.Pending }]);
    expect(result.redirects).toEqual([]);
  });

  it('creates a new person, and reports no match, when the only same name is in a box the writer cannot see', async () => {
    const owner = await createOwner();
    const result = await withBrain({
      owner,
      work: async (database) => {
        await writeNames({
          database,
          slug: CLIENT_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Secret,
        });
        await writeNames({
          database,
          slug: CAREER_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Personal,
          grant: { role: AgentRole.Owner, allowedBoxes: [CAREER_SLUG] },
        });
        return {
          persons: await database.all<{ entityId: number }>({ sql: 'SELECT DISTINCT entity_id AS entityId FROM entity_names', params: [] }),
          candidates: await database.all<{ id: number }>({ sql: 'SELECT id FROM entity_merge_candidates', params: [] }),
        };
      },
    });
    expect(result.persons).toHaveLength(2);
    expect(result.candidates).toEqual([]);
  });
});
