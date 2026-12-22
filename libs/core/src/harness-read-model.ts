import type { GrantScope } from './boxes';

export const HARNESS_COUNT_MISSING_MESSAGE = 'Count query returned no row';

export type RecentFact = { subject: string; predicate: string; object: string; validFrom: string };

export type BoxCount = { slug: string; domain: string; sensitivity: string; sources: number; facts: number; entities: number };

export type ProposedCounts = { facts: number; relationships: number };

export type HarnessReadModel = {
  recentFacts({ scope, limit }: { scope: GrantScope; limit: number }): Promise<RecentFact[]>;
  boxCounts({ scope }: { scope: GrantScope }): Promise<BoxCount[]>;
  pendingEnrichmentCount({ scope }: { scope: GrantScope }): Promise<number>;
  proposedCounts({ scope }: { scope: GrantScope }): Promise<ProposedCounts>;
};
