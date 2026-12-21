import type { ConnectionCapability } from './connection-capability';
import type { SourceVectorCache, Embedder, GrantScope, JevLanguage, JevVerifier, SpendCap, SqlDatabase } from '@akasha/core';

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
  embeddingSpend: SpendCap;
  vectorCache: SourceVectorCache;
  scheduleSourceVectors: () => Promise<void>;
};
