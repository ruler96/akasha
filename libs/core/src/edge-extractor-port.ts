import type { ChunkKind } from './chunk-kind';
import type { ProposedEdge } from './edge-extraction';
import type { VerificationLanguage } from './verification-language';

export enum EdgeExtractionFailureReason {
  Timeout = 'Timeout',
  RateLimited = 'RateLimited',
  Unavailable = 'Unavailable',
  InvalidResponse = 'InvalidResponse',
  BudgetExhausted = 'BudgetExhausted',
  Unauthorized = 'Unauthorized',
}

export type EdgeExtraction = { edges: ProposedEdge[]; costUsd: number };

export type EdgeExtractionFailure = { reason: EdgeExtractionFailureReason };

export type ChunkEdgeExtraction = { kind: ChunkKind; edges: ProposedEdge[]; costUsd: number };

export type ChunkJudgmentIdentity = { model: string; promptVersion: string };

export type ChunkEdgeExtractor = {
  identity: ChunkJudgmentIdentity;
  extract: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<ChunkEdgeExtraction | EdgeExtractionFailure>;
};

export type ChunkKindJudgment = { kind: ChunkKind; costUsd: number };

export type ChunkKindJudge = {
  identity: ChunkJudgmentIdentity;
  judge: ({ text }: { text: string }) => Promise<ChunkKindJudgment | EdgeExtractionFailure>;
};

export type EdgeExtractor = {
  extract: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<EdgeExtraction | EdgeExtractionFailure>;
};

export function isEdgeExtractionFailure<T extends object>(result: T | EdgeExtractionFailure): result is EdgeExtractionFailure {
  return 'reason' in result;
}
