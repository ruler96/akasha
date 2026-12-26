import type { ChunkKind } from '../chunk-kind';
import type { ChunkJudgment } from './chunk-judgment.types';
import type { ProposedEdge } from './edge-extraction.types';
import type { EdgeRejection } from '../edge-extractor-port';
import type { SubmissionStatus, SubmissionRefusal } from '../client-edge-submission';

export type SubmissionWindow = { windowIndex: number; window: string; windowSha256: string };

export type SubmittedWindow = { index: number; kind: ChunkKind; edges: unknown[] };

type SubmittedChunk = { windowIndex: number; windowSha256: string; edges: ProposedEdge[] };

export type SubmissionOutcome =
  | { status: SubmissionStatus.Refused; refusal: SubmissionRefusal }
  | {
      status: SubmissionStatus.Accepted;
      isAllIgnored: boolean;
      judgments: ChunkJudgment[];
      chunks: SubmittedChunk[];
      rejections: EdgeRejection[];
    };

export type PairedWindow = { window: SubmissionWindow; submission: SubmittedWindow; isVisible: boolean };
