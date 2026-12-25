import type { EmbedOutcome } from './embedder';

export type Embedder = {
  model: string;
  dimension: number;
  embed: (input: { texts: string[] }) => Promise<EmbedOutcome>;
};
