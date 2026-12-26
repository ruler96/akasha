import { expect, it } from 'vitest';
import { AgentRole, Domain, RelationKind, Sensitivity } from '../../src/contract';
import { boxScopeOf } from '../../src/boxes';
import { enrichmentEligibilityOf } from '../../src/graph-state-rules';
import type { GrantScope } from '../../src/types/boxes.types';
import { HIDDEN_OWNER_NAME } from '../../src/constants';
import { FactStatus } from '../../src/graph-enums';
import type { HarnessReadModel } from '../../src/harness-read-model-port';
import { visibleOriginPolicyOf } from '../../src/graph-state-rules';

type BoxSeed = { slug: string; domain: Domain; sensitivity: Sensitivity; restricted: boolean; archived: boolean };

type SourceSeed = {
  id: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  injectionSuspected: boolean;
  supersededBy: string | null;
};

type EntitySeed = { name: string; boxId: number; domain: Domain; sensitivity: Sensitivity };

type FactSeed = {
  subjectEntityId: number;
  predicate: string;
  objectText: string;
  validFrom: string;
  status: FactStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type EdgeSeed = {
  fromEntityId: number;
  toEntityId: number;
  relation: RelationKind;
  status: FactStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type HarnessSeed = {
  box(request: BoxSeed): Promise<number>;
  source(request: SourceSeed): Promise<void>;
  entity(request: EntitySeed): Promise<number>;
  fact(request: FactSeed): Promise<void>;
  edge(request: EdgeSeed): Promise<void>;
};

type HarnessReadModelFixture = { readModel: HarnessReadModel; seed: HarnessSeed };

const OWNER_GRANT: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const CHIEF_OF_STAFF_GRANT: GrantScope = { role: AgentRole.ChiefOfStaff, allowedBoxes: null };
const VAULT_GRANT: GrantScope = { role: AgentRole.ChiefOfStaff, allowedBoxes: ['work-vault'] };
const VALID_FROM = '2026-12-01T00:00:00.000Z';
const SEEDED_SLUGS = ['work-open', 'work-vault', 'work-archived', 'health-open'];

function seededSlugsOf({ boxes }: { boxes: { slug: string }[] }): string[] {
  return boxes.map((box) => box.slug).filter((slug) => SEEDED_SLUGS.includes(slug));
}

type VisibleBrain = { openBoxId: number; vaultBoxId: number; archivedBoxId: number; healthBoxId: number };

async function seedBrain({ seed }: { seed: HarnessSeed }): Promise<VisibleBrain> {
  const openBoxId = await seed.box({
    slug: 'work-open',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    restricted: false,
    archived: false,
  });
  const vaultBoxId = await seed.box({
    slug: 'work-vault',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    restricted: true,
    archived: false,
  });
  const archivedBoxId = await seed.box({
    slug: 'work-archived',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    restricted: false,
    archived: true,
  });
  const healthBoxId = await seed.box({
    slug: 'health-open',
    domain: Domain.Health,
    sensitivity: Sensitivity.Personal,
    restricted: false,
    archived: false,
  });
  return { openBoxId, vaultBoxId, archivedBoxId, healthBoxId };
}

export function runHarnessReadModelContract({ createFixture }: { createFixture: () => Promise<HarnessReadModelFixture> }): void {
  it('counts every box for the owner, including restricted and archived boxes', async () => {
    const { readModel, seed } = await createFixture();
    await seedBrain({ seed });

    const boxes = await readModel.boxCounts({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });

    expect(seededSlugsOf({ boxes })).toEqual(SEEDED_SLUGS);
  });

  it('hides restricted, archived and out-of-domain boxes from a role without a grant set', async () => {
    const { readModel, seed } = await createFixture();
    await seedBrain({ seed });

    const boxes = await readModel.boxCounts({ boxScope: boxScopeOf({ scope: CHIEF_OF_STAFF_GRANT }) });

    expect(seededSlugsOf({ boxes })).toEqual(['work-open']);
  });

  it('reaches a restricted box only through a named grant set', async () => {
    const { readModel, seed } = await createFixture();
    await seedBrain({ seed });

    const boxes = await readModel.boxCounts({ boxScope: boxScopeOf({ scope: VAULT_GRANT }) });

    expect(seededSlugsOf({ boxes })).toEqual(['work-vault']);
  });

  it('counts sources, facts and entities per visible box', async () => {
    const { readModel, seed } = await createFixture();
    const { openBoxId } = await seedBrain({ seed });
    await seed.source({
      id: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    const entityId = await seed.entity({ name: 'Rafael Lima', boxId: openBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.fact({
      subjectEntityId: entityId,
      predicate: 'works_at',
      objectText: 'Acme',
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      sourceId: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    const boxes = await readModel.boxCounts({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });

    expect(boxes.find((box) => box.slug === 'work-open')).toMatchObject({ sources: 1, facts: 1, entities: 1 });
  });

  it('hides facts from a box the role cannot see and reveals them through the grant set', async () => {
    const { readModel, seed } = await createFixture();
    const { vaultBoxId } = await seedBrain({ seed });
    await seed.source({
      id: 'source-vault',
      boxId: vaultBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    const entityId = await seed.entity({ name: 'Carla Souza', boxId: vaultBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.fact({
      subjectEntityId: entityId,
      predicate: 'signed',
      objectText: 'Lease',
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      sourceId: 'source-vault',
      boxId: vaultBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    expect(await readModel.recentFacts({ boxScope: boxScopeOf({ scope: CHIEF_OF_STAFF_GRANT }), limit: 5 })).toEqual([]);
    expect(await readModel.recentFacts({ boxScope: boxScopeOf({ scope: VAULT_GRANT }), limit: 5 })).toMatchObject([
      { subject: 'Carla Souza', predicate: 'signed', object: 'Lease', validFrom: VALID_FROM },
    ]);
  });

  it('masks the subject of a visible fact whose entity sits in a box the role cannot see', async () => {
    const { readModel, seed } = await createFixture();
    const { openBoxId, vaultBoxId } = await seedBrain({ seed });
    await seed.source({
      id: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    const vaultEntityId = await seed.entity({
      name: 'Henrique Alves',
      boxId: vaultBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    await seed.fact({
      subjectEntityId: vaultEntityId,
      predicate: 'manages',
      objectText: 'Project',
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      sourceId: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    expect(await readModel.recentFacts({ boxScope: boxScopeOf({ scope: CHIEF_OF_STAFF_GRANT }), limit: 5 })).toMatchObject([
      { subject: HIDDEN_OWNER_NAME, predicate: 'manages', object: 'Project' },
    ]);
    expect(await readModel.recentFacts({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), limit: 5 })).toMatchObject([
      { subject: 'Henrique Alves' },
    ]);
  });

  it('returns the newest accepted facts first and respects the limit', async () => {
    const { readModel, seed } = await createFixture();
    const { openBoxId } = await seedBrain({ seed });
    await seed.source({
      id: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    const entityId = await seed.entity({ name: 'Joana Pires', boxId: openBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const factSeeds = ['first', 'second', 'third'].map((objectText) => ({
      subjectEntityId: entityId,
      predicate: 'noted',
      objectText,
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      sourceId: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    }));
    await factSeeds.reduce(async (previous, factSeed) => {
      await previous;
      await seed.fact(factSeed);
    }, Promise.resolve());

    const facts = await readModel.recentFacts({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), limit: 2 });

    expect(facts.map((fact) => fact.object)).toEqual(['third', 'second']);
  });

  it('counts pending enrichment but skips injection-suspected and superseded sources', async () => {
    const { readModel, seed } = await createFixture();
    const { openBoxId } = await seedBrain({ seed });
    await seed.source({
      id: 'source-clean',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    await seed.source({
      id: 'source-injected',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: true,
      supersededBy: null,
    });
    await seed.source({
      id: 'source-successor',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    await seed.source({
      id: 'source-superseded',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: 'source-successor',
    });

    expect(
      await readModel.pendingEnrichmentCount({ boxScope: boxScopeOf({ scope: OWNER_GRANT }), eligibility: enrichmentEligibilityOf() }),
    ).toBe(2);
  });

  it('counts proposed facts and relationships only inside visible boxes', async () => {
    const { readModel, seed } = await createFixture();
    const { openBoxId, vaultBoxId } = await seedBrain({ seed });
    await seed.source({
      id: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    await seed.source({
      id: 'source-vault',
      boxId: vaultBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected: false,
      supersededBy: null,
    });
    const openEntityId = await seed.entity({
      name: 'Marina Dias',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    const otherOpenEntityId = await seed.entity({
      name: 'Paulo Reis',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    const vaultEntityId = await seed.entity({
      name: 'Ana Lopes',
      boxId: vaultBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    const proposedFact = {
      predicate: 'works_at',
      objectText: 'Acme',
      validFrom: VALID_FROM,
      status: FactStatus.Proposed,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    };
    await seed.fact({ ...proposedFact, subjectEntityId: openEntityId, sourceId: 'source-open', boxId: openBoxId });
    await seed.fact({ ...proposedFact, subjectEntityId: vaultEntityId, sourceId: 'source-vault', boxId: vaultBoxId });
    await seed.edge({
      fromEntityId: openEntityId,
      toEntityId: otherOpenEntityId,
      relation: RelationKind.Friend,
      status: FactStatus.Proposed,
      sourceId: 'source-open',
      boxId: openBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    expect(
      await readModel.proposedCounts({
        boxScope: boxScopeOf({ scope: CHIEF_OF_STAFF_GRANT }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      }),
    ).toEqual({
      facts: 1,
      relationships: 1,
      automaticRelationships: 0,
    });
    expect(
      await readModel.proposedCounts({
        boxScope: boxScopeOf({ scope: OWNER_GRANT }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      }),
    ).toEqual({
      facts: 2,
      relationships: 1,
      automaticRelationships: 0,
    });
  });
}
