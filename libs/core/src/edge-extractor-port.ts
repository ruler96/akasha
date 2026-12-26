import type { ChunkKind } from './chunk-kind';
import type { ProposedEdge } from './types/edge-extraction.types';
import type { VerificationLanguage } from './verification-language';

export enum EdgeExtractionFailureReason {
  Timeout = 'Timeout',
  RateLimited = 'RateLimited',
  Unavailable = 'Unavailable',
  InvalidResponse = 'InvalidResponse',
  Truncated = 'Truncated',
  BudgetExhausted = 'BudgetExhausted',
  Unauthorized = 'Unauthorized',
}

export enum EdgeRejectionReason {
  From = 'from',
  Relation = 'relation',
  Label = 'label',
  To = 'to',
  Evidence = 'evidence',
  ValidFrom = 'validFrom',
  Confidence = 'confidence',
  Unreadable = 'unreadable',
  Ungrounded = 'ungrounded',
  Placeholder = 'placeholder',
  SelfLink = 'selfLink',
}

export type EdgeRejection = { reason: EdgeRejectionReason; count: number };

export type EdgeExtraction = { edges: ProposedEdge[]; rejections: EdgeRejection[]; costUsd: number };

export type EdgeExtractionFailure = { reason: EdgeExtractionFailureReason; costUsd: number | null; invalidPath: string | null };

export type EmptyChoicesReply = { emptyChoicesCostUsd: number };

export type ChunkEdgeExtraction = { kind: ChunkKind; edges: ProposedEdge[]; rejections: EdgeRejection[]; costUsd: number };

export function mergeRejectionsOf({ rejections }: { rejections: EdgeRejection[] }): EdgeRejection[] {
  const reasons = [...new Set(rejections.map(({ reason }) => reason))];
  return reasons.map((reason) => ({
    reason,
    count: rejections.filter((rejection) => rejection.reason === reason).reduce((total, rejection) => total + rejection.count, 0),
  }));
}

export type ChunkJudgmentIdentity = { model: string; promptVersion: string };

export type JsonResponseSchema = { name: string; strict: boolean; schema: Record<string, unknown> };

export type ChunkEdgeExtractor = {
  identity: ChunkJudgmentIdentity;
  extract: ({
    text,
    language,
    instructions,
    responseSchema,
  }: {
    text: string;
    language: VerificationLanguage;
    instructions: string;
    responseSchema: JsonResponseSchema;
  }) => Promise<ChunkEdgeExtraction | EdgeExtractionFailure | EmptyChoicesReply>;
};

export type ChunkKindJudgment = { kind: ChunkKind; costUsd: number };

export type ChunkKindJudge = {
  identity: ChunkJudgmentIdentity;
  judge: ({
    text,
    instructions,
    responseSchema,
  }: {
    text: string;
    instructions: string;
    responseSchema: JsonResponseSchema;
  }) => Promise<ChunkKindJudgment | EdgeExtractionFailure | EmptyChoicesReply>;
};

export type EdgeExtractor = {
  extract: ({
    text,
    language,
    instructions,
    responseSchema,
  }: {
    text: string;
    language: VerificationLanguage;
    instructions: string;
    responseSchema: JsonResponseSchema;
  }) => Promise<EdgeExtraction | EdgeExtractionFailure | EmptyChoicesReply>;
};

export function isEdgeExtractionFailure<T extends object>(result: T | EdgeExtractionFailure): result is EdgeExtractionFailure {
  return 'reason' in result;
}
