import type { Domain, Sensitivity } from '../contract';
import type { CandidateReason, EntityKind } from '../graph-enums';
import type { UnifiedEntityRepository } from '../unified-entity-repository-port';

export type UnifiedEntityName = {
  entityId: number;
  boxId: number;
  boxSlug: string;
  name: string;
  normalizedName: string;
  kind: EntityKind;
  domain: Domain;
  sensitivity: Sensitivity;
  mentionCount: number;
  createdAt: string;
};

export type AttachEntityNameRequest = {
  entityId: number;
  boxId: number;
  name: string;
  normalizedName: string;
  kind: EntityKind;
  domain: Domain;
  sensitivity: Sensitivity;
  originSourceId: string;
  at: string;
};

export type EntityAliasMatch = { entityId: number; boxId: number };

export type MergeCandidateMatch = EntityAliasMatch & { reason: CandidateReason };

export type UnifiedEntityNames = Pick<
  UnifiedEntityRepository,
  | 'visibleNamesOf'
  | 'visibleNamesByNormalizedName'
  | 'visibleAliasMatchesByNormalizedAlias'
  | 'attachNameOperation'
  | 'mergeOperation'
  | 'unmergeOperation'
>;
