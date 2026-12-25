import type { EmbedOutcome } from './types/embedder.types';

export type Embedder = {
  model: string;
  dimension: number;
  embed: (input: { texts: string[] }) => Promise<EmbedOutcome>;
};
