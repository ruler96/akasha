import type { BackfillStatus } from '../source-vectors';

export type ChunkVectorCache = {
  fingerprint: string;
  dimensions: number;
  values: Int8Array;
  sourceIds: string[];
  slotByChunkId: Map<string, number>;
};

export type SourceVectorCache = {
  queryVectors: Map<string, number[]>;
  queryCapacity: number;
  chunks: ChunkVectorCache | null;
  loading: { fingerprint: string; chunks: Promise<ChunkVectorCache> } | null;
  generation: number;
};

export type BackfillOutcome =
  { status: BackfillStatus.Embedded; embeddedCount: number } | { status: BackfillStatus.Deferred; resumeAtMilliseconds: number };
