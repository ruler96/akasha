import { EmbedOutcomeKind, ProviderFailureKind, type Embedder, type EmbedOutcome } from '@akasha/core';
import { z } from 'zod';
import { MEDIA_QUOTA_EXHAUSTED_PATTERN, SOURCE_EMBEDDING_DIMENSION } from '../constants';

export const SOURCE_EMBEDDING_MODEL = '@cf/baai/bge-m3';

const EMBEDDING_RESPONSE_SCHEMA = z.object({ data: z.array(z.array(z.number())) });

function failureOf({ error }: { error: unknown }): EmbedOutcome {
  const message = error instanceof Error ? error.message : String(error);
  const kind = MEDIA_QUOTA_EXHAUSTED_PATTERN.test(message) ? ProviderFailureKind.QuotaExhausted : ProviderFailureKind.ProviderDown;
  return { outcome: EmbedOutcomeKind.Failed, kind };
}

function isSourceVector(vector: number[]): boolean {
  const hasDimension = Array.isArray(vector) && vector.length === SOURCE_EMBEDDING_DIMENSION;
  return hasDimension && vector.every(Number.isFinite) && vector.some((value) => value !== 0);
}

function vectorsOf({ response }: { response: unknown }): number[][] | undefined {
  const parsed = EMBEDDING_RESPONSE_SCHEMA.safeParse(response);
  return parsed.success ? parsed.data.data : undefined;
}

function outcomeOf({ vectors, textCount }: { vectors: number[][] | undefined; textCount: number }): EmbedOutcome {
  const isWellFormed = vectors !== undefined && vectors.length === textCount && vectors.every(isSourceVector);
  if (!isWellFormed) return { outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.Malformed };
  return { outcome: EmbedOutcomeKind.Vectors, vectors };
}

export function embedderOf({ ai }: { ai: Ai }): Embedder {
  return {
    model: SOURCE_EMBEDDING_MODEL,
    dimension: SOURCE_EMBEDDING_DIMENSION,
    embed: async ({ texts }) =>
      ai
        .run(SOURCE_EMBEDDING_MODEL, { text: texts })
        .then((response) => outcomeOf({ vectors: vectorsOf({ response }), textCount: texts.length }))
        .catch((error: unknown) => failureOf({ error })),
  };
}
