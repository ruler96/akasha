import { SOURCE_EMBEDDING_DIMENSION } from '../constants';
import type { EmbeddingModelPort } from '../embedding-model-port';

export const SOURCE_EMBEDDING_MODEL = '@cf/baai/bge-m3';

export function embeddingModelOf({ ai }: { ai: Ai }): EmbeddingModelPort {
  return {
    model: SOURCE_EMBEDDING_MODEL,
    dimension: SOURCE_EMBEDDING_DIMENSION,
    run: ({ texts }) => ai.run(SOURCE_EMBEDDING_MODEL, { text: texts }),
  };
}
