import type { Domain, Sensitivity } from './contract';
import type { FactStatus } from './graph-enums';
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

export type MergeEntitiesRequest = { fromEntityId: number; intoEntityId: number };

export type ReviewFactRequest = { factId: number; status: FactStatus };

export type ReviewEdgeRequest = { edgeId: number; status: FactStatus };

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

export type GraphRepository = {
  mergeEntitiesOperation(request: MergeEntitiesRequest): WriteOperation;
  correctFactOperation(request: CorrectFactRequest): WriteOperation;
  reviewFactOperation(request: ReviewFactRequest): WriteOperation;
  reviewEdgeOperation(request: ReviewEdgeRequest): WriteOperation;
  linkIdentityOperation(request: LinkIdentityRequest): WriteOperation;
  forgetSourceOperation(request: ForgetSourceRequest): WriteOperation;
  submitClassificationOperation(request: SubmitClassificationRequest): WriteOperation;
};
