import type { ChunkKind } from './chunk-kind';
import type { WriteOperation } from './unit-of-work';

export type ChunkJudgment = {
  sourceId: string;
  windowIndex: number;
  windowSha256: string;
  kind: ChunkKind;
  injectionSignal: boolean;
  model: string;
  promptVersion: string;
  judgedAt: string;
};

export type ChunkJudgmentKey = Pick<ChunkJudgment, 'sourceId' | 'windowIndex' | 'windowSha256' | 'promptVersion'>;

export type ChunkJudgmentRepository = {
  find: (key: ChunkJudgmentKey) => Promise<ChunkJudgment | null>;
  saveOperation: (judgment: ChunkJudgment) => WriteOperation;
};

export type EdgeChunkOrigin = {
  edgeId: number;
  sourceId: string;
  windowIndex: number | null;
  kind: ChunkKind;
  injectionSignal: boolean;
};

export type EdgeChunkOriginRepository = {
  addOperation: (origin: EdgeChunkOrigin) => WriteOperation;
};
