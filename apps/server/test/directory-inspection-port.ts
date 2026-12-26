import type { RelationshipReview } from '@akasha/core';

export type DirectoryInspectionPort = {
  inviteUsedAt({ tokenHash }: { tokenHash: string }): Promise<string | null>;
  relationshipReviewOf({ ownerId }: { ownerId: string }): Promise<RelationshipReview>;
  reinstateOwner({ ownerId }: { ownerId: string }): Promise<void>;
};
