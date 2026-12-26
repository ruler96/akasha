import { expect, it } from 'vitest';
import { activeEdgeStatusesOf, visibleOriginPolicyOf } from '../../src/graph-state-rules';
import {
  AgentRole,
  boxScopeOf,
  Domain,
  FactStatus,
  HIDDEN_OWNER_NAME,
  RelationKind,
  Sensitivity,
  type BoxScope,
  type GraphReadModel,
} from '../../src';

export type GraphSeedBox = {
  slug: string;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: boolean;
  archived: boolean;
};

type GraphSeedEdge = {
  fromEntityId: number;
  toEntityId: number;
  relation: RelationKind;
  validFrom: string;
  validTo: string | null;
  status: FactStatus;
  boxId: number;
};

export type GraphStore = {
  seedBox: (box: GraphSeedBox) => Promise<number>;
  seedEntity: ({ name, boxId }: { name: string; boxId: number }) => Promise<number>;
  seedEdge: (edge: GraphSeedEdge) => Promise<number>;
  seedNameInBox: ({ entityId, name, boxId }: { entityId: number; name: string; boxId: number }) => Promise<void>;
  graphReadModel: GraphReadModel;
};

const AS_OF = '2026-01-01';
const LIMIT = 50;
const DEPTH = 3;

function visibleTo({ role, allowedBoxes = null }: { role: AgentRole; allowedBoxes?: string[] | null }): BoxScope {
  return boxScopeOf({ scope: { role, allowedBoxes } });
}

const OWNER = visibleTo({ role: AgentRole.Owner });

