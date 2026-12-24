import type { Domain, RelationKind, Sensitivity } from './contract';
import { CommitmentStatus, EnrichmentStatus, EvidenceKind, FactStatus, ReviewOrigin } from './graph-enums';
import type {
  CompleteQueueRequest,
  CorrectFactRequest,
  ForgetSourceRequest,
  GraphRepository,
  InformedCommitmentRequest,
  InformedDateRequest,
  LinkIdentityRequest,
  NewEdgeRequest,
  ProposedFactsRequest,
  ReviewEdgeRequest,
  ReviewFactRequest,
  SubmitClassificationRequest,
} from './graph-repository';
import type { EntityReference, ProposedFact } from './graph-writes';
import { isSymmetricRelation } from './relations';
import { memoryWriteOperationOf, type WriteOperation } from './unit-of-work';

type MemoryGraphSource = { id: string };

type MemoryGraphQueueItem = { sourceId: string; status: EnrichmentStatus };

type MemoryGraphEntity = {
  id: number;
  canonicalName: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  originSourceId: string;
};

type MemoryGraphAlias = { entityId: number; alias: string; originSourceId: string };

type MemoryGraphEntityName = { entityId: number; name: string; boxId: number };

type MemoryGraphFact = {
  id: number;
  subjectEntityId: number;
  predicate: string;
  objectText: string;
  validFrom: string;
  validTo: string | null;
  supersededBy: number | null;
  status: FactStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryGraphEdge = {
  id: number;
  fromEntityId: number;
  toEntityId: number;
  relation: RelationKind;
  validFrom: string;
  status: FactStatus;
  reviewOrigin: ReviewOrigin;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryIdentityLink = { entityAId: number; entityBId: number; confirmedAt: string };

type MemoryGraphEvidence = {
  id: number;
  sourceId: string;
  kind: EvidenceKind;
  quote: string;
  isoDate: string | null;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryGraphCommitment = {
  id: number;
  ownerEntityId: number;
  description: string;
  dueDate: string;
  status: CommitmentStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryEdgeOrigin = {
  id: number;
  edgeId: number;
  sourceId: string;
  windowIndex: number | null;
  windowSha256: string | null;
  promptVersion: string | null;
};

export type MemoryGraphState = {
  sources: MemoryGraphSource[];
  edgeOrigins: MemoryEdgeOrigin[];
  queue: MemoryGraphQueueItem[];
  entities: MemoryGraphEntity[];
  entityNames: MemoryGraphEntityName[];
  aliases: MemoryGraphAlias[];
  facts: MemoryGraphFact[];
  edges: MemoryGraphEdge[];
  identityLinks: MemoryIdentityLink[];
  evidence: MemoryGraphEvidence[];
  commitments: MemoryGraphCommitment[];
};

type NewMemoryGraphFact = Omit<MemoryGraphFact, 'id' | 'supersededBy'>;

export function emptyMemoryGraphState(): MemoryGraphState {
  return {
    sources: [],
    queue: [],
    entities: [],
    entityNames: [],
    aliases: [],
    facts: [],
    edges: [],
    edgeOrigins: [],
    identityLinks: [],
    evidence: [],
    commitments: [],
  };
}

function nextIdOf({ rows }: { rows: { id: number }[] }): number {
  return rows.reduce((largest, row) => Math.max(largest, row.id), 0) + 1;
}

export function entityOf({ state, reference }: { state: MemoryGraphState; reference: EntityReference }): MemoryGraphEntity {
  const entityId =
    'entityId' in reference
      ? reference.entityId
      : state.entityNames.find((nameRow) => nameRow.name === reference.name && nameRow.boxId === reference.boxId)?.entityId;
  const entity = state.entities.find((candidate) => candidate.id === entityId);
  if (entity === undefined) throw new Error(`Entity reference cannot be resolved: ${JSON.stringify(reference)}`);
  return entity;
}

function isEntityReferenced({ state, entityId }: { state: MemoryGraphState; entityId: number }): boolean {
  return (
    state.facts.some((fact) => fact.subjectEntityId === entityId) ||
    state.edges.some((edge) => edge.fromEntityId === entityId || edge.toEntityId === entityId) ||
    state.identityLinks.some((link) => link.entityAId === entityId || link.entityBId === entityId) ||
    state.commitments.some((commitment) => commitment.ownerEntityId === entityId)
  );
}

function insertFact({ state, fact }: { state: MemoryGraphState; fact: NewMemoryGraphFact }): number {
  const id = nextIdOf({ rows: state.facts });
  state.facts.push({ id, supersededBy: null, ...fact });
  return id;
}

function correctFact({ state, request }: { state: MemoryGraphState; request: CorrectFactRequest }): void {
  const newFactId = insertFact({
    state,
    fact: {
      subjectEntityId: request.entityId,
      predicate: request.predicate,
      objectText: request.newObject,
      validFrom: request.validFrom,
      validTo: null,
      status: request.status,
      sourceId: request.sourceId,
      boxId: request.boxId,
      domain: request.domain,
      sensitivity: request.sensitivity,
    },
  });
  state.facts
    .filter((fact) => fact.id === request.oldFactId)
    .forEach((fact) => {
      fact.validTo = request.validFrom;
      fact.supersededBy = newFactId;
    });
}

function insertEdge({ state, edge }: { state: MemoryGraphState; edge: NewEdgeRequest }): void {
  const { status = FactStatus.Proposed, reviewOrigin = ReviewOrigin.Owner } = edge;
  const fromEntity = entityOf({ state, reference: edge.from });
  const toEntity = entityOf({ state, reference: edge.to });
  const isSymmetric = isSymmetricRelation({ relation: edge.relationship.relation });
  const fromEntityId = isSymmetric ? Math.min(fromEntity.id, toEntity.id) : fromEntity.id;
  const toEntityId = isSymmetric ? Math.max(fromEntity.id, toEntity.id) : toEntity.id;
  const isDuplicate = state.edges.some(
    (existing) =>
      existing.fromEntityId === fromEntityId &&
      existing.toEntityId === toEntityId &&
      existing.relation === edge.relationship.relation &&
      existing.domain === edge.domain &&
      existing.sensitivity === edge.sensitivity,
  );
  if (isDuplicate) return;
  state.edges.push({
    id: nextIdOf({ rows: state.edges }),
    fromEntityId,
    toEntityId,
    relation: edge.relationship.relation,
    validFrom: edge.relationship.validFrom,
    status,
    reviewOrigin,
    sourceId: edge.sourceId,
    boxId: edge.boxId,
    domain: edge.domain,
    sensitivity: edge.sensitivity,
  });
}

function proposedFacts({ state, request }: { state: MemoryGraphState; request: ProposedFactsRequest }): void {
  request.facts.forEach(({ predicate, object, validFrom, validTo = null, status = FactStatus.Proposed }: ProposedFact, index) => {
    const target = request.entities[index];
    if (target === undefined) throw new Error(`Fact without resolved entity at position ${index}`);
    const subject = entityOf({ state, reference: target.reference });
    insertFact({
      state,
      fact: {
        subjectEntityId: subject.id,
        predicate,
        objectText: object,
        validFrom,
        validTo,
        status,
        sourceId: request.sourceId,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      },
    });
  });
}

function completeQueue({ state, sourceId }: { state: MemoryGraphState; sourceId: string }): void {
  state.queue
    .filter((item) => item.sourceId === sourceId)
    .forEach((item) => {
      item.status = EnrichmentStatus.Done;
    });
}

function informedDate({ state, request }: { state: MemoryGraphState; request: InformedDateRequest }): void {
  state.evidence.push({
    id: nextIdOf({ rows: state.evidence }),
    sourceId: request.sourceId,
    kind: EvidenceKind.Date,
    quote: request.date.what,
    isoDate: request.date.iso,
    boxId: request.boxId,
    domain: request.domain,
    sensitivity: request.sensitivity,
  });
}

function informedCommitment({ state, request }: { state: MemoryGraphState; request: InformedCommitmentRequest }): void {
  const { status = CommitmentStatus.Open } = request;
  const owner = entityOf({ state, reference: request.owner });
  state.commitments.push({
    id: nextIdOf({ rows: state.commitments }),
    ownerEntityId: owner.id,
    description: request.commitment.what,
    dueDate: request.commitment.due,
    status,
    sourceId: request.sourceId,
    boxId: request.boxId,
    domain: request.domain,
    sensitivity: request.sensitivity,
  });
}

function submitClassification({ state, request }: { state: MemoryGraphState; request: SubmitClassificationRequest }): void {
  proposedFacts({ state, request });
  request.edges.forEach((edge) => insertEdge({ state, edge }));
  completeQueue({ state, sourceId: request.sourceId });
}

function survivingEntityIdOf({ state, entityId }: { state: MemoryGraphState; entityId: number }): number {
  const redirect = state.identityLinks.find((link) => link.entityBId === entityId);
  return redirect === undefined ? entityId : survivingEntityIdOf({ state, entityId: redirect.entityAId });
}

function mergeEntityInto({
  state,
  fromEntityId,
  intoEntityId,
}: {
  state: MemoryGraphState;
  fromEntityId: number;
  intoEntityId: number;
}): void {
  state.entityNames = state.entityNames.map((nameRow) =>
    nameRow.entityId === fromEntityId ? { ...nameRow, entityId: intoEntityId } : nameRow,
  );
  state.aliases.forEach((alias) => {
    if (alias.entityId === fromEntityId) alias.entityId = intoEntityId;
  });
  state.facts.forEach((fact) => {
    if (fact.subjectEntityId === fromEntityId) fact.subjectEntityId = intoEntityId;
  });
  state.edges.forEach((edge) => {
    if (edge.fromEntityId === fromEntityId) edge.fromEntityId = intoEntityId;
    if (edge.toEntityId === fromEntityId) edge.toEntityId = intoEntityId;
  });
  state.commitments.forEach((commitment) => {
    if (commitment.ownerEntityId === fromEntityId) commitment.ownerEntityId = intoEntityId;
  });
  state.entities = state.entities.filter((entity) => entity.id !== fromEntityId);
}

function linkIdentity({ state, request }: { state: MemoryGraphState; request: LinkIdentityRequest }): void {
  const entityAId = survivingEntityIdOf({ state, entityId: request.entityAId });
  const entityBId = survivingEntityIdOf({ state, entityId: request.entityBId });
  entityOf({ state, reference: { entityId: entityAId } });
  entityOf({ state, reference: { entityId: entityBId } });
  const lowerEntityId = Math.min(entityAId, entityBId);
  const higherEntityId = Math.max(entityAId, entityBId);
  if (lowerEntityId === higherEntityId) return;
  mergeEntityInto({ state, fromEntityId: higherEntityId, intoEntityId: lowerEntityId });
  state.identityLinks.push({ entityAId: lowerEntityId, entityBId: higherEntityId, confirmedAt: request.at });
}

function forgetSource({ state, request }: { state: MemoryGraphState; request: ForgetSourceRequest }): void {
  const { sourceId } = request;
  state.facts = state.facts.filter((fact) => fact.sourceId !== sourceId);
  state.edges = state.edges.filter((edge) => edge.sourceId !== sourceId);
  state.queue = state.queue.filter((item) => item.sourceId !== sourceId);
  state.evidence = state.evidence.filter((evidence) => evidence.sourceId !== sourceId);
  state.commitments = state.commitments.filter((commitment) => commitment.sourceId !== sourceId);
  state.sources = state.sources.filter((source) => source.id !== sourceId);
  state.entities
    .filter((entity) => entity.originSourceId === sourceId && isEntityReferenced({ state, entityId: entity.id }))
    .forEach((entity) => {
      const survivingAlias = state.aliases.find((alias) => alias.entityId === entity.id && alias.originSourceId !== sourceId);
      if (survivingAlias === undefined) return;
      entity.canonicalName = survivingAlias.alias;
      entity.originSourceId = survivingAlias.originSourceId;
    });
  state.aliases = state.aliases.filter((alias) => alias.originSourceId !== sourceId);
  const isOrphan = (entity: MemoryGraphEntity): boolean =>
    !state.sources.some((source) => source.id === entity.originSourceId) && !isEntityReferenced({ state, entityId: entity.id });
  const orphanIds = state.entities.filter(isOrphan).map((entity) => entity.id);
  state.aliases = state.aliases.filter((alias) => !orphanIds.includes(alias.entityId));
  state.entities = state.entities.filter((entity) => !orphanIds.includes(entity.id));
}

export function memoryGraphRepository({ state }: { state: MemoryGraphState }): GraphRepository {
  function operationOf({ change }: { change: () => void }): WriteOperation {
    let snapshot: MemoryGraphState = state;
    return memoryWriteOperationOf({
      apply: () => {
        snapshot = structuredClone(state);
        change();
      },
      revert: () => {
        Object.assign(state, snapshot);
      },
    });
  }

  return {
    correctFactOperation: (request) => operationOf({ change: () => correctFact({ state, request }) }),
    reviewFactOperation: ({ factId, status }: ReviewFactRequest) =>
      operationOf({
        change: () => {
          state.facts
            .filter((fact) => fact.id === factId)
            .forEach((fact) => {
              fact.status = status;
            });
        },
      }),
    reviewEdgeOperation: ({ edgeId, status }: ReviewEdgeRequest) =>
      operationOf({
        change: () => {
          state.edges
            .filter((edge) => edge.id === edgeId)
            .forEach((edge) => {
              edge.status = status;
              edge.reviewOrigin = ReviewOrigin.Owner;
            });
        },
      }),
    acceptAutomaticallyOperation: ({ limit }) =>
      operationOf({
        change: () => {
          state.edges
            .filter((edge) => edge.status === FactStatus.Proposed)
            .slice(0, limit)
            .forEach((edge) => {
              edge.status = FactStatus.Accepted;
              edge.reviewOrigin = ReviewOrigin.Automatic;
            });
        },
      }),
    linkIdentityOperation: (request) => operationOf({ change: () => linkIdentity({ state, request }) }),
    forgetSourceOperation: (request) => operationOf({ change: () => forgetSource({ state, request }) }),
    submitClassificationOperation: (request) => operationOf({ change: () => submitClassification({ state, request }) }),
    proposedFactsOperation: (request) => operationOf({ change: () => proposedFacts({ state, request }) }),
    insertEdgeOperation: (edge) => operationOf({ change: () => insertEdge({ state, edge }) }),
    informedDateOperation: (request) => operationOf({ change: () => informedDate({ state, request }) }),
    informedCommitmentOperation: (request) => operationOf({ change: () => informedCommitment({ state, request }) }),
    completeQueueOperation: ({ sourceId }: CompleteQueueRequest) => operationOf({ change: () => completeQueue({ state, sourceId }) }),
  };
}
