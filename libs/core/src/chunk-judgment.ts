import type { ChunkKind } from './chunk-kind';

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
  save: (judgment: ChunkJudgment) => Promise<void>;
};
