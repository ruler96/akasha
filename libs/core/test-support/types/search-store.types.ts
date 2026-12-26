import type { Domain, Sensitivity } from '../../src/contract';
import type { EmbeddingBackfill } from '../../src/embedding-backfill-port';
import type { LexicalIndex } from '../../src/lexical-index-port';
import type { VectorIndex } from '../../src/vector-index-port';

export type SeedBox = { slug: string; domain: Domain; sensitivity: Sensitivity; restricted: boolean };

export type SeedSource = {
  sourceId: string;
  boxSlug: string;
  title: string;
  text: string;
  originalDate: string | null;
  injectionSuspected: boolean;
};

export type SearchStore = {
  seedBox: (box: SeedBox) => Promise<void>;
  seedSource: (source: SeedSource) => Promise<void>;
  lexicalIndex: LexicalIndex;
  vectorIndex: VectorIndex;
  embeddingBackfill: EmbeddingBackfill;
};
