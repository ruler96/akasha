import { SOURCE_EMBEDDING_DIMENSION, SOURCE_EMBEDDING_MODEL } from '../constants';
import type { EmbeddingModelPort } from '../embedding-model-port';

export function embeddingModelOf({ ai }: { ai: Ai }): EmbeddingModelPort {
  return {
    model: SOURCE_EMBEDDING_MODEL,
    dimension: SOURCE_EMBEDDING_DIMENSION,
    run: ({ texts }) => ai.run(SOURCE_EMBEDDING_MODEL, { text: texts }),
  };
}
