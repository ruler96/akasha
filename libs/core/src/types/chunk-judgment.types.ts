import type { ChunkKind } from '../chunk-kind';
import type { ChunkJudgmentStage, KindVisibility } from '../chunk-judgment';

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

export type ChunkJudgmentTally = { kind: ChunkKind; injectionSignal: boolean; count: number };

export type KindVisibilityCounts = Record<KindVisibility, number>;
