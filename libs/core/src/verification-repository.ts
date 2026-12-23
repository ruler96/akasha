import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';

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
};
