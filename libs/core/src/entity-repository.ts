import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { EntityCandidate } from './entity-pick';
import type { EntityRequest } from './graph-writes';
import type { MergeCandidateMatch } from './unified-entity-repository';
import type { WriteOperation } from './unit-of-work';

export type EntityScopeRecord = { canonicalName: string; domain: Domain; sensitivity: Sensitivity; boxId: number };

export type CreateEntityRequest = {
  request: EntityRequest;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  originSourceId: string;
  at: string;
  mergeCandidates: MergeCandidateMatch[];
};

export type MergeEntitiesRequest = { fromEntityId: number; intoEntityId: number };

export type EntityRepository = {
  entityScope({ entityId }: { entityId: number }): Promise<EntityScopeRecord | null>;
  aliasCandidates({ grant, normalizedAlias }: { grant: GrantScope; normalizedAlias: string }): Promise<EntityCandidate[]>;
  visibleEntities({ grant }: { grant: GrantScope }): Promise<EntityCandidate[]>;
  createEntityOperation(request: CreateEntityRequest): WriteOperation;
  mergeEntitiesOperation(request: MergeEntitiesRequest): WriteOperation;
};
