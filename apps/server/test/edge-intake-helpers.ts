import { fakeRecordDigest } from './fake-record-digest';
import { unusedHandoffAttachmentBlobs } from './handoff-attachment-blobs-unused';
import { testPortsOf } from './test-ports';
import {
  ownerLanguageOf,
  constantOwnerEdgeCeilingOf,
  constantOwnerIgnoredChunkKindsOf,
  memoryChunkJudgmentRepository,
  DEFAULT_IGNORED_CHUNK_KINDS,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  DEFAULT_RELATIONSHIP_REVIEW,
  constantOwnerRelationshipReviewOf,
  AgentRole,
  createSourceVectorCache,
  EMBEDDING_SPEND_PROVIDER,
  EmbedOutcomeKind,
  MediaType,
  Sensitivity,
  Tool,
  VerificationLanguage,
} from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import type { ConnectionCapabilityPort } from '../src/types/capabilities.types';
import { type RoleContext } from '../src/types/context.types';
import { chooseBox, ingestSource } from '../src/source-intake';
import type { TestRepositories } from './adapters/brain';
import { FAKE_STOPWATCH } from './stopwatch-fake';
import { TEST_USER_LOCALE } from './owners';

const { edgeExtractionIdentityOf } = testPortsOf().extraction;

const INTAKE_MODEL = 'test-model';

function roleContextOf({ repositories }: { repositories: TestRepositories }): RoleContext {
  return {
    digest: fakeRecordDigest,
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'edge-trigger-test-client',
    ...repositories,
    sourceVerifier: {
      verify: () => Promise.reject(new Error('not verified in this test')),
      estimateCostUsd: () => 0,
      costOfUsage: () => 0,
    },
    ownerLanguage: ownerLanguageOf({ locale: TEST_USER_LOCALE.locale }),
    connection: {} as ConnectionCapabilityPort,
    verificationFlight: { isRunning: false },
    scheduleMediaExtraction: () => Promise.resolve(),
    preparesMedia: false,
    embedder: {
      model: INTAKE_MODEL,
      dimension: 1,
      embed: ({ texts }) => Promise.resolve({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1]) }),
    },
    handoffAttachmentBlobs: unusedHandoffAttachmentBlobs,
    edgeJobIdentity: edgeExtractionIdentityOf(),
    vectorCache: createSourceVectorCache(),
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
    edgeTotalSpendCapUsd: 4.5,
    spendLedger: memorySpendLedger(),
    random: { uuid: () => crypto.randomUUID(), fraction: () => 0, bytes: ({ length }: { length: number }) => new Uint8Array(length) },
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

export async function rememberIn({ repositories, slug, text }: { repositories: TestRepositories; slug: string; text: string }) {
  const context = roleContextOf({ repositories });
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
