import type { ChunkKind, OwnerIgnoredChunkKinds } from '@akasha/core';
import { OWNER_IGNORED_CHUNK_KINDS_KEY, OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE } from '../constants';

export function storedOwnerIgnoredChunkKindsOf({ storage }: { storage: DurableObjectStorage }): OwnerIgnoredChunkKinds {
  return {
    current: async () => {
      const ignoredKinds = await storage.get<ChunkKind[]>(OWNER_IGNORED_CHUNK_KINDS_KEY);
      if (ignoredKinds === undefined) throw new Error(OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE);
      return ignoredKinds;
    },
  };
}
