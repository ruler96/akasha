import type { EmbeddingBackfill } from '../src/embedding-backfill-port';
import type { LexicalIndex } from '../src/lexical-index-port';
import type { VectorIndex } from '../src/vector-index-port';
import type { SeedBox, SeedSource } from './types/search-store.types';

export type SearchStore = {
  seedBox: (box: SeedBox) => Promise<void>;
  seedSource: (source: SeedSource) => Promise<void>;
  lexicalIndex: LexicalIndex;
  vectorIndex: VectorIndex;
  embeddingBackfill: EmbeddingBackfill;
};
