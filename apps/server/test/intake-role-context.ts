import { serverRecordDigest } from '../src/adapters/record-digest';
import { unusedHandoffAttachmentBlobs } from './handoff-attachment-blobs-unused';
import { edgeExtractionIdentityOf } from '../src/index';
import {
  AgentRole,
  constantOwnerEdgeCeilingOf,
  constantOwnerIgnoredChunkKindsOf,
  memoryChunkJudgmentRepository,
  DEFAULT_IGNORED_CHUNK_KINDS,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  DEFAULT_RELATIONSHIP_REVIEW,
  constantOwnerRelationshipReviewOf,
  createSourceVectorCache,
  EMBEDDING_SPEND_PROVIDER,
  EmbedOutcomeKind,
  ownerLanguageOf,
  systemClock,
  type Random,
  type SqlDatabase,
  type Verifier,
} from '@akasha/core';
import {
  sqlAuditLog,
  sqlCrossBoxCountRepository,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlUnifiedEntityRepository,
  sqlEdgeOriginRepository,
  sqlGraphRepository,
  sqlHandoffRepository,
  sqlHandoffAttachmentRepository,
  sqlHarnessReadModel,
  sqlIntakeDuplicates,
  sqlUnitOfWork,
  sqlEmbeddingBackfill,
  sqlGraphReadModel,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlVectorIndex,
} from '@akasha/store-sqlite';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import type { RoleContext } from '../src/context';
import type { ConnectionCapability } from '../src/adapters/connection-capability';
import { FAKE_STOPWATCH } from './stopwatch-fake';
import type { TestRepositories } from './adapters/brain';
import { TEST_USER_LOCALE } from './owners';

export const INTAKE_MODEL = 'test-model';

export function intakeRoleContextOf({
  database,
  repositories,
  random,
  sourceVerifier,
}: {
  database: SqlDatabase;
  repositories: TestRepositories;
  random: Random;
  sourceVerifier: Verifier;
}): RoleContext {
  return {
    digest: serverRecordDigest,
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'random-test-client',
    database,
    ...repositories,
    sourceVerifier,
    ownerLanguage: ownerLanguageOf({ locale: TEST_USER_LOCALE.locale }),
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
    pause: () => Promise.resolve(),
    embeddingSpend: {
      ledger: memorySpendLedger(),
      provider: EMBEDDING_SPEND_PROVIDER,
      capUsd: 1,
      clock: systemClock,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
    },
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    edgeJobs: sqlEdgeJobRepository({ database }),
    crossBoxCountRepository: sqlCrossBoxCountRepository({ database }),
    edgeJobIdentity: edgeExtractionIdentityOf(),
    edgeSources: sqlEdgeSourceCatalog({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    handoffAttachmentRepository: sqlHandoffAttachmentRepository({ database }),
    handoffAttachmentBlobs: unusedHandoffAttachmentBlobs,
    entityRepository: sqlEntityRepository({ database }),
    unifiedEntityRepository: sqlUnifiedEntityRepository({ database }),
    graphRepository: sqlGraphRepository(),
    edgeOriginRepository: sqlEdgeOriginRepository(),
    harnessReadModel: sqlHarnessReadModel({ database }),
    graphReadModel: sqlGraphReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    scheduleSourceVectors: () => Promise.resolve(),
    isEdgeExtractorConfigured: false,
    edgeTotalSpendCapUsd: 4.5,
    spendLedger: memorySpendLedger(),
    random,
    clock: systemClock,
    userLocale: TEST_USER_LOCALE,
    ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
    ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
    storeOwnerEdgeCeiling: async () => undefined,
    ownerRelationshipReview: constantOwnerRelationshipReviewOf({ mode: DEFAULT_RELATIONSHIP_REVIEW }),
    storeOwnerRelationshipReview: async () => undefined,
    ownerIgnoredChunkKinds: constantOwnerIgnoredChunkKindsOf({ ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS }),
    chunkJudgments: memoryChunkJudgmentRepository(),
    edgeSourceReader: { readSource: () => Promise.reject(new Error('not read in this test')) },
    edgeWriterFor: () => ({ operationsOf: () => Promise.reject(new Error('not written in this test')) }),
    clientEdgePromptOf: () => {
      throw new Error('not built in this test');
    },
    storeOwnerIgnoredChunkKinds: async () => undefined,
  };
}
