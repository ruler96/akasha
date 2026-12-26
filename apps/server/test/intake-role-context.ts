import { fakeRecordDigest } from './fake-record-digest';
import { unusedHandoffAttachmentBlobs } from './handoff-attachment-blobs-unused';
import { testPortsOf } from './test-ports';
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
  type Random,
  type Verifier,
} from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import { type RoleContext } from '../src/types/context.types';
import type { ConnectionCapabilityPort } from '../src/types/capabilities.types';
import { FAKE_STOPWATCH } from './stopwatch-fake';
import type { TestRepositories } from './adapters/brain';
import { TEST_USER_LOCALE } from './owners';

const { edgeExtractionIdentityOf } = testPortsOf().extraction;

export const INTAKE_MODEL = 'test-model';

export function intakeRoleContextOf({
  repositories,
  random,
  sourceVerifier,
}: {
  repositories: TestRepositories;
  random: Random;
  sourceVerifier: Verifier;
}): RoleContext {
  return {
    digest: fakeRecordDigest,
    scope: { role: AgentRole.Owner, allowedBoxes: null },
    clientId: 'random-test-client',
    ...repositories,
    sourceVerifier,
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
    vectorCache: createSourceVectorCache(),
    stopwatch: FAKE_STOPWATCH,
    pause: () => Promise.resolve(),
    embeddingSpend: {
      ledger: memorySpendLedger(),
      provider: EMBEDDING_SPEND_PROVIDER,
      capUsd: 1,
      clock: systemClock,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: TEST_USER_LOCALE.timeZone }),
    },
    edgeJobIdentity: edgeExtractionIdentityOf(),
    handoffAttachmentBlobs: unusedHandoffAttachmentBlobs,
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
