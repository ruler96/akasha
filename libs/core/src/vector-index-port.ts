import type { GrantScope } from './boxes';

export type IndexedChunk = { chunkId: string; sourceId: string; vector: string };

export type VisibleChunk = { chunkId: string; sourceId: string };

export type ChunkFingerprint = { count: number; newest: number; total: number };

export type VectorIndex = {
  fingerprint: ({ model }: { model: string }) => Promise<ChunkFingerprint>;
  chunkPage: ({ model, afterChunkId }: { model: string; afterChunkId: string }) => Promise<IndexedChunk[]>;
  visibleChunks: ({ scope, model }: { scope: GrantScope; model: string }) => Promise<VisibleChunk[]>;
  scanPage: ({ scope, model, afterChunkId }: { scope: GrantScope; model: string; afterChunkId: string }) => Promise<IndexedChunk[]>;
};
