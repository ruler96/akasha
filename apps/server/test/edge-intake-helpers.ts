import {
  ownerLanguageOf,
  constantOwnerEdgeCeilingOf,
  constantOwnerIgnoredChunkKindsOf,
  DEFAULT_IGNORED_CHUNK_KINDS,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  AgentRole,
  createSourceVectorCache,
  EMBEDDING_SPEND_PROVIDER,
  EmbedOutcomeKind,
  MediaType,
  Sensitivity,
  systemClock,
  Tool,
  VerificationLanguage,
  type SqlDatabase,
} from '@akasha/core';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import { ConnectionCapability } from '../src/connection-capability';
import type { RoleContext } from '../src/context';
import { chooseBox, ingestSource } from '../src/source-intake';
import {
  sqlExportRepository,
  sqlImportRepository,
  sqlIntakeDuplicates,
  sqlMediaPreparationRepository,
  sqlSplitRepository,
  sqlNotImportedRepository,
  sqlRestoreRepository,
  sqlMediaJobRepository,
  sqlIntakeRepository,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlGraphRepository,
  sqlSourceMoveRepository,
  sqlVerificationRepository,
  sqlAuditLog,
  sqlBoxRepository,
  sqlEmbeddingBackfill,
  sqlGraphReadModel,
  sqlHandoffRepository,
  sqlHarnessReadModel,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlUnitOfWork,
  sqlVectorIndex,
} from '@akasha/store-sqlite';
import { FAKE_STOPWATCH } from './stopwatch-fake';
import { TEST_USER_LOCALE } from './owners';

const INTAKE_MODEL = 'test-model';

function roleContextOf({ database }: { database: SqlDatabase }): RoleContext {
  return {
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'edge-trigger-test-client',
    database,
    jevVerifier: { verify: () => Promise.reject(new Error('not verified in this test')), estimateCostUsd: () => 0 },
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
    boxRepository: sqlBoxRepository({ database }),
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    notImportedRepository: sqlNotImportedRepository({ database }),
    importRepository: sqlImportRepository({ database }),
    verificationRepository: sqlVerificationRepository({ database }),
    sourceMoveRepository: sqlSourceMoveRepository({ database }),
    mediaJobRepository: sqlMediaJobRepository({ database }),
    intakeRepository: sqlIntakeRepository({ database }),
    mediaPreparationRepository: sqlMediaPreparationRepository({ database }),
    splitRepository: sqlSplitRepository({ database }),
    edgeJobs: sqlEdgeJobRepository({ database }),
    edgeSources: sqlEdgeSourceCatalog({ database }),
    entityRepository: sqlEntityRepository({ database }),
    graphRepository: sqlGraphRepository(),
    exportRepository: sqlExportRepository({ database }),
    restoreRepository: sqlRestoreRepository({ database }),
    harnessReadModel: sqlHarnessReadModel({ database }),
    graphReadModel: sqlGraphReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    vectorCache: createSourceVectorCache(),
    lexicalIndex: sqlLexicalIndex({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
    stopwatch: FAKE_STOPWATCH,
    pause: () => Promise.reject(new Error('pause is not used in this test')),
    embeddingSpend: {
      ledger: memorySpendLedger(),
      provider: EMBEDDING_SPEND_PROVIDER,
      capUsd: 1,
      clock: systemClock,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
    },
    scheduleSourceVectors: () => Promise.resolve(),
    isEdgeExtractorConfigured: false,
    spendLedger: memorySpendLedger(),
    random: { uuid: () => crypto.randomUUID(), fraction: () => 0, bytes: ({ length }: { length: number }) => new Uint8Array(length) },
    clock: systemClock,
    userLocale: TEST_USER_LOCALE,
    ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
    ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
    storeOwnerEdgeCeiling: async () => undefined,
    ownerIgnoredChunkKinds: constantOwnerIgnoredChunkKindsOf({ ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS }),
    storeOwnerIgnoredChunkKinds: async () => undefined,
  };
}

export async function rememberIn({ database, slug, text }: { database: SqlDatabase; slug: string; text: string }) {
  const context = roleContextOf({ database });
  const choice = await chooseBox({ boxRepository: context.boxRepository, scope: context.scope, slug });
  if (choice.box === null) throw new Error(choice.message);
  return ingestSource({
    context,
    tool: Tool.Remember,
    box: choice.box,
    text,
    sourceType: MediaType.Note,
    title: 'Nota',
    occurredAt: null,
    url: null,
    model: INTAKE_MODEL,
    proposedSensitivity: Sensitivity.Personal,
    classification: null,
    provenance: null,
    shouldVerify: false,
  });
}
