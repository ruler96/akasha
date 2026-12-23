import type { BoxScope } from './boxes';
import type { ChunkKind } from './chunk-kind';

export const HARNESS_COUNT_MISSING_MESSAGE = 'Count query returned no row';

export type RecentFact = { subject: string; predicate: string; object: string; validFrom: string };

export type BoxCount = { slug: string; domain: string; sensitivity: string; sources: number; facts: number; entities: number };

export type ProposedCounts = { facts: number; relationships: number; automaticRelationships: number };

export type HarnessReadModel = {
  recentFacts({ boxScope, limit }: { boxScope: BoxScope; limit: number }): Promise<RecentFact[]>;
  boxCounts({ boxScope }: { boxScope: BoxScope }): Promise<BoxCount[]>;
  pendingEnrichmentCount({ boxScope }: { boxScope: BoxScope }): Promise<number>;
  proposedCounts({ boxScope, ignoredChunkKinds }: { boxScope: BoxScope; ignoredChunkKinds: ChunkKind[] }): Promise<ProposedCounts>;
};
