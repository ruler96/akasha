import type {
  RoleFact,
  RoleFactDetail,
  RoleCommitment,
  RoleSource,
  RoleQueueItem,
  RolePendingItem,
  RoleRecentSource,
  RoleQueuedSource,
} from './types/role-read-model.types';
import type { GrantScope } from './types/boxes.types';

import type { ReadableSourceRow, SourceMediaRow } from './types/role-queries.types';

export type RoleReadModel = {
  timeline({ scope, entityId, limit }: { scope: GrantScope; entityId: number; limit: number }): Promise<RoleFact[]>;
  currentFacts({ scope, entityId, limit }: { scope: GrantScope; entityId: number; limit: number }): Promise<RoleFact[]>;
  openCommitments({
    scope,
    entityId,
    from,
    until,
    limit,
  }: {
    scope: GrantScope;
    entityId: number | undefined;
    from: string;
    until: string;
    limit: number;
  }): Promise<RoleCommitment[]>;
  source({ scope, sourceId }: { scope: GrantScope; sourceId: string }): Promise<RoleSource | null>;
  fact({ scope, factId }: { scope: GrantScope; factId: number }): Promise<RoleFactDetail | null>;
  pending({ scope, limit }: { scope: GrantScope; limit: number }): Promise<RolePendingItem[]>;
  queueItem({ scope, sourceId }: { scope: GrantScope; sourceId: string }): Promise<RoleQueueItem | null>;
  queuedSources({ scope, sourceIds, limit }: { scope: GrantScope; sourceIds: string[]; limit: number }): Promise<RoleQueuedSource[]>;
  recentSources({ scope, boxId, limit }: { scope: GrantScope; boxId: number; limit: number }): Promise<RoleRecentSource[]>;
  readableSource({ scope, sourceId }: { scope: GrantScope; sourceId: string }): Promise<ReadableSourceRow | null>;
  sourceMedia({ sourceId }: { sourceId: string }): Promise<SourceMediaRow[]>;
};
