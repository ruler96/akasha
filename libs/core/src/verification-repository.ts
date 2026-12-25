import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { WriteOperation } from './unit-of-work';

export type UnverifiedSource = {
  sourceId: string;
  text: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  divergences: string;
  injectionSuspected: number;
};

export type RecentVerification = { happenedAt: string };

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
