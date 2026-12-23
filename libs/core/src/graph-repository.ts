import type { Domain, Sensitivity } from './contract';
import type { CommitmentStatus, FactStatus, ReviewOrigin, ValidFromOrigin } from './graph-enums';
import type { EntityReference, EntityTarget, ProposedFact, ProposedRelationship } from './graph-writes';
import type { WriteOperation } from './unit-of-work';

export type CorrectFactRequest = {
  oldFactId: number;
  entityId: number;
  predicate: string;
  newObject: string;
  validFrom: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  indexText: string;
  originModel: string;
  status: FactStatus;
};

export type ReviewFactRequest = { factId: number; status: FactStatus };

export type ReviewEdgeRequest = { edgeId: number; status: FactStatus };

export type AcceptAutomaticallyRequest = { limit: number };

export type LinkIdentityRequest = { entityAId: number; entityBId: number; at: string };

export type ForgetSourceRequest = { sourceId: string };

export type NewEdgeRequest = {
  from: EntityReference;
  to: EntityReference;
  relationship: ProposedRelationship;
  originModel: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  status?: FactStatus;
  reviewOrigin?: ReviewOrigin;
  validFromOrigin?: ValidFromOrigin;
};

export type SubmitClassificationRequest = {
  sourceId: string;
  facts: ProposedFact[];
  entities: EntityTarget[];
  model: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  edges: NewEdgeRequest[];
};

export type ProposedFactsRequest = {
  facts: ProposedFact[];
  entities: EntityTarget[];
  model: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type InformedDateRequest = {
  sourceId: string;
  date: { iso: string; what: string };
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type InformedCommitmentRequest = {
  sourceId: string;
  owner: EntityReference;
  commitment: { what: string; due: string };
  status?: CommitmentStatus;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type CompleteQueueRequest = { sourceId: string };

export type GraphRepository = {
  correctFactOperation(request: CorrectFactRequest): WriteOperation;
  reviewFactOperation(request: ReviewFactRequest): WriteOperation;
  reviewEdgeOperation(request: ReviewEdgeRequest): WriteOperation;
  acceptAutomaticallyOperation(request: AcceptAutomaticallyRequest): WriteOperation;
  linkIdentityOperation(request: LinkIdentityRequest): WriteOperation;
  forgetSourceOperation(request: ForgetSourceRequest): WriteOperation;
  submitClassificationOperation(request: SubmitClassificationRequest): WriteOperation;
  proposedFactsOperation(request: ProposedFactsRequest): WriteOperation;
  insertEdgeOperation(request: NewEdgeRequest): WriteOperation;
  informedDateOperation(request: InformedDateRequest): WriteOperation;
  informedCommitmentOperation(request: InformedCommitmentRequest): WriteOperation;
  completeQueueOperation(request: CompleteQueueRequest): WriteOperation;
};
