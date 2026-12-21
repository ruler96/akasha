import type { ConnectionCapability } from './connection-capability';
import type { Clock, SourceVectorCache, Embedder, GrantScope, JevLanguage, JevVerifier, Pause, Random, SqlDatabase } from '@akasha/core';

export type VerificationFlight = { isRunning: boolean };

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  jevVerifier: JevVerifier;
  jevLanguage: JevLanguage;
  connection: ConnectionCapability;
  verificationFlight: VerificationFlight;
  scheduleMediaExtraction: () => Promise<void>;
  preparesMedia: boolean;
  embedder: Embedder;
  vectorCache: SourceVectorCache;
  pause: Pause;
  scheduleSourceVectors: () => Promise<void>;
  random: Random;
  clock: Clock;
};
