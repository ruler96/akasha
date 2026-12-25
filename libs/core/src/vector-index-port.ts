import type { BoxScope } from './types/boxes.types';

export type IndexedChunk = { chunkId: string; sourceId: string; vector: string };

export type VisibleChunk = { chunkId: string; sourceId: string };

export type ChunkFingerprint = { count: number; newest: number; total: number };

export type VectorIndex = {
  fingerprint: ({ model }: { model: string }) => Promise<ChunkFingerprint>;
  chunkPage: ({ model, afterChunkId }: { model: string; afterChunkId: string }) => Promise<IndexedChunk[]>;
  visibleChunks: ({ boxScope, model }: { boxScope: BoxScope; model: string }) => Promise<VisibleChunk[]>;
  scanPage: ({ boxScope, model, afterChunkId }: { boxScope: BoxScope; model: string; afterChunkId: string }) => Promise<IndexedChunk[]>;
};
