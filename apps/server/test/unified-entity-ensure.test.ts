import { AgentRole, CandidateReason, CandidateStatus, Domain, EntityKind, Sensitivity, type GrantScope } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { ensureEntities } from '../src/entities';
import { withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { createOwner } from './owners';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const AT = '2026-12-01T00:00:00.000Z';
const SOURCE_ID = 'source-ensure';
const CAREER_SLUG = 'work-personal';
const CLIENT_SLUG = 'work-secret';

async function boxIdOf({ ports, slug }: { ports: BrainTestPorts; slug: string }): Promise<number> {
  const [id] = await ports.boxInspection.boxIdsBySlug({ slug });
  if (id === undefined) throw new Error(`box missing: ${slug}`);
  return id;
}

async function writeNames({
  ports,
  slug,
  requests,
  sensitivity,
  grant = OWNER_SCOPE,
}: {
  ports: BrainTestPorts;
  slug: string;
  requests: { name: string; aliases: string[]; kind: EntityKind }[];
  sensitivity: Sensitivity;
  grant?: GrantScope;
}): Promise<void> {
  const ensured = await ensureEntities({
    entities: ports.repositories.entityRepository,
    unifiedEntities: ports.repositories.unifiedEntityRepository,
    auditLog: ports.repositories.auditLog,
    grant,
    requests,
    domain: Domain.Work,
    sensitivity,
    boxId: await boxIdOf({ ports, slug }),
    model: 'test',
    sourceId: SOURCE_ID,
    at: AT,
  });
  await ports.repositories.unitOfWork.commit({ operations: ensured.operations });
}

describe('ensureEntities writes through the unified names', () => {
  it('attaches a name visible in another box to the same person, with no merge candidate', async () => {
    const owner = await createOwner();
    const counts = await withBrainPorts({
      owner,
      work: async (ports) => {
        await writeNames({
          ports,
          slug: CAREER_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Personal,
        });
        await writeNames({
          ports,
          slug: CLIENT_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Secret,
        });
        return {
          persons: await ports.graphInspection.personEntityIds(),
          names: await ports.graphInspection.nameBoxIds(),
          candidates: await ports.graphInspection.mergeCandidateIds(),
        };
      },
    });
    expect(counts.persons).toHaveLength(1);
    expect(counts.names).toHaveLength(2);
    expect(counts.candidates).toEqual([]);
  });

  it('creates a second person for an alias-only match and records one pending alias candidate, with no merge', async () => {
    const owner = await createOwner();
    const result = await withBrainPorts({
      owner,
      work: async (ports) => {
        await writeNames({
          ports,
          slug: CAREER_SLUG,
          requests: [{ name: 'Beatriz Souza', aliases: ['Bia'], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Personal,
        });
        await writeNames({
          ports,
          slug: CLIENT_SLUG,
          requests: [{ name: 'Bia', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Secret,
        });
        return {
          persons: await ports.graphInspection.personEntityIds(),
          candidates: await ports.graphInspection.mergeCandidateStatuses(),
          redirects: await ports.graphInspection.redirectedEntityIds(),
        };
      },
    });
    expect(result.persons).toHaveLength(2);
    expect(result.candidates).toEqual([{ reason: CandidateReason.AliasOnly, status: CandidateStatus.Pending }]);
    expect(result.redirects).toEqual([]);
  });

  it('creates a new person, and reports no match, when the only same name is in a box the writer cannot see', async () => {
    const owner = await createOwner();
    const result = await withBrainPorts({
      owner,
      work: async (ports) => {
        await writeNames({
          ports,
          slug: CLIENT_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Secret,
        });
        await writeNames({
          ports,
          slug: CAREER_SLUG,
          requests: [{ name: 'Ana Souza', aliases: [], kind: EntityKind.Person }],
          sensitivity: Sensitivity.Personal,
          grant: { role: AgentRole.Owner, allowedBoxes: [CAREER_SLUG] },
        });
        return {
          persons: await ports.graphInspection.personEntityIds(),
          candidates: await ports.graphInspection.mergeCandidateIds(),
        };
      },
    });
    expect(result.persons).toHaveLength(2);
    expect(result.candidates).toEqual([]);
  });
});
