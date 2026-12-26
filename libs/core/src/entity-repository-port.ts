import type { EntityScopeRecord, CreateEntityRequest, MergeEntitiesRequest } from './types/entity-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { EntityCandidate } from './types/entity-pick.types';
import type { WriteOperation } from './types/unit-of-work.types';

export type EntityRepository = {
  entityScope({ entityId }: { entityId: number }): Promise<EntityScopeRecord | null>;
  canonicalNameIn({ entityId, boxId }: { entityId: number; boxId: number }): Promise<string | null>;
  aliasCandidates({ boxScope, normalizedAlias }: { boxScope: BoxScope; normalizedAlias: string }): Promise<EntityCandidate[]>;
  visibleEntities({ boxScope }: { boxScope: BoxScope }): Promise<EntityCandidate[]>;
  ownerEntity({ boxId }: { boxId: number }): Promise<EntityCandidate | null>;
  createEntityOperation(request: CreateEntityRequest): WriteOperation;
  mergeEntitiesOperation(request: MergeEntitiesRequest): WriteOperation;
};
