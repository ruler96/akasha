import { expect, it } from 'vitest';
import { AgentRole, Domain, Sensitivity } from '../../src/contract';
import type { GrantScope } from '../../src/boxes';
import type { EntityRepository } from '../../src/entity-repository';
import { normalizeText } from '../../src/text';
import type { UnitOfWork, WriteOperation } from '../../src/unit-of-work';

export type EntityRepositoryFixture = {
  repository: EntityRepository;
  unitOfWork: UnitOfWork;
  failingOperation: () => WriteOperation;
  boxId: number;
};

const ORIGIN_SOURCE_ID = 'source-contract';
const OWNER_GRANT: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };

export function runEntityRepositoryContract({ createFixture }: { createFixture: () => Promise<EntityRepositoryFixture> }): void {
  it('finds an entity by one of its aliases and lists it among the visible entities', async () => {
    const { repository, unitOfWork, boxId } = await createFixture();
    await unitOfWork.commit({
      operations: [
        repository.createEntityOperation({
          request: { name: 'Rafael Lima', aliases: ['Rafa'] },
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          boxId,
          originSourceId: ORIGIN_SOURCE_ID,
        }),
      ],
    });

    const byAlias = await repository.aliasCandidates({ grant: OWNER_GRANT, normalizedAlias: normalizeText({ text: 'Rafa' }) });
    const visible = await repository.visibleEntities({ grant: OWNER_GRANT });

    expect(byAlias.map(({ name, boxId: candidateBoxId }) => ({ name, boxId: candidateBoxId }))).toEqual([{ name: 'Rafael Lima', boxId }]);
    expect(visible.map(({ name }) => name)).toEqual(['Rafael Lima']);
  });

  it('reads the canonical name, domain, sensitivity and box of an entity, and nothing for a missing one', async () => {
    const { repository, unitOfWork, boxId } = await createFixture();
    await unitOfWork.commit({
      operations: [
        repository.createEntityOperation({
          request: { name: 'Carla', aliases: [] },
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          boxId,
          originSourceId: ORIGIN_SOURCE_ID,
        }),
      ],
    });
    const [carla] = await repository.visibleEntities({ grant: OWNER_GRANT });
    if (carla === undefined) throw new Error('Entity not created');

    expect(await repository.entityScope({ entityId: carla.entityId })).toEqual({
      canonicalName: 'Carla',
      domain: Domain.Work,
      sensitivity: Sensitivity.Public,
      boxId,
    });
    expect(await repository.entityScope({ entityId: carla.entityId + 1000 })).toBeNull();
  });

  it('merges one entity into another: its aliases move and it is no longer visible', async () => {
    const { repository, unitOfWork, boxId } = await createFixture();
    await unitOfWork.commit({
      operations: [
        repository.createEntityOperation({
          request: { name: 'Paulo', aliases: ['Paulinho'] },
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          boxId,
          originSourceId: ORIGIN_SOURCE_ID,
        }),
        repository.createEntityOperation({
          request: { name: 'Paulo Souza', aliases: [] },
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          boxId,
          originSourceId: ORIGIN_SOURCE_ID,
        }),
      ],
    });
    const visibleBefore = await repository.visibleEntities({ grant: OWNER_GRANT });
    const fromEntityId = visibleBefore.find(({ name }) => name === 'Paulo')?.entityId;
    const intoEntityId = visibleBefore.find(({ name }) => name === 'Paulo Souza')?.entityId;
    if (fromEntityId === undefined || intoEntityId === undefined) throw new Error('Entities not created');

    await unitOfWork.commit({ operations: [repository.mergeEntitiesOperation({ fromEntityId, intoEntityId })] });

    const byAlias = await repository.aliasCandidates({ grant: OWNER_GRANT, normalizedAlias: normalizeText({ text: 'Paulinho' }) });
    expect(byAlias.map(({ entityId }) => entityId)).toEqual([intoEntityId]);
    expect((await repository.visibleEntities({ grant: OWNER_GRANT })).map(({ name }) => name)).toEqual(['Paulo Souza']);
  });

  it('creates nothing when the batch it belongs to fails', async () => {
    const { repository, unitOfWork, failingOperation, boxId } = await createFixture();
    await expect(
      unitOfWork.commit({
        operations: [
          repository.createEntityOperation({
            request: { name: 'Marta', aliases: [] },
            domain: Domain.Work,
            sensitivity: Sensitivity.Public,
            boxId,
            originSourceId: ORIGIN_SOURCE_ID,
          }),
          failingOperation(),
        ],
      }),
    ).rejects.toThrow();
    expect(await repository.visibleEntities({ grant: OWNER_GRANT })).toEqual([]);
  });
}
