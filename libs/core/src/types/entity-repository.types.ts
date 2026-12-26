import type { Domain, Sensitivity } from '../contract';
import type { EntityRole } from '../graph-enums';
import type { EntityRequest } from './graph-writes.types';
import type { MergeCandidateMatch } from './unified-entity-repository.types';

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
