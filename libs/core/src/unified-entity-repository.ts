import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { CandidateReason, EntityKind, MergeOrigin, ReviewState } from './graph-enums';
import type { WriteOperation } from './unit-of-work';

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

export type UnifiedMergeRequest = {
  survivorEntityId: number;
  mergedEntityId: number;
  mergeOrigin: MergeOrigin;
  reviewState: ReviewState;
  at: string;
};

export type UnifiedEntityRepository = {
  visibleNamesOf({ grant, entityId }: { grant: GrantScope; entityId: number }): Promise<UnifiedEntityName[]>;
  visibleNamesByNormalizedName({ grant, normalizedName }: { grant: GrantScope; normalizedName: string }): Promise<UnifiedEntityName[]>;
  visibleAliasMatchesByNormalizedAlias({
    grant,
    normalizedAlias,
  }: {
    grant: GrantScope;
    normalizedAlias: string;
  }): Promise<EntityAliasMatch[]>;
  attachNameOperation(request: AttachEntityNameRequest): WriteOperation;
  mergeOperation(request: UnifiedMergeRequest): WriteOperation;
  unmergeOperation({ mergedEntityId }: { mergedEntityId: number }): WriteOperation;
};

export type UnifiedEntityNames = Pick<
  UnifiedEntityRepository,
  | 'visibleNamesOf'
  | 'visibleNamesByNormalizedName'
  | 'visibleAliasMatchesByNormalizedAlias'
  | 'attachNameOperation'
  | 'mergeOperation'
  | 'unmergeOperation'
>;
