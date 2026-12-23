import {
  AgentRole,
  createSourceVectorCache,
  EmbedOutcomeKind,
  VerificationLanguage,
  memorySpendLedger,
  systemClock,
  type BoxRepository,
  type Random,
  type SqlDatabase,
  type Verifier,
  EMBEDDING_SPEND_PROVIDER,
} from '@akasha/core';
import {
  sqlAuditLog,
  sqlEmbeddingBackfill,
  sqlGraphReadModel,
  sqlHandoffRepository,
  sqlHarnessReadModel,
  sqlIntakeDuplicates,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlUnitOfWork,
  sqlVectorIndex,
} from '@akasha/store-sqlite';
import type { RoleContext } from '../src/context';
import type { ConnectionCapability } from '../src/connection-capability';
import type { Pause } from '@akasha/core';
import { FAKE_STOPWATCH } from './stopwatch-fake';

export const INTAKE_MODEL = 'test-model';

const UNUSED_PAUSE: Pause = () => Promise.reject(new Error('intake never pauses'));

export function intakeRoleContextOf({
  database,
  random,
  jevVerifier,
  boxRepository,
}: {
  database: SqlDatabase;
  random: Random;
  jevVerifier: Verifier;
  boxRepository: BoxRepository;
}): RoleContext {
  return {
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'random-test-client',
    database,
    boxRepository,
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
    lexicalIndex: sqlLexicalIndex({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
    stopwatch: FAKE_STOPWATCH,
    pause: UNUSED_PAUSE,
    embeddingSpend: { ledger: memorySpendLedger(), provider: EMBEDDING_SPEND_PROVIDER, capUsd: 1, clock: systemClock },
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    harnessReadModel: sqlHarnessReadModel({ database }),
    graphReadModel: sqlGraphReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    scheduleSourceVectors: () => Promise.resolve(),
    isEdgeExtractorConfigured: false,
    spendLedger: memorySpendLedger(),
    random,
    clock: systemClock,
  };
}
