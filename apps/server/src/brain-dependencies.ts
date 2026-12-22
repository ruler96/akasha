import type {
  Clock,
  EdgeExtractor,
  Embedder,
  IntakeDuplicates,
  MediaTextExtractor,
  Pause,
  Random,
  SpendCap,
  SpendLedger,
  Verifier,
  VerificationLanguage,
} from '@akasha/core';
import type { MediaPreparationPort } from './media-preparation-port';
import type { ToolServerOf } from './tool-registrar';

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
  edgeExtractor: EdgeExtractor | null;
  spendLedger: SpendLedger;
  toolServerOf: ToolServerOf;
};
