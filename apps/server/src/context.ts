import type { ConnectionCapability } from './connection-capability';
import type {
  Clock,
  SourceVectorCache,
  Embedder,
  GrantScope,
  IntakeDuplicates,
  VerificationLanguage,
  Verifier,
  Pause,
  Random,
  SpendCap,
  SqlDatabase,
  BoxRepository,
} from '@akasha/core';

export type VerificationFlight = { isRunning: boolean };

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  boxRepository: BoxRepository;
  jevVerifier: Verifier;
  jevLanguage: VerificationLanguage;
  connection: ConnectionCapability;
  verificationFlight: VerificationFlight;
  scheduleMediaExtraction: () => Promise<void>;
  preparesMedia: boolean;
  embedder: Embedder;
  embeddingSpend: SpendCap;
  intakeDuplicates: IntakeDuplicates;
  vectorCache: SourceVectorCache;
  pause: Pause;
  scheduleSourceVectors: () => Promise<void>;
  random: Random;
  clock: Clock;
};
