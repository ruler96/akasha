import type { ChunkJudgment } from './chunk-judgment.types';
import type { ProposedEdge } from './edge-extraction.types';
import type { EdgeExtractionFailureReason, EdgeRejection } from '../edge-extractor-port';
import type { ChunkRunStatus } from '../chunk-judgment-run';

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
