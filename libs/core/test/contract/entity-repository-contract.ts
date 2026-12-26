import { expect, it } from 'vitest';
import { AgentRole, Domain, Sensitivity } from '../../src/contract';
import { EntityKind, EntityRole } from '../../src/graph-enums';
import type { GrantScope } from '../../src/types/boxes.types';
import type { EntityRepository } from '../../src/entity-repository-port';
import { normalizeText } from '../../src/text';
import type { WriteOperation } from '../../src/types/unit-of-work.types';
import type { UnitOfWork } from '../../src/unit-of-work-port';
import { boxScopeOf } from '../../src/boxes';

const NOW = '2026-12-01T00:00:00.000Z';

export type ContractBox = { id: number; slug: string };

export type EntityRepositoryFixture = {
  repository: EntityRepository;
  unitOfWork: UnitOfWork;
  failingOperation: () => WriteOperation;
  openBox: ContractBox;
  restrictedBox: ContractBox;
  archivedBox: ContractBox;
};

const ORIGIN_SOURCE_ID = 'source-contract';
const OWNER_GRANT: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const MENTOR_GRANT: GrantScope = { role: AgentRole.Mentor, allowedBoxes: null };

function createOperation({
  repository,
  name,
  aliases = [],
  boxId,
}: {
  repository: EntityRepository;
  name: string;
  aliases?: string[];
  boxId: number;
}): WriteOperation {
  return repository.createEntityOperation({
    request: { name, aliases, kind: EntityKind.Person },
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId,
    originSourceId: ORIGIN_SOURCE_ID,
    at: NOW,
    mergeCandidates: [],
    role: EntityRole.None,
  });
}

export function runEntityRepositoryContract({ createFixture }: { createFixture: () => Promise<EntityRepositoryFixture> }): void {
  it('finds an entity by one of its aliases and lists it among the visible entities', async () => {
    const { repository, unitOfWork, openBox } = await createFixture();
    await unitOfWork.commit({
      operations: [createOperation({ repository, name: 'Rafael Lima', aliases: ['Rafa'], boxId: openBox.id })],
    });

    const byAlias = await repository.aliasCandidates({
      boxScope: boxScopeOf({ scope: OWNER_GRANT }),
      normalizedAlias: normalizeText({ text: 'Rafa' }),
    });
    const visible = await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });

    expect(byAlias.map(({ name, boxId }) => ({ name, boxId }))).toEqual([{ name: 'Rafael Lima', boxId: openBox.id }]);
    expect(visible.map(({ name }) => name)).toEqual(['Rafael Lima']);
  });

  it('reads the canonical name, domain, sensitivity and box of an entity, and nothing for a missing one', async () => {
    const { repository, unitOfWork, openBox } = await createFixture();
    await unitOfWork.commit({ operations: [createOperation({ repository, name: 'Carla', boxId: openBox.id })] });
    const [carla] = await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });
    if (carla === undefined) throw new Error('Entity not created');

    expect(await repository.entityScope({ entityId: carla.entityId })).toEqual({
      canonicalName: 'Carla',
      domain: Domain.Work,
      sensitivity: Sensitivity.Public,
      boxId: openBox.id,
    });
    expect(await repository.entityScope({ entityId: carla.entityId + 1000 })).toBeNull();
  });

  it('hides the entities of a restricted box from a grant without a box list, and shows them to the owner', async () => {
    const { repository, unitOfWork, restrictedBox } = await createFixture();
    await unitOfWork.commit({ operations: [createOperation({ repository, name: 'Helena', aliases: ['Hel'], boxId: restrictedBox.id })] });

    expect((await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) })).map(({ name }) => name)).toEqual([
      'Helena',
    ]);
    expect(await repository.visibleEntities({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }) })).toEqual([]);
    expect(
      await repository.aliasCandidates({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }), normalizedAlias: normalizeText({ text: 'Hel' }) }),
    ).toEqual([]);
  });

  it('hides the entities of an archived box from a mentor, and shows them to the owner', async () => {
    const { repository, unitOfWork, archivedBox } = await createFixture();
    await unitOfWork.commit({ operations: [createOperation({ repository, name: 'Irene', boxId: archivedBox.id })] });

    expect((await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) })).map(({ name }) => name)).toEqual(['Irene']);
    expect(await repository.visibleEntities({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }) })).toEqual([]);
  });

  it('shows a restricted box only to a grant that names it', async () => {
    const { repository, unitOfWork, restrictedBox } = await createFixture();
    await unitOfWork.commit({ operations: [createOperation({ repository, name: 'Helena', boxId: restrictedBox.id })] });
    const unlockedGrant: GrantScope = { role: AgentRole.Mentor, allowedBoxes: [restrictedBox.slug] };

    expect(await repository.visibleEntities({ boxScope: boxScopeOf({ scope: MENTOR_GRANT }) })).toEqual([]);
    expect((await repository.visibleEntities({ boxScope: boxScopeOf({ scope: unlockedGrant }) })).map(({ name }) => name)).toEqual([
      'Helena',
    ]);
  });

  it('shows only the boxes a grant names', async () => {
    const { repository, unitOfWork, openBox, restrictedBox } = await createFixture();
    await unitOfWork.commit({
      operations: [
        createOperation({ repository, name: 'Ana', boxId: openBox.id }),
        createOperation({ repository, name: 'Bia', boxId: restrictedBox.id }),
      ],
    });

    const openOnly = await repository.visibleEntities({
      boxScope: boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: [openBox.slug] } }),
    });

    expect(openOnly.map(({ name }) => name)).toEqual(['Ana']);
  });

  it('merges one entity into another: its aliases move and it is no longer visible', async () => {
    const { repository, unitOfWork, openBox } = await createFixture();
    await unitOfWork.commit({
      operations: [
        createOperation({ repository, name: 'Paulo', aliases: ['Paulinho'], boxId: openBox.id }),
        createOperation({ repository, name: 'Paulo Souza', boxId: openBox.id }),
      ],
    });
    const visibleBefore = await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) });
    const fromEntityId = visibleBefore.find(({ name }) => name === 'Paulo')?.entityId;
    const intoEntityId = visibleBefore.find(({ name }) => name === 'Paulo Souza')?.entityId;
    if (fromEntityId === undefined || intoEntityId === undefined) throw new Error('Entities not created');

    await unitOfWork.commit({ operations: [repository.mergeEntitiesOperation({ fromEntityId, intoEntityId, at: NOW })] });

    const byAlias = await repository.aliasCandidates({
      boxScope: boxScopeOf({ scope: OWNER_GRANT }),
      normalizedAlias: normalizeText({ text: 'Paulinho' }),
    });
    expect(byAlias.map(({ entityId }) => entityId)).toEqual([intoEntityId]);
    const byLoserName = await repository.aliasCandidates({
      boxScope: boxScopeOf({ scope: OWNER_GRANT }),
      normalizedAlias: normalizeText({ text: 'Paulo' }),
    });
    expect(byLoserName.map(({ entityId }) => entityId)).toEqual([intoEntityId]);
    expect((await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) })).map(({ name }) => name)).toEqual([
      'Paulo Souza',
    ]);
  });

  it('creates nothing when the batch it belongs to fails', async () => {
    const { repository, unitOfWork, failingOperation, openBox } = await createFixture();
    await expect(
      unitOfWork.commit({
        operations: [createOperation({ repository, name: 'Marta', boxId: openBox.id }), failingOperation()],
      }),
    ).rejects.toThrow();
    expect(await repository.visibleEntities({ boxScope: boxScopeOf({ scope: OWNER_GRANT }) })).toEqual([]);
  });
}
