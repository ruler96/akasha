import type { ChunkKind } from './chunk-kind';

export type OwnerIgnoredChunkKinds = { current: () => Promise<ChunkKind[]> };
