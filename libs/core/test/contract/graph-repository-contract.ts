import { expect, it } from 'vitest';
import { Domain, RelationKind, Sensitivity } from '../../src/contract';
import { EnrichmentStatus, FactStatus } from '../../src/graph-enums';
import type { GraphRepository } from '../../src/graph-repository';
import type { UnitOfWork } from '../../src/unit-of-work';

export type GraphSeed = {
  source(request: { id: string; boxId: number; domain: Domain; sensitivity: Sensitivity }): Promise<void>;
  entity(request: { name: string; boxId: number; domain: Domain; sensitivity: Sensitivity; originSourceId: string }): Promise<number>;
  alias(request: { entityId: number; alias: string; originSourceId: string }): Promise<void>;
  fact(request: {
    subjectEntityId: number;
    predicate: string;
    objectText: string;
    validFrom: string;
    status: FactStatus;
    sourceId: string;
    boxId: number;
    domain: Domain;
    sensitivity: Sensitivity;
  }): Promise<number>;
  edge(request: {
    fromEntityId: number;
    toEntityId: number;
    relation: RelationKind;
    status: FactStatus;
    sourceId: string;
    boxId: number;
    domain: Domain;
    sensitivity: Sensitivity;
  }): Promise<number>;
};

export type GraphInspector = {
  sources(): Promise<{ id: string }[]>;
  queue(): Promise<{ sourceId: string; status: EnrichmentStatus }[]>;
  entities(): Promise<{ id: number; canonicalName: string; originSourceId: string }[]>;
  aliases(): Promise<{ entityId: number; alias: string; originSourceId: string }[]>;
  facts(): Promise<
    {
      id: number;
      subjectEntityId: number;
      predicate: string;
      objectText: string;
      validTo: string | null;
      supersededBy: number | null;
      status: FactStatus;
      sourceId: string;
      boxId: number;
    }[]
  >;
  edges(): Promise<
    { id: number; fromEntityId: number; toEntityId: number; relation: RelationKind; status: FactStatus; sourceId: string }[]
  >;
  identityLinks(): Promise<{ entityAId: number; entityBId: number }[]>;
};

type GraphRepositoryFixture = {
  repository: GraphRepository;
  unitOfWork: UnitOfWork;
  seed: GraphSeed;
  inspect: GraphInspector;
  boxId: number;
  restrictedBoxId: number;
};

const AT = '2026-12-20T09:00:00.000Z';
const VALID_FROM = '2026-01-01T00:00:00.000Z';
const CORRECTED_FROM = '2026-06-01T00:00:00.000Z';

