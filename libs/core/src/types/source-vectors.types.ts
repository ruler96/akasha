import type { BackfillStatus } from '../source-vectors';
import type { Clock } from '../clock-port';
import type { UnembeddedSource } from '../embedding-backfill-port';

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

export type ChunkToPersist = { source: UnembeddedSource; chunkIndex: number; text: string };

export type ClockDeadline = { at: number; clock: Clock };

export type EmbeddedChunk = { chunk: ChunkToPersist; vector: number[] };
