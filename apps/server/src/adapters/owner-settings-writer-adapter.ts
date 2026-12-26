import type { OwnerSettingsWriter } from '@akasha/core';
import { OWNER_EDGE_CEILING_KEY, OWNER_IGNORED_CHUNK_KINDS_KEY, OWNER_RELATIONSHIP_REVIEW_KEY } from '../constants';

export function storedOwnerSettingsWriterOf({ storage }: { storage: DurableObjectStorage }): OwnerSettingsWriter {
  return {
    storeEdgeCeiling: async ({ ceiling }) => {
      await storage.put(OWNER_EDGE_CEILING_KEY, ceiling);
    },
    storeRelationshipReview: async ({ mode }) => {
      await storage.put(OWNER_RELATIONSHIP_REVIEW_KEY, mode);
    },
    storeIgnoredChunkKinds: async ({ ignoredKinds }) => {
      await storage.put(OWNER_IGNORED_CHUNK_KINDS_KEY, ignoredKinds);
    },
  };
}
