import type { ChunkKind } from './chunk-kind';

export type OwnerIgnoredChunkKinds = { current: () => Promise<ChunkKind[]> };

export function constantOwnerIgnoredChunkKindsOf({ ignoredKinds }: { ignoredKinds: ChunkKind[] }): OwnerIgnoredChunkKinds {
  return { current: async () => ignoredKinds };
}
