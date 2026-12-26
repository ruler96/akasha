import type { UnifiedEntityName, AttachEntityNameRequest, EntityAliasMatch } from './types/unified-entity-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { MergeOrigin, ReviewState } from './graph-enums';
import type { WriteOperation } from './types/unit-of-work.types';

type UnifiedMergeRequest = {
  survivorEntityId: number;
  mergedEntityId: number;
  mergeOrigin: MergeOrigin;
  reviewState: ReviewState;
  at: string;
};

export type UnifiedEntityRepository = {
  visibleNamesOf({ boxScope, entityId }: { boxScope: BoxScope; entityId: number }): Promise<UnifiedEntityName[]>;
  visibleNamesByNormalizedName({ boxScope, normalizedName }: { boxScope: BoxScope; normalizedName: string }): Promise<UnifiedEntityName[]>;
  visibleAliasMatchesByNormalizedAlias({
    boxScope,
    normalizedAlias,
  }: {
    boxScope: BoxScope;
    normalizedAlias: string;
  }): Promise<EntityAliasMatch[]>;
  attachNameOperation(request: AttachEntityNameRequest): WriteOperation;
  mergeOperation(request: UnifiedMergeRequest): WriteOperation;
  unmergeOperation({ mergedEntityId }: { mergedEntityId: number }): WriteOperation;
};
