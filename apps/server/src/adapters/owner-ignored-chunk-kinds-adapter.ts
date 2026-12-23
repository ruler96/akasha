import type { ChunkKind, OwnerIgnoredChunkKinds } from '@akasha/core';
import { OWNER_IGNORED_CHUNK_KINDS_KEY, OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE } from '../constants';

export async function storeOwnerIgnoredChunkKinds({
  storage,
  ignoredKinds,
}: {
  storage: DurableObjectStorage;
  ignoredKinds: ChunkKind[];
}): Promise<void> {
  await storage.put(OWNER_IGNORED_CHUNK_KINDS_KEY, ignoredKinds);
}

export function storedOwnerIgnoredChunkKindsOf({ storage }: { storage: DurableObjectStorage }): OwnerIgnoredChunkKinds {
  return {
    current: async () => {
      const ignoredKinds = await storage.get<ChunkKind[]>(OWNER_IGNORED_CHUNK_KINDS_KEY);
      if (ignoredKinds === undefined) throw new Error(OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE);
      return ignoredKinds;
    },
  };
}
