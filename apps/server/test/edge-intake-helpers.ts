import {
  AgentRole,
  createSourceVectorCache,
  EMBEDDING_SPEND_PROVIDER,
  EmbedOutcomeKind,
  MediaType,
  memorySpendLedger,
  Sensitivity,
  systemClock,
  Tool,
  VerificationLanguage,
  type SqlDatabase,
} from '@akasha/core';
import { ConnectionCapability } from '../src/connection-capability';
import type { RoleContext } from '../src/context';
import { chooseBox, ingestSource } from '../src/source-intake';
import {
  sqlAuditLog,
  sqlExportRepository,
  sqlHandoffRepository,
  sqlHarnessReadModel,
  sqlImportRepository,
  sqlIntakeDuplicates,
  sqlMediaJobRepository,
  sqlMediaPreparationRepository,
  sqlSplitRepository,
  sqlNotImportedRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlUnitOfWork,
  sqlIntakeRepository,
  sqlVerificationRepository,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlGraphRepository,
} from '@akasha/store-sqlite';

const INTAKE_MODEL = 'test-model';

function roleContextOf({ database }: { database: SqlDatabase }): RoleContext {
  return {
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'edge-trigger-test-client',
    database,
    jevVerifier: { verify: () => Promise.reject(new Error('not verified in this test')), estimateCostUsd: () => 0 },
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
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    notImportedRepository: sqlNotImportedRepository({ database }),
    importRepository: sqlImportRepository({ database }),
    verificationRepository: sqlVerificationRepository({ database }),
    intakeRepository: sqlIntakeRepository({ database }),
    sourceMoveRepository: sqlSourceMoveRepository({ database }),
    mediaJobRepository: sqlMediaJobRepository({ database }),
    mediaPreparationRepository: sqlMediaPreparationRepository({ database }),
    splitRepository: sqlSplitRepository({ database }),
    exportRepository: sqlExportRepository({ database }),
    restoreRepository: sqlRestoreRepository({ database }),
    edgeJobs: sqlEdgeJobRepository({ database }),
    edgeSources: sqlEdgeSourceCatalog({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    entityRepository: sqlEntityRepository({ database }),
    graphRepository: sqlGraphRepository(),
    harnessReadModel: sqlHarnessReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    vectorCache: createSourceVectorCache(),
    pause: () => Promise.reject(new Error('pause is not used in this test')),
    embeddingSpend: { ledger: memorySpendLedger(), provider: EMBEDDING_SPEND_PROVIDER, capUsd: 1, clock: systemClock },
    scheduleSourceVectors: () => Promise.resolve(),
    isEdgeExtractorConfigured: false,
    spendLedger: memorySpendLedger(),
    random: { uuid: () => crypto.randomUUID(), fraction: () => 0 },
    clock: systemClock,
  };
}

export async function rememberIn({ database, slug, text }: { database: SqlDatabase; slug: string; text: string }) {
  const context = roleContextOf({ database });
  const choice = await chooseBox({ context, slug });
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
