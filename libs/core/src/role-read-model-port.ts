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
import type { BoxScope } from './types/boxes.types';
import type {
  CurrentFactRule,
  EnrichmentEligibility,
  OpenCommitmentStatuses,
  SourceEligibility,
  TimelineFactStatuses,
} from './types/graph-state-rules.types';
import type { ReadableSourceRow, SourceMediaRow } from './types/role-queries.types';

export type RoleReadModel = {
  timeline({
    boxScope,
    entityId,
    factStatuses,
    limit,
  }: {
    boxScope: BoxScope;
    entityId: number;
    factStatuses: TimelineFactStatuses;
    limit: number;
  }): Promise<RoleFact[]>;
  currentFacts({
    boxScope,
    entityId,
    rule,
    limit,
  }: {
    boxScope: BoxScope;
    entityId: number;
    rule: CurrentFactRule;
    limit: number;
  }): Promise<RoleFact[]>;
  openCommitments({
    boxScope,
    entityId,
    from,
    until,
    commitmentStatuses,
    limit,
  }: {
    boxScope: BoxScope;
    entityId: number | undefined;
    from: string;
    until: string;
    commitmentStatuses: OpenCommitmentStatuses;
    limit: number;
  }): Promise<RoleCommitment[]>;
  source({ boxScope, sourceId }: { boxScope: BoxScope; sourceId: string }): Promise<RoleSource | null>;
  fact({ boxScope, factId }: { boxScope: BoxScope; factId: number }): Promise<RoleFactDetail | null>;
  pending({
    boxScope,
    eligibility,
    limit,
  }: {
    boxScope: BoxScope;
    eligibility: EnrichmentEligibility;
    limit: number;
  }): Promise<RolePendingItem[]>;
  queueItem({ boxScope, sourceId }: { boxScope: BoxScope; sourceId: string }): Promise<RoleQueueItem | null>;
  queuedSources({
    boxScope,
    sourceIds,
    eligibility,
    limit,
  }: {
    boxScope: BoxScope;
    sourceIds: string[];
    eligibility: EnrichmentEligibility;
    limit: number;
  }): Promise<RoleQueuedSource[]>;
  recentSources({
    boxScope,
    boxId,
    sourceEligibility,
    limit,
  }: {
    boxScope: BoxScope;
    boxId: number;
    sourceEligibility: SourceEligibility;
    limit: number;
  }): Promise<RoleRecentSource[]>;
  readableSource({ boxScope, sourceId }: { boxScope: BoxScope; sourceId: string }): Promise<ReadableSourceRow | null>;
  sourceMedia({ sourceId }: { sourceId: string }): Promise<SourceMediaRow[]>;
};
