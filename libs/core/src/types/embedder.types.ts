import type { ProviderFailureKind } from '../provider-failure';
import type { EmbedOutcomeKind } from '../embedder';

export type EmbedOutcome =
  { outcome: EmbedOutcomeKind.Vectors; vectors: number[][] } | { outcome: EmbedOutcomeKind.Failed; kind: ProviderFailureKind };
