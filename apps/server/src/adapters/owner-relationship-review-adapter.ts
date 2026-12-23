import { RelationshipReview, type OwnerRelationshipReview } from '@akasha/core';
import { OWNER_RELATIONSHIP_REVIEW_KEY, OWNER_RELATIONSHIP_REVIEW_UNKNOWN_MESSAGE } from '../constants';

export async function storeOwnerRelationshipReview({
  storage,
  mode,
}: {
  storage: DurableObjectStorage;
  mode: RelationshipReview;
}): Promise<void> {
  await storage.put(OWNER_RELATIONSHIP_REVIEW_KEY, mode);
}

export function storedOwnerRelationshipReviewOf({ storage }: { storage: DurableObjectStorage }): OwnerRelationshipReview {
  return {
    current: async () => {
      const mode = await storage.get<RelationshipReview>(OWNER_RELATIONSHIP_REVIEW_KEY);
      if (mode === undefined) throw new Error(OWNER_RELATIONSHIP_REVIEW_UNKNOWN_MESSAGE);
      return mode;
    },
  };
}
