import { EmbedOutcomeKind, ProviderFailureKind, type Embedder, type EmbedOutcome } from '@akasha/core';
import { z } from 'zod';
import { MEDIA_QUOTA_EXHAUSTED_PATTERN } from './constants';
import type { EmbeddingModelPort } from './embedding-model-port';

const EMBEDDING_RESPONSE_SCHEMA = z.object({ data: z.array(z.array(z.number())) });

function failureOf({ error }: { error: unknown }): EmbedOutcome {
  const message = error instanceof Error ? error.message : String(error);
  const kind = MEDIA_QUOTA_EXHAUSTED_PATTERN.test(message) ? ProviderFailureKind.QuotaExhausted : ProviderFailureKind.ProviderDown;
  return { outcome: EmbedOutcomeKind.Failed, kind };
}

function isSourceVector({ vector, dimension }: { vector: number[]; dimension: number }): boolean {
  const hasDimension = Array.isArray(vector) && vector.length === dimension;
  return hasDimension && vector.every(Number.isFinite) && vector.some((value) => value !== 0);
}

function vectorsOf({ response }: { response: unknown }): number[][] | undefined {
  const parsed = EMBEDDING_RESPONSE_SCHEMA.safeParse(response);
  return parsed.success ? parsed.data.data : undefined;
}

function outcomeOf({
  vectors,
  textCount,
  dimension,
}: {
  vectors: number[][] | undefined;
  textCount: number;
  dimension: number;
}): EmbedOutcome {
  const isWellFormed =
    vectors !== undefined && vectors.length === textCount && vectors.every((vector) => isSourceVector({ vector, dimension }));
  if (!isWellFormed) return { outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.Malformed };
  return { outcome: EmbedOutcomeKind.Vectors, vectors };
}

export function embedderOf({ embeddingModel }: { embeddingModel: EmbeddingModelPort }): Embedder {
  const { model, dimension } = embeddingModel;
  return {
    model,
    dimension,
    embed: async ({ texts }) =>
      embeddingModel
        .run({ texts })
        .then((response) => outcomeOf({ vectors: vectorsOf({ response }), textCount: texts.length, dimension }))
        .catch((error: unknown) => failureOf({ error })),
  };
}
