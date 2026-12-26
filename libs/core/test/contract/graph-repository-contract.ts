import { expect, it } from 'vitest';
import { Domain, RelationKind, Sensitivity } from '../../src/contract';
import { EDGE_MERGE_CANDIDATE_LABEL } from '../../src/constants';
import { edgeAutoAcceptRuleOf } from '../../src/graph-state-rules';
import { CommitmentStatus, EnrichmentStatus, EvidenceKind, FactStatus, MergeOrigin, ReviewOrigin } from '../../src/graph-enums';
import type { GraphRepository } from '../../src/graph-repository-port';
import type { UnitOfWork } from '../../src/types/unit-of-work.types';

const CONTRACT_VALID_FROM = '2026-12-20';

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
    label: string | null;
    validFrom: string;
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
  entityRedirects(): Promise<{ fromEntityId: number; toEntityId: number; mergeOrigin: MergeOrigin }[]>;
  entityNames(): Promise<{ entityId: number; name: string; boxId: number }[]>;
  evidence(): Promise<{ id: number; sourceId: string; kind: EvidenceKind; quote: string; isoDate: string | null; boxId: number }[]>;
  commitments(): Promise<
    { id: number; ownerEntityId: number; description: string; dueDate: string; status: CommitmentStatus; sourceId: string; boxId: number }[]
  >;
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
      label: null,
      fromEntityId,
      toEntityId,
      relation: RelationKind.Friend,
      validFrom: CONTRACT_VALID_FROM,
      status: FactStatus.Proposed,
      sourceId: 'source-edge',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.reviewEdgeOperation({ edgeId, status: FactStatus.Accepted })] });

    expect(await inspect.edges()).toMatchObject([{ id: edgeId, status: FactStatus.Accepted }]);
  });

  it('accepts proposed relationships automatically, and a second run changes nothing', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-auto', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const marinaId = await seed.entity({
      name: 'Marina Dias',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-auto',
    });
    const pauloId = await seed.entity({
      name: 'Paulo Reis',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-auto',
    });
    const liaId = await seed.entity({
      name: 'Lia Prado',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-auto',
    });
    const firstEdgeId = await seed.edge({
      label: null,
      fromEntityId: marinaId,
      toEntityId: pauloId,
      relation: RelationKind.Friend,
      validFrom: CONTRACT_VALID_FROM,
      status: FactStatus.Proposed,
      sourceId: 'source-auto',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    const secondEdgeId = await seed.edge({
      label: null,
      fromEntityId: marinaId,
      toEntityId: liaId,
      relation: RelationKind.Friend,
      validFrom: CONTRACT_VALID_FROM,
      status: FactStatus.Proposed,
      sourceId: 'source-auto',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.acceptAutomaticallyOperation({ limit: 2, rule: edgeAutoAcceptRuleOf() })] });
    await unitOfWork.commit({ operations: [repository.acceptAutomaticallyOperation({ limit: 2, rule: edgeAutoAcceptRuleOf() })] });

    expect(await inspect.edges()).toMatchObject([
      { id: firstEdgeId, status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic },
      { id: secondEdgeId, status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Automatic },
    ]);
  });

  it('automatic acceptance leaves a merge candidate proposed for the owner', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-auto', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const fromEntityId = await seed.entity({
      name: 'Marina Lopes',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-auto',
    });
    const toEntityId = await seed.entity({
      name: 'Lia Costa',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-auto',
    });
    const candidateEdgeId = await seed.edge({
      fromEntityId,
      toEntityId,
      relation: RelationKind.Friend,
      label: EDGE_MERGE_CANDIDATE_LABEL,
      validFrom: CONTRACT_VALID_FROM,
      status: FactStatus.Proposed,
      sourceId: 'source-auto',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });

    await unitOfWork.commit({ operations: [repository.acceptAutomaticallyOperation({ limit: 2, rule: edgeAutoAcceptRuleOf() })] });

    expect(await inspect.edges()).toMatchObject([{ id: candidateEdgeId, status: FactStatus.Proposed }]);
  });

  it('marks an automatic relationship as reviewed by the owner when the owner accepts it', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-owner-review', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const fromEntityId = await seed.entity({
      name: 'Marina Dias',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-owner-review',
    });
    const toEntityId = await seed.entity({
      name: 'Paulo Reis',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-owner-review',
    });
    const edgeId = await seed.edge({
      label: null,
      fromEntityId,
      toEntityId,
      relation: RelationKind.Friend,
      validFrom: CONTRACT_VALID_FROM,
      status: FactStatus.Proposed,
      sourceId: 'source-owner-review',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    await unitOfWork.commit({ operations: [repository.acceptAutomaticallyOperation({ limit: 1, rule: edgeAutoAcceptRuleOf() })] });

    await unitOfWork.commit({ operations: [repository.reviewEdgeOperation({ edgeId, status: FactStatus.Accepted })] });

    expect(await inspect.edges()).toMatchObject([{ id: edgeId, status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Owner }]);
  });

  it('an owner-approved identity link merges the two entities into one, once, with a name in each box', async () => {
    const { repository, unitOfWork, seed, inspect, boxId, restrictedBoxId } = await createFixture();
    await seed.source({ id: 'source-link', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.source({ id: 'source-link-vault', boxId: restrictedBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const firstEntityId = await seed.entity({
      name: 'Ana Lopes',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-link',
    });
    const secondEntityId = await seed.entity({
      name: 'Ana Lima',
      boxId: restrictedBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-link-vault',
    });
    const linkOperation = () => repository.linkIdentityOperation({ entityAId: secondEntityId, entityBId: firstEntityId, at: AT });

    await unitOfWork.commit({ operations: [linkOperation(), linkOperation()] });

    expect(await inspect.entityRedirects()).toEqual([
      { fromEntityId: secondEntityId, toEntityId: firstEntityId, mergeOrigin: MergeOrigin.OwnerApproved },
    ]);
    expect(await inspect.entityNames()).toEqual([
      { entityId: firstEntityId, name: 'Ana Lopes', boxId },
      { entityId: firstEntityId, name: 'Ana Lima', boxId: restrictedBoxId },
    ]);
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
      label: null,
      fromEntityId: sharedEntityId,
      toEntityId: otherEntityId,
      relation: RelationKind.Friend,
      validFrom: CONTRACT_VALID_FROM,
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

    expect(await inspect.entities()).toMatchObject([{ id: entityId, canonicalName: 'Rafa', originSourceId: 'source-later' }]);
    expect(await inspect.aliases()).toMatchObject([{ alias: 'Rafa', originSourceId: 'source-later' }]);
  });

  it('stores proposed facts inside the restricted box the request names, resolving the entity there', async () => {
    const { repository, unitOfWork, seed, inspect, restrictedBoxId } = await createFixture();
    await seed.source({ id: 'source-proposed', boxId: restrictedBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const entityId = await seed.entity({
      name: 'Ana Lopes',
      boxId: restrictedBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-proposed',
    });

    await unitOfWork.commit({
      operations: [
        repository.proposedFactsOperation({
          facts: [{ predicate: 'mentors', object: 'Carla', validFrom: VALID_FROM, confidence: 0.6 }],
          entities: [{ name: 'Ana Lopes', reference: { name: 'Ana Lopes', boxId: restrictedBoxId } }],
          model: 'test',
          sourceId: 'source-proposed',
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId: restrictedBoxId,
        }),
      ],
    });

    expect(await inspect.facts()).toMatchObject([
      { subjectEntityId: entityId, objectText: 'Carla', status: FactStatus.Proposed, boxId: restrictedBoxId, sourceId: 'source-proposed' },
    ]);
  });

  it('stores a proposed relationship once when the same request is repeated', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-relation', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const fromEntityId = await seed.entity({
      name: 'Bruno Melo',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-relation',
    });
    const toEntityId = await seed.entity({
      name: 'Lia Costa',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-relation',
    });
    const edgeRequest = {
      from: { entityId: fromEntityId },
      to: { entityId: toEntityId },
      relationship: {
        relation: RelationKind.Friend,
        label: null,
        validFrom: VALID_FROM,
        validTo: null,
        confidence: 0.8,
        evidence: 'contract',
      },
      originModel: 'test',
      sourceId: 'source-relation',
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
    };

    await unitOfWork.commit({ operations: [repository.insertEdgeOperation(edgeRequest), repository.insertEdgeOperation(edgeRequest)] });

    expect(await inspect.edges()).toMatchObject([{ fromEntityId, toEntityId, relation: RelationKind.Friend, status: FactStatus.Proposed }]);
  });

  it('records an informed date as date evidence for its source', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-date', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });

    await unitOfWork.commit({
      operations: [
        repository.informedDateOperation({
          sourceId: 'source-date',
          date: { iso: '2026-03-01', what: 'Kick-off meeting' },
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
        }),
      ],
    });

    expect((await inspect.evidence()).filter((evidence) => evidence.kind === EvidenceKind.Date)).toMatchObject([
      { sourceId: 'source-date', quote: 'Kick-off meeting', isoDate: '2026-03-01', boxId },
    ]);
  });

  it('records an informed commitment as open for its owner inside the restricted box', async () => {
    const { repository, unitOfWork, seed, inspect, restrictedBoxId } = await createFixture();
    await seed.source({ id: 'source-commitment', boxId: restrictedBoxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const ownerEntityId = await seed.entity({
      name: 'Diego Ramos',
      boxId: restrictedBoxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-commitment',
    });

    await unitOfWork.commit({
      operations: [
        repository.informedCommitmentOperation({
          sourceId: 'source-commitment',
          owner: { name: 'Diego Ramos', boxId: restrictedBoxId },
          commitment: { what: 'Send the contract', due: '2027-01-15' },
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId: restrictedBoxId,
        }),
      ],
    });

    expect(await inspect.commitments()).toMatchObject([
      { ownerEntityId, description: 'Send the contract', dueDate: '2027-01-15', status: CommitmentStatus.Open, boxId: restrictedBoxId },
    ]);
  });

  it('marks the queue item of a source done', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-queue', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });

    await unitOfWork.commit({ operations: [repository.completeQueueOperation({ sourceId: 'source-queue' })] });

    expect(await inspect.queue()).toEqual([{ sourceId: 'source-queue', status: EnrichmentStatus.Done }]);
  });

  it('forgetting a source removes the date evidence and commitments it informed', async () => {
    const { repository, unitOfWork, seed, inspect, boxId } = await createFixture();
    await seed.source({ id: 'source-informed', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    await seed.source({ id: 'source-kept-informed', boxId, domain: Domain.Work, sensitivity: Sensitivity.Personal });
    const ownerEntityId = await seed.entity({
      name: 'Elisa Prado',
      boxId,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      originSourceId: 'source-kept-informed',
    });

    await unitOfWork.commit({
      operations: [
        repository.informedDateOperation({
          sourceId: 'source-informed',
          date: { iso: '2026-04-01', what: 'Deadline' },
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
        }),
        repository.informedCommitmentOperation({
          sourceId: 'source-informed',
          owner: { entityId: ownerEntityId },
          commitment: { what: 'Review the draft', due: '2027-02-01' },
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxId,
        }),
      ],
    });

    await unitOfWork.commit({ operations: [repository.forgetSourceOperation({ sourceId: 'source-informed' })] });

    expect((await inspect.evidence()).filter((evidence) => evidence.kind === EvidenceKind.Date)).toEqual([]);
    expect(await inspect.commitments()).toEqual([]);
  });
}
