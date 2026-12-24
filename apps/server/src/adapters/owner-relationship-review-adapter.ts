import { RelationshipReview, type OwnerRelationshipReview } from '@akasha/core';
import { OWNER_RELATIONSHIP_REVIEW_KEY, OWNER_RELATIONSHIP_REVIEW_UNKNOWN_MESSAGE } from '../constants';

export function storedOwnerRelationshipReviewOf({ storage }: { storage: DurableObjectStorage }): OwnerRelationshipReview {
  return {
    current: async () => {
      const mode = await storage.get<RelationshipReview>(OWNER_RELATIONSHIP_REVIEW_KEY);
      if (mode === undefined) throw new Error(OWNER_RELATIONSHIP_REVIEW_UNKNOWN_MESSAGE);
      return mode;
    },
  };
}
