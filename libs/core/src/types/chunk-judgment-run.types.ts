import type { ChunkJudgment } from './chunk-judgment.types';
import type { ProposedEdge } from './edge-extraction.types';
import type { EdgeExtractionFailureReason, EdgeRejection } from '../edge-extractor-port';
import type { ChunkRunStatus } from '../chunk-judgment-run';
import { type ChunkKind } from '../chunk-kind';

export type JudgedChunk = { windowIndex: number; edges: ProposedEdge[]; judgment: ChunkJudgment };

export type ChunkRunOutcome =
  | { status: ChunkRunStatus.Judged; chunks: JudgedChunk[]; newJudgments: ChunkJudgment[]; rejections: EdgeRejection[]; costUsd: number }
  | {
      status: ChunkRunStatus.JudgedSkipped;
      chunks: JudgedChunk[];
      newJudgments: ChunkJudgment[];
      rejections: EdgeRejection[];
      costUsd: number;
    }
  | {
      status: ChunkRunStatus.Failed;
      reason: EdgeExtractionFailureReason;
      invalidPath: string | null;
      chunks: JudgedChunk[];
      newJudgments: ChunkJudgment[];
      rejections: EdgeRejection[];
      costUsd: number | null;
    };

export type ChunkCandidate = { windowIndex: number; window: string; windowSha256: string };

export type ChunkJudgmentStep = {
  judgment: ChunkJudgment;
  edges: ProposedEdge[];
  rejections: EdgeRejection[];
  costUsd: number;
  isNew: boolean;
};

export type ScreenedWindow = { kind: ChunkKind; edges: ProposedEdge[]; rejections: EdgeRejection[]; costUsd: number };
