import type { Embedder } from '@akasha/core';
import { EMBEDDING_FAILED_MESSAGE, SOURCE_EMBEDDING_MODEL } from './constants';

type EmbeddingResponse = { data?: number[][] };

export function workersAiEmbedder({ ai }: { ai: Ai }): Embedder {
  return {
    model: SOURCE_EMBEDDING_MODEL,
    embed: async ({ texts }) => {
      const response = (await ai.run(SOURCE_EMBEDDING_MODEL, { text: texts })) as EmbeddingResponse;
      if (response.data === undefined) throw new Error(EMBEDDING_FAILED_MESSAGE);
      return response.data;
    },
  };
}
