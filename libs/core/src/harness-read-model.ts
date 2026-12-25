import type { RecentFact, BoxCount, ProposedCounts } from './types/harness-read-model.types';
import type { BoxScope } from './types/boxes.types';
import type { ChunkKind } from './chunk-kind';

export const HARNESS_COUNT_MISSING_MESSAGE = 'Count query returned no row';

export type HarnessReadModel = {
  recentFacts({ boxScope, limit }: { boxScope: BoxScope; limit: number }): Promise<RecentFact[]>;
  boxCounts({ boxScope }: { boxScope: BoxScope }): Promise<BoxCount[]>;
  pendingEnrichmentCount({ boxScope }: { boxScope: BoxScope }): Promise<number>;
  proposedCounts({ boxScope, ignoredChunkKinds }: { boxScope: BoxScope; ignoredChunkKinds: ChunkKind[] }): Promise<ProposedCounts>;
};
