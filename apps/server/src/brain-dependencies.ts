import type {
  Clock,
  Embedder,
  IntakeDuplicates,
  MediaTextExtractor,
  Pause,
  Random,
  SpendCap,
  Verifier,
  VerificationLanguage,
} from '@akasha/core';
import type { MediaPreparationPort } from './media-preparation-port';

export type MediaAlarmDependencies = { extractor: MediaTextExtractor; port: MediaPreparationPort | null };

export type BrainDependencies = {
  clock: Clock;
  random: Random;
  pause: Pause;
  jevVerifier: Verifier;
  jevLanguage: VerificationLanguage;
  sourceEmbedder: Embedder;
  embeddingSpend: SpendCap;
  intakeDuplicates: IntakeDuplicates;
  mediaAlarm: MediaAlarmDependencies | null;
  preparesMedia: boolean;
};
