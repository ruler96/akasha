import type { UnverifiedSource, RecentVerification } from './types/verification-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { WriteOperation } from './types/unit-of-work.types';
import type { SourceEligibility } from './types/graph-state-rules.types';

export type VerificationRepository = {
  unverifiedSources({
    boxScope,
    boxSlug,
    sourceIds,
    afterSourceId,
    includeUnrecorded,
    sourceEligibility,
    limit,
  }: {
    boxScope: BoxScope;
    boxSlug: string | null;
    sourceIds: string[];
    afterSourceId: string | null;
    includeUnrecorded: boolean;
    sourceEligibility: SourceEligibility;
    limit: number;
  }): Promise<UnverifiedSource[]>;
  recentVerifications({ since, limit }: { since: string; limit: number }): Promise<RecentVerification[]>;
  requestedOperation({ sourceId, at }: { sourceId: string; at: string }): WriteOperation;
  verifiedOperation({ sourceId, at }: { sourceId: string; at: string }): WriteOperation;
  flagOperation({
    sourceId,
    divergences,
    injectionSuspected,
  }: {
    sourceId: string;
    divergences: string[];
    injectionSuspected: boolean;
  }): WriteOperation;
  verifyOperation({
    sourceId,
    divergences,
    injectionSuspected,
    at,
  }: {
    sourceId: string;
    divergences: string[];
    injectionSuspected: boolean;
    at: string;
  }): WriteOperation;
};
