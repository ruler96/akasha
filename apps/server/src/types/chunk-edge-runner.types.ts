import type { ProposedEdge, WriteOperation, Sensitivity } from '@akasha/core';

export type EdgeChunk = { windowIndex: number; windowSha256: string; edges: ProposedEdge[] };
export type EdgeWriter = {
  operationsOf: ({
    sourceId,
    chunks,
    isComplete,
  }: {
    sourceId: string;
    chunks: EdgeChunk[];
    isComplete: boolean;
  }) => Promise<WriteOperation[]>;
};
export type ChunkEdgeSource = { text: string; contentHash: string; sensitivity: Sensitivity };
export type ChunkEdgeSourceReader = { readSource: ({ sourceId }: { sourceId: string }) => Promise<ChunkEdgeSource | null> };
export type JudgmentPolicyMemory = {
  lastKey: () => Promise<string | null>;
  remember: ({ key }: { key: string }) => Promise<void>;
};
