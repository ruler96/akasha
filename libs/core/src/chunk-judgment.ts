import { ChunkKind } from './chunk-kind';
import type { WriteOperation } from './unit-of-work';

export enum ChunkJudgmentStage {
  Sample = 'sample',
  Full = 'full',
}

export type ChunkJudgment = {
  sourceId: string;
  windowIndex: number;
  windowSha256: string;
  kind: ChunkKind;
  injectionSignal: boolean;
  stage: ChunkJudgmentStage;
  model: string;
  promptVersion: string;
  judgedAt: string;
};

export type ChunkJudgmentKey = Pick<ChunkJudgment, 'sourceId' | 'windowIndex' | 'windowSha256' | 'promptVersion' | 'stage'>;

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

export function effectiveKindsOf({ judgment }: { judgment: Pick<ChunkJudgment, 'kind' | 'injectionSignal'> }): ChunkKind[] {
  if (judgment.injectionSignal) return [judgment.kind, ChunkKind.ManipulationAttempt];
  return [judgment.kind];
}

export function winningJudgmentOf({ judgments }: { judgments: ChunkJudgment[] }): ChunkJudgment | null {
  const full = judgments.find((judgment) => judgment.stage === ChunkJudgmentStage.Full);
  if (full !== undefined) return full;
  const sample = judgments.find((judgment) => judgment.stage === ChunkJudgmentStage.Sample);
  return sample === undefined ? null : sample;
}
