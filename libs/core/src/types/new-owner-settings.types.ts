import type { ChunkKind } from '../chunk-kind';
import type { Sensitivity } from '../contract';
import type { RelationshipReview } from '../owner-relationship-review';

export type NewOwnerSettings = {
  edgeCeiling: Sensitivity;
  relationshipReview: RelationshipReview;
  ignoredChunkKinds: ChunkKind[];
};