export function runGraphRepositoryContract({ createFixture }: { createFixture: () => Promise<GraphRepositoryFixture> }): void {
  it('closes the old fact and inserts the corrected one as accepted', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-old', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const entityId = await seed.entity({
      name: 'Rafael Lima',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-old',
    });
    const oldFactId = await seed.fact({
      subjectEntityId: entityId,
      predicate: 'works_at',
      objectText: 'Acme',
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      sourceId: 'source-old',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({
      operations: [
        repository.correctFactOperation({
          oldFactId,
          entityId,
          predicate: 'works_at',
          newObject: 'Globex',
          validFrom: CORRECTED_FROM,
          sourceId: 'source-old',
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
          indexText: 'Rafael Lima works_at Globex',
          originModel: 'test',
          status: FactStatus.Accepted,
        }),
      ],
    });

    expect(await inspect.facts()).toMatchObject([
      { id: oldFactId, objectText: 'Acme', validTo: CORRECTED_FROM, supersededBy: 2 },
      { id: 2, objectText: 'Globex', validTo: null, supersededBy: null, status: FactStatus.Accepted },
    ]);
  });

  it('sets the status of a fact on review', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-review', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const entityId = await seed.entity({
      name: 'Joana Pires',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-review',
    });
    const factId = await seed.fact({
      subjectEntityId: entityId,
      predicate: 'lives_in',
      objectText: 'Recife',
      validFrom: VALID_FROM,
      status: FactStatus.Proposed,
      sourceId: 'source-review',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.reviewFactOperation({ factId, status: FactStatus.Rejected })] });

    expect(await inspect.facts()).toMatchObject([{ id: factId, status: FactStatus.Rejected }]);
  });

  it('sets the status of a relationship on review', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-edge', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const fromEntityId = await seed.entity({
      name: 'Marina Dias',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-edge',
    });
    const toEntityId = await seed.entity({
      name: 'Paulo Reis',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-edge',
    });
    const edgeId = await seed.edge({
      fromEntityId,
      toEntityId,
      relation: RelationKind.Friend,
      status: FactStatus.Proposed,
      sourceId: 'source-edge',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.reviewEdgeOperation({ edgeId, status: FactStatus.Accepted })] });

    expect(await inspect.edges()).toMatchObject([{ id: edgeId, status: FactStatus.Accepted }]);
  });

  it('links two entities once, storing the lower id first', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-link', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const firstEntityId = await seed.entity({
      name: 'Ana Lopes',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-link',
    });
    const secondEntityId = await seed.entity({
      name: 'Ana L.',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-link',
    });
    const linkOperation = () => repository.linkIdentityOperation({ entityAId: secondEntityId, entityBId: firstEntityId, at: AT });

    await unitOfWork.commit({ operations: [linkOperation(), linkOperation()] });

    expect(await inspect.identityLinks()).toEqual([{ entityAId: firstEntityId, entityBId: secondEntityId }]);
  });

  it('stores proposed facts and relationships for resolved entities and completes the queue', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-chat', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const subjectEntityId = await seed.entity({
      name: 'Rafael Lima',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-chat',
    });
    const objectEntityId = await seed.entity({
      name: 'Carla Souza',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-chat',
    });

    await unitOfWork.commit({
      operations: [
        repository.submitClassificationOperation({
          sourceId: 'source-chat',
          facts: [{ predicate: 'owns', object: 'Acme', validFrom: VALID_FROM, confidence: 0.9 }],
          entities: [{ name: 'Rafael Lima', reference: { entityId: subjectEntityId } }],
          model: 'test',
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
          edges: [
            {
              from: { entityId: subjectEntityId },
              to: { entityId: objectEntityId },
              relationship: {
                relation: RelationKind.Friend,
                label: null,
                validFrom: VALID_FROM,
                validTo: null,
                confidence: 0.8,
                evidence: 'chat',
              },
              originModel: 'test',
              sourceId: 'source-chat',
              domain: Domain.Work,
              sensitivity: Sensitivity.Personal,
              boxId,
            },
          ],
        }),
      ],
    });

    expect(await inspect.facts()).toMatchObject([
      { subjectEntityId, predicate: 'owns', objectText: 'Acme', status: FactStatus.Proposed, sourceId: 'source-chat' },
    ]);
    expect(await inspect.edges()).toMatchObject([
      { fromEntityId: subjectEntityId, relation: RelationKind.Friend, status: FactStatus.Proposed },
    ]);
    expect(await inspect.queue()).toEqual([{ sourceId: 'source-chat', status: EnrichmentStatus.Done }]);
  });

  it('keeps the restricted box of a classification and resolves its entity by name inside that box', async () => {
    const { repository, unitOfWork, seed, inspect, restrictedBoxId } = await createFixture();
    await seed.source({ id: 'source-vault', boxId: restrictedBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const entityId = await seed.entity({
      name: 'Henrique Alves',
      boxId: restrictedBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-vault',
    });

    await unitOfWork.commit({
      operations: [
        repository.submitClassificationOperation({
          sourceId: 'source-vault',
          facts: [{ predicate: 'manages', object: 'Project', validFrom: VALID_FROM, confidence: 0.7 }],
          entities: [{ name: 'Henrique Alves', reference: { name: 'Henrique Alves', boxId: restrictedBoxId } }],
          model: 'test',
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId: restrictedBoxId,
          edges: [],
        }),
      ],
    });

    expect(await inspect.facts()).toMatchObject([{ subjectEntityId: entityId, objectText: 'Project', boxId: restrictedBoxId }]);
  });

  it('removes the forgotten source facts, relationships, queue item and row and keeps the other sources', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-one', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.source({ id: 'source-two', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const sharedEntityId = await seed.entity({
      name: 'Joana Pires',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-two',
    });
    const otherEntityId = await seed.entity({
      name: 'Paulo Reis',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-one',
    });
    const factSeed = {
      predicate: 'lives_in',
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    };
    await seed.fact({ ...factSeed, subjectEntityId: sharedEntityId, objectText: 'Recife', sourceId: 'source-one' });
    await seed.fact({ ...factSeed, subjectEntityId: sharedEntityId, objectText: 'Natal', sourceId: 'source-two' });
    await seed.edge({
      fromEntityId: sharedEntityId,
      toEntityId: otherEntityId,
      relation: RelationKind.Friend,
      status: FactStatus.Proposed,
      sourceId: 'source-one',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.forgetSourceOperation({ sourceId: 'source-one' })] });

    expect(await inspect.facts()).toMatchObject([{ objectText: 'Natal', sourceId: 'source-two' }]);
    expect(await inspect.edges()).toEqual([]);
    expect(await inspect.queue()).toEqual([{ sourceId: 'source-two', status: EnrichmentStatus.Pending }]);
    expect(await inspect.sources()).toEqual([{ id: 'source-two' }]);
  });

  it('removes an entity only the forgotten source introduced and nothing references', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-gone', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.source({ id: 'source-kept', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.entity({
      name: 'Ghost Entity',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-gone',
    });
    const keptEntityId = await seed.entity({
      name: 'Carla Souza',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-kept',
    });

    await unitOfWork.commit({ operations: [repository.forgetSourceOperation({ sourceId: 'source-gone' })] });

    expect(await inspect.entities()).toMatchObject([{ id: keptEntityId, canonicalName: 'Carla Souza' }]);
  });

  it('keeps an entity another source still references and takes its surviving alias as the name', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-origin', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.source({ id: 'source-later', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const entityId = await seed.entity({
      name: 'Rafael Lima',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-origin',
    });
    await seed.alias({ entityId, alias: 'Rafa', originSourceId: 'source-later' });
    await seed.fact({
      subjectEntityId: entityId,
      predicate: 'works_at',
      objectText: 'Acme',
      validFrom: VALID_FROM,
      status: FactStatus.Accepted,
      sourceId: 'source-later',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.forgetSourceOperation({ sourceId: 'source-origin' })] });

    expect(await inspect.entities()).toMatchObject([{ id: entityId, canonicalName: 'Rafa', originSourceId: 'source-origin' }]);
    expect(await inspect.aliases()).toMatchObject([{ alias: 'Rafa', originSourceId: 'source-later' }]);
  });
}
