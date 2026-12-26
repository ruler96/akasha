import type { RecentFact, BoxCount, ProposedCounts } from './types/harness-read-model.types';
import type { BoxScope } from './types/boxes.types';
import type { EnrichmentEligibility } from './types/graph-state-rules.types';
import type { ChunkKind } from './chunk-kind';

export type HarnessReadModel = {
  recentFacts({ boxScope, limit }: { boxScope: BoxScope; limit: number }): Promise<RecentFact[]>;
  boxCounts({ boxScope }: { boxScope: BoxScope }): Promise<BoxCount[]>;
  pendingEnrichmentCount({ boxScope, eligibility }: { boxScope: BoxScope; eligibility: EnrichmentEligibility }): Promise<number>;
  proposedCounts({ boxScope, ignoredChunkKinds }: { boxScope: BoxScope; ignoredChunkKinds: ChunkKind[] }): Promise<ProposedCounts>;
};