export function runGraphReadModelContract({ createStore }: { createStore: () => Promise<GraphStore> }): void {
  async function seedBoxes(store: GraphStore) {
    return {
      career: await store.seedBox({
        slug: 'career',
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        archived: false,
      }),
      client: await store.seedBox({
        slug: 'client',
        domain: Domain.Work,
        sensitivity: Sensitivity.Secret,
        restricted: true,
        archived: false,
      }),
      archive: await store.seedBox({
        slug: 'archive',
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        archived: true,
      }),
      other: await store.seedBox({
        slug: 'other',
        domain: Domain.Home,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        archived: false,
      }),
    };
  }

  it('lists the edges of an entity active on the date, in order of their start', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.career });
    const carla = await store.seedEntity({ name: 'Carla', boxId: boxes.career });
    const late = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.WorksWith,
      validFrom: '2025-03-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    const early = await store.seedEdge({
      fromEntityId: carla,
      toEntityId: ana,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    await store.seedEdge({
      fromEntityId: ana,
      toEntityId: carla,
      relation: RelationKind.WorksWith,
      validFrom: '2025-02-01',
      validTo: '2025-06-01',
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    const edges = await store.graphReadModel.neighborEdges({
      entityId: ana,
      boxId: boxes.career,
      asOf: AS_OF,
      limit: LIMIT,
      boxScope: OWNER,
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    });
    expect(edges.map((edge) => edge.id)).toEqual([early, late]);
  });

  it('filters the edges of an entity by relation and leaves out other boxes', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.career });
    const carla = await store.seedEntity({ name: 'Carla', boxId: boxes.career });
    const clientPerson = await store.seedEntity({ name: 'Duda', boxId: boxes.client });
    const spouse = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.Spouse,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    await store.seedEdge({
      fromEntityId: ana,
      toEntityId: carla,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    await store.seedEdge({
      fromEntityId: ana,
      toEntityId: clientPerson,
      relation: RelationKind.Spouse,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.client,
    });
    const onlySpouse = await store.graphReadModel.neighborEdges({
      entityId: ana,
      boxId: boxes.career,
      asOf: AS_OF,
      relation: RelationKind.Spouse,
      limit: LIMIT,
      boxScope: OWNER,
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    });
    expect(onlySpouse.map((edge) => edge.id)).toEqual([spouse]);
  });

  it('returns both directions between two entities and leaves out rejected edges', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.career });
    const forward = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Proposed,
      boxId: boxes.career,
    });
    const backward = await store.seedEdge({
      fromEntityId: bruno,
      toEntityId: ana,
      relation: RelationKind.Friend,
      validFrom: '2025-02-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.Family,
      validFrom: '2025-03-01',
      validTo: null,
      status: FactStatus.Rejected,
      boxId: boxes.career,
    });
    const between = await store.graphReadModel.edgesBetween({
      entityId: ana,
      otherEntityId: bruno,
      boxId: boxes.career,
      limit: LIMIT,
      boxScope: OWNER,
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
    });
    expect(between.map((edge) => edge.id)).toEqual([forward, backward]);
  });

  it('applies the box scope to edges read by id, and hides a restricted box from a role that does not name it', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.career });
    const duda = await store.seedEntity({ name: 'Duda', boxId: boxes.client });
    const careerEdge = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    const clientEdge = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: duda,
      relation: RelationKind.ClientOf,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.client,
    });
    const mentor = visibleTo({ role: AgentRole.Mentor });
    const legal = visibleTo({ role: AgentRole.Legal });
    expect(
      (
        await store.graphReadModel.edgesByIds({
          edgeIds: [careerEdge, clientEdge],
          boxScope: mentor,
          visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        })
      ).map((edge) => edge.id),
    ).toEqual([careerEdge]);
    expect(
      (
        await store.graphReadModel.edgesByIds({
          edgeIds: [careerEdge, clientEdge],
          boxScope: OWNER,
          visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        })
      )
        .map((edge) => edge.id)
        .sort(),
    ).toEqual([careerEdge, clientEdge].sort());
    expect(await store.graphReadModel.edgeAccess({ edgeId: clientEdge, boxScope: legal })).toBeNull();
    expect(await store.graphReadModel.edgeAccess({ edgeId: careerEdge, boxScope: legal })).toMatchObject({
      id: careerEdge,
      status: FactStatus.Accepted,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId: boxes.career,
    });
    expect(await store.graphReadModel.edgeAccess({ edgeId: careerEdge + clientEdge + 1000, boxScope: OWNER })).toBeNull();
  });

  it('shows an endpoint name only when the box of that endpoint is visible to the scope', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const duda = await store.seedEntity({ name: 'Duda', boxId: boxes.client });
    const careerEdge = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: duda,
      relation: RelationKind.ClientOf,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    const [mentorRow] = await store.graphReadModel.edgesByIds({
      edgeIds: [careerEdge],
      boxScope: visibleTo({ role: AgentRole.Mentor }),
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
    });
    const [ownerRow] = await store.graphReadModel.edgesByIds({
      edgeIds: [careerEdge],
      boxScope: OWNER,
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
    });
    expect(mentorRow).toMatchObject({ fromName: 'Ana', toName: HIDDEN_OWNER_NAME });
    expect(ownerRow).toMatchObject({ fromName: 'Ana', toName: 'Duda' });
  });

  it('hides archived boxes from every role but the owner', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.archive });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.archive });
    const archived = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.archive,
    });
    const legal = visibleTo({ role: AgentRole.Legal, allowedBoxes: ['archive'] });
    expect(
      await store.graphReadModel.neighborEdges({
        entityId: ana,
        boxId: boxes.archive,
        asOf: AS_OF,
        limit: LIMIT,
        boxScope: legal,
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      }),
    ).toEqual([]);
    const owner = await store.graphReadModel.neighborEdges({
      entityId: ana,
      boxId: boxes.archive,
      asOf: AS_OF,
      limit: LIMIT,
      boxScope: OWNER,
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    });
    expect(owner.map((edge) => edge.id)).toEqual([archived]);
  });

  it('shows the names of an entity in the other boxes only to a scope that sees those boxes', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    await store.seedNameInBox({ entityId: ana, name: 'Ana Lima', boxId: boxes.other });
    await store.seedNameInBox({ entityId: ana, name: 'Ana Client', boxId: boxes.client });
    const mentor = visibleTo({ role: AgentRole.Mentor });
    expect(await store.graphReadModel.identityLinksOf({ entityId: ana, boxScope: OWNER })).toEqual([
      { entityId: ana, name: 'Ana', box: 'career' },
      { entityId: ana, name: 'Ana Client', box: 'client' },
      { entityId: ana, name: 'Ana Lima', box: 'other' },
    ]);
    expect(await store.graphReadModel.identityLinksOf({ entityId: ana, boxScope: mentor })).toEqual([
      { entityId: ana, name: 'Ana', box: 'career' },
      { entityId: ana, name: 'Ana Lima', box: 'other' },
    ]);
  });

  it('walks to the reachable entity with its edge trail inside the box and never reaches the origin again', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.career });
    const carla = await store.seedEntity({ name: 'Carla', boxId: boxes.career });
    const first = await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    const second = await store.seedEdge({
      fromEntityId: bruno,
      toEntityId: carla,
      relation: RelationKind.WorksWith,
      validFrom: '2025-02-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    const reached = await store.graphReadModel.reachedPath({
      entityId: ana,
      depth: DEPTH,
      limit: LIMIT,
      boxId: boxes.career,
      asOf: AS_OF,
      targetEntityId: carla,
      boxScope: OWNER,
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    });
    expect(reached).toEqual({ entityId: carla, depth: 2, edgeTrail: `,${first},${second},` });
    expect(
      await store.graphReadModel.reachedPath({
        entityId: ana,
        depth: 1,
        limit: LIMIT,
        boxId: boxes.career,
        asOf: AS_OF,
        targetEntityId: carla,
        boxScope: OWNER,
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      }),
    ).toBeNull();
    expect(
      await store.graphReadModel.reachedPath({
        entityId: ana,
        depth: DEPTH,
        limit: LIMIT,
        boxId: boxes.career,
        asOf: AS_OF,
        targetEntityId: ana,
        boxScope: OWNER,
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      }),
    ).toBeNull();
  });

  it('does not walk through edges of another box', async () => {
    const store = await createStore();
    const boxes = await seedBoxes(store);
    const ana = await store.seedEntity({ name: 'Ana', boxId: boxes.career });
    const bruno = await store.seedEntity({ name: 'Bruno', boxId: boxes.career });
    const homeContact = await store.seedEntity({ name: 'Helena', boxId: boxes.other });
    await store.seedEdge({
      fromEntityId: ana,
      toEntityId: bruno,
      relation: RelationKind.WorksWith,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.career,
    });
    await store.seedEdge({
      fromEntityId: bruno,
      toEntityId: homeContact,
      relation: RelationKind.Friend,
      validFrom: '2025-01-01',
      validTo: null,
      status: FactStatus.Accepted,
      boxId: boxes.other,
    });
    expect(
      await store.graphReadModel.reachedPath({
        entityId: ana,
        depth: DEPTH,
        limit: LIMIT,
        boxId: boxes.career,
        asOf: AS_OF,
        targetEntityId: homeContact,
        boxScope: OWNER,
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      }),
    ).toBeNull();
  });
}
