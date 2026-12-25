import type { OwnerIgnoredChunkKinds } from './owner-ignored-chunk-kinds-port';
import type { ChunkKind } from './chunk-kind';

export function constantOwnerIgnoredChunkKindsOf({ ignoredKinds }: { ignoredKinds: ChunkKind[] }): OwnerIgnoredChunkKinds {
  return { current: async () => ignoredKinds };
}
