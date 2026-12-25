import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { EntityRole } from './graph-enums';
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
  role: EntityRole;
};

export type MergeEntitiesRequest = { fromEntityId: number; intoEntityId: number; at: string };

export type EntityRepository = {
  entityScope({ entityId }: { entityId: number }): Promise<EntityScopeRecord | null>;
  canonicalNameIn({ entityId, boxId }: { entityId: number; boxId: number }): Promise<string | null>;
  aliasCandidates({ grant, normalizedAlias }: { grant: GrantScope; normalizedAlias: string }): Promise<EntityCandidate[]>;
  visibleEntities({ grant }: { grant: GrantScope }): Promise<EntityCandidate[]>;
  ownerEntity({ boxId }: { boxId: number }): Promise<EntityCandidate | null>;
  createEntityOperation(request: CreateEntityRequest): WriteOperation;
  mergeEntitiesOperation(request: MergeEntitiesRequest): WriteOperation;
};
