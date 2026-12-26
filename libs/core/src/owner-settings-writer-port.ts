import type { ChunkKind } from './chunk-kind';
import type { Sensitivity } from './contract';
import type { RelationshipReview } from './owner-relationship-review';

export type OwnerSettingsWriter = {
  storeEdgeCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  storeRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  storeIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
};
