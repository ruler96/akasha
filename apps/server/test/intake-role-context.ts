import {
  AgentRole,
  createSourceVectorCache,
  EmbedOutcomeKind,
  VerificationLanguage,
  memorySpendLedger,
  systemClock,
  type Random,
  type SqlDatabase,
  type Verifier,
  EMBEDDING_SPEND_PROVIDER,
} from '@akasha/core';
import { sqlAuditLog, sqlHandoffRepository, sqlHarnessReadModel, sqlIntakeDuplicates, sqlUnitOfWork } from '@akasha/store-sqlite';
import type { RoleContext } from '../src/context';
import type { ConnectionCapability } from '../src/connection-capability';
import type { Pause } from '@akasha/core';

export const INTAKE_MODEL = 'test-model';

const UNUSED_PAUSE: Pause = () => Promise.reject(new Error('intake never pauses'));

export function intakeRoleContextOf({
  database,
  random,
  jevVerifier,
}: {
  database: SqlDatabase;
  random: Random;
  jevVerifier: Verifier;
}): RoleContext {
  return {
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'random-test-client',
    database,
    jevVerifier,
    jevLanguage: VerificationLanguage.Portuguese,
    connection: {} as ConnectionCapability,
    verificationFlight: { isRunning: false },
    scheduleMediaExtraction: () => Promise.resolve(),
    preparesMedia: false,
    embedder: {
      model: INTAKE_MODEL,
      dimension: 1,
      embed: ({ texts }) => Promise.resolve({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1]) }),
    },
    vectorCache: createSourceVectorCache(),
    pause: UNUSED_PAUSE,
    embeddingSpend: { ledger: memorySpendLedger(), provider: EMBEDDING_SPEND_PROVIDER, capUsd: 1, clock: systemClock },
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    harnessReadModel: sqlHarnessReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    scheduleSourceVectors: () => Promise.resolve(),
    isEdgeExtractorConfigured: false,
    spendLedger: memorySpendLedger(),
    random,
    clock: systemClock,
  };
}
