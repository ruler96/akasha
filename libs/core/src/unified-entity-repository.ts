import type { UnifiedEntityName, AttachEntityNameRequest, EntityAliasMatch } from './types/unified-entity-repository.types';
import type { GrantScope } from './types/boxes.types';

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
