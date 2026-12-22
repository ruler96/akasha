export type UnembeddedSource = { sourceId: string; title: string };

export type EmbeddedChunkVector = { chunkIndex: number; vector: number[] };

export type EmbeddingBackfill = {
  hasUnembeddedSource: ({ now }: { now: number }) => Promise<boolean>;
  unembeddedSourceCount: () => Promise<number>;
  unembeddedSources: ({ limit, now }: { limit: number; now: number }) => Promise<UnembeddedSource[]>;
  nextRetryAt: () => Promise<number | null>;
  sourceText: ({ sourceId }: { sourceId: string }) => Promise<string | null>;
  failureAttempts: ({ sourceId }: { sourceId: string }) => Promise<number | null>;
  recordFailure: ({
    sourceId,
    attempts,
    failure,
    nextAttemptAt,
  }: {
    sourceId: string;
    attempts: number;
    failure: string;
    nextAttemptAt: number;
  }) => Promise<void>;
  saveEmbeddings: ({ model, sourceId, chunks }: { model: string; sourceId: string; chunks: EmbeddedChunkVector[] }) => Promise<void>;
};
