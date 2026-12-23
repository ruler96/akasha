import {
  constantOwnerTimeZoneOf,
  AgentRole,
  createSourceVectorCache,
  EmbedOutcomeKind,
  VerificationLanguage,
  MediaType,
  Sensitivity,
  systemClock,
  type Random,
  type SqlDatabase,
  Tool,
  EMBEDDING_SPEND_PROVIDER,
} from '@akasha/core';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import { describe, expect, it } from 'vitest';
import type { RoleContext } from '../src/context';
import { ConnectionCapability } from '../src/connection-capability';
import { systemPause } from '../src/pause-adapter';
import { chooseBox, ingestSource, IntakeStatus } from '../src/source-intake';
import {
  sqlAuditLog,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlGraphRepository,
  sqlHandoffRepository,
  sqlHarnessReadModel,
  sqlIntakeDuplicates,
  sqlUnitOfWork,
  sqlEmbeddingBackfill,
  sqlGraphReadModel,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlVectorIndex,
} from '@akasha/store-sqlite';
import { FAKE_STOPWATCH } from './stopwatch-fake';
import { withBrain, type TestRepositories } from './brain';
import { primaryOwner, TEST_USER_LOCALE } from './owners';

const WORK_BOX = 'work-personal';
const INTAKE_MODEL = 'test-model';
const INTAKE_TEXT = 'Maria prefers the morning call on Tuesdays';
const RANDOM_SOURCE_ID = 'random-source-id';

function roleContextOf({
  database,
  repositories,
  random,
}: {
  database: SqlDatabase;
  repositories: TestRepositories;
  random: Random;
}): RoleContext {
  return {
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'random-test-client',
    database,
    ...repositories,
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
    vectorCache: createSourceVectorCache(),
    lexicalIndex: sqlLexicalIndex({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
    stopwatch: FAKE_STOPWATCH,
    pause: systemPause,
    embeddingSpend: {
      ledger: memorySpendLedger(),
      provider: EMBEDDING_SPEND_PROVIDER,
      capUsd: 1,
      clock: systemClock,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
    },
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    edgeJobs: sqlEdgeJobRepository({ database }),
    edgeSources: sqlEdgeSourceCatalog({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    entityRepository: sqlEntityRepository({ database }),
    graphRepository: sqlGraphRepository(),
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
    userLocale: TEST_USER_LOCALE,
    ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
  };
}

describe('source intake reads source ids from the injected random source', () => {
  it('stores a remembered source under the id the context random returns', async () => {
    const outcome = await withBrain({
      owner: primaryOwner(),
      work: async (database, _storage, repositories) => {
        const context = roleContextOf({ database, repositories, random: { uuid: () => RANDOM_SOURCE_ID, fraction: () => 0 } });
        const choice = await chooseBox({ boxRepository: context.boxRepository, scope: context.scope, slug: WORK_BOX });
        if (choice.box === null) throw new Error(choice.message);
        return ingestSource({
          context,
          tool: Tool.Remember,
          box: choice.box,
          text: INTAKE_TEXT,
          sourceType: MediaType.Note,
          title: 'Morning call',
          occurredAt: null,
          url: null,
          model: INTAKE_MODEL,
          proposedSensitivity: Sensitivity.Personal,
          classification: null,
          provenance: null,
          shouldVerify: false,
        });
      },
    });
    expect(outcome).toMatchObject({ status: IntakeStatus.Created, sourceId: RANDOM_SOURCE_ID });
  });
});
