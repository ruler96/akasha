import type { ConnectionCapability } from './connection-capability';
import type { ChunkMatrixCache, Embedder, GrantScope, JevLanguage, SqlDatabase } from '@akasha/core';

export type VerificationFlight = { isRunning: boolean };

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  typesafeKey: string | null;
  jevLanguage: JevLanguage;
  connection: ConnectionCapability;
  verificationFlight: VerificationFlight;
  scheduleMediaExtraction: () => Promise<void>;
  preparesMedia: boolean;
  embedder: Embedder | null;
  vectorCache: ChunkMatrixCache;
  scheduleSourceVectors: () => Promise<void>;
};
