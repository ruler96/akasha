import type { ProviderFailureKind } from './provider-failure';

export enum EmbedOutcomeKind {
  Vectors = 'vectors',
  Failed = 'failed',
}

export type EmbedOutcome =
  { outcome: EmbedOutcomeKind.Vectors; vectors: number[][] } | { outcome: EmbedOutcomeKind.Failed; kind: ProviderFailureKind };

export type Embedder = {
  model: string;
  dimension: number;
  embed: (input: { texts: string[] }) => Promise<EmbedOutcome>;
};
