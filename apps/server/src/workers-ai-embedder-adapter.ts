import { EmbedOutcomeKind, ProviderFailureKind, type Embedder, type EmbedOutcome } from '@akasha/core';
import { MEDIA_QUOTA_EXHAUSTED_PATTERN, SOURCE_EMBEDDING_DIMENSION, SOURCE_EMBEDDING_MODEL } from './constants';

type EmbeddingResponse = { data?: number[][] };

function failureOf({ error }: { error: unknown }): EmbedOutcome {
  const message = error instanceof Error ? error.message : String(error);
  const kind = MEDIA_QUOTA_EXHAUSTED_PATTERN.test(message) ? ProviderFailureKind.QuotaExhausted : ProviderFailureKind.ProviderDown;
  return { outcome: EmbedOutcomeKind.Failed, kind };
}

function isSourceVector(vector: number[]): boolean {
  const hasDimension = Array.isArray(vector) && vector.length === SOURCE_EMBEDDING_DIMENSION;
  return hasDimension && vector.every(Number.isFinite) && vector.some((value) => value !== 0);
}

function outcomeOf({ vectors, textCount }: { vectors: number[][] | undefined; textCount: number }): EmbedOutcome {
  const isWellFormed = vectors !== undefined && vectors.length === textCount && vectors.every(isSourceVector);
  if (!isWellFormed) return { outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.Malformed };
  return { outcome: EmbedOutcomeKind.Vectors, vectors };
}

export function workersAiEmbedder({ ai }: { ai: Ai }): Embedder {
  return {
    model: SOURCE_EMBEDDING_MODEL,
    dimension: SOURCE_EMBEDDING_DIMENSION,
    embed: async ({ texts }) =>
      ai
        .run(SOURCE_EMBEDDING_MODEL, { text: texts })
        .then((response) => outcomeOf({ vectors: (response as EmbeddingResponse).data, textCount: texts.length }))
        .catch((error: unknown) => failureOf({ error })),
  };
}
