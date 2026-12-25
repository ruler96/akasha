import type { UnverifiedSource, RecentVerification } from './types/verification-repository.types';
import type { GrantScope } from './types/boxes.types';

import type { WriteOperation } from './types/unit-of-work.types';

export type VerificationRepository = {
  unverifiedSources({
    scope,
    boxSlug,
    sourceIds,
    afterSourceId,
    includeUnrecorded,
    limit,
  }: {
    scope: GrantScope;
    boxSlug: string | null;
    sourceIds: string[];
    afterSourceId: string | null;
    includeUnrecorded: boolean;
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

export function verificationRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Verification rate limit reached; try again in ${retryAfterSeconds} seconds`;
}
