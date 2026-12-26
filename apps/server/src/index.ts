import {
  EMBEDDING_SPEND_PROVIDER,
  mediaBlobStoreOf,
  paidCallRecorderOf,
  systemClock,
  withEmbeddingSpendCap,
  withSpendCap,
  type SpendCap,
} from '@akasha/core';
import {
  sqlAuditLog,
  sqlImportRepository,
  sqlIntakeDuplicates,
  sqlNotImportedRepository,
  sqlExportRepository,
  sqlRestoreRepository,
  sqlChunkJudgmentRepository,
  sqlCrossBoxCountRepository,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlUnifiedEntityRepository,
  sqlGraphRepository,
  sqlEdgeOriginRepository,
  sqlIntakeRepository,
  sqlMediaJobRepository,
  sqlMediaPreparationRepository,
  sqlSplitRepository,
  sqlSourceMoveRepository,
  sqlSpendLedger,
  sqlVerificationRepository,
  sqlBoxRepository,
  sqlEmbeddingBackfill,
  sqlBrainInventory,
  sqlHandoffAttachmentRepository,
  sqlHandoffRepository,
  sqlGraphReadModel,
  sqlHarnessReadModel,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlUnitOfWork,
  sqlVectorIndex,
} from '@akasha/store-sqlite';
import { serverEnvironmentOf } from './adapters/environment';
import { handoffAttachmentBlobStoreOf } from './adapters/handoff-attachment-blobs';
import { mediaBlobStorageOf } from './adapters/media-blob-store';
import { mcpRequestHandlerOf } from './adapters/mcp/handler';
import { edgeCompletionOf, edgeExtractionIdentityOf } from './adapters/edge-extraction-adapter';
import { chunkEdgeModelsOver } from './chunk-edge-models';
import { serverRecordDigest } from './adapters/record-digest';
import { serverStoresOf } from './adapters/server-stores';
import { grantStoreOf } from './adapters/grant-store';
import { brainRecoveryEventsOf } from './adapters/brain-recovery-events';
import { bindingLimiterOf } from './adapters/rate-limiter-adapter';
import { brainRouterOf, preparationRequesterOf } from './adapters/object-stubs-adapter';
import { mediaPreparationPortOf } from './media-preparation-requests';
import { oauthServerOf } from './adapters/oauth-adapter';
import { serveRequest } from './application';
import { type ServerPorts } from './types/server-ports.types';
import { systemStopwatch } from './adapters/stopwatch-adapter';
import { boundedBodyReaderOf } from './adapters/bounded-body-adapter';
import { sourceVerifierCostsOf, systemSourceVerificationAttemptOf, verifierSpendProviderOf } from './adapters/source-verifier-adapter';
import { sourceVerifierOf } from './source-verifier';
import { storedOwnerLanguageOf } from './adapters/owner-language-adapter';
import { storedOwnerEdgeCeilingOf } from './adapters/owner-edge-ceiling-adapter';
import { storedJudgmentPolicyMemoryOf } from './adapters/judgment-policy-memory-adapter';
import { storedOwnerIgnoredChunkKindsOf } from './adapters/owner-ignored-chunk-kinds-adapter';
import { storedOwnerTimeZoneOf } from './adapters/owner-time-zone-adapter';
import { storedOwnerSettingsWriterOf } from './adapters/owner-settings-writer-adapter';
import { storedOwnerRelationshipReviewOf } from './adapters/owner-relationship-review-adapter';
import { systemPause } from '@akasha/timing';
import { ownerLanguageOf, verifierKeyOf } from '@akasha/core';

import { DurableBrainStore } from './adapters/durable-brain-store';
export { DurableBrainStore } from './adapters/durable-brain-store';
import { BrainCore } from './brain-core';
import { type BrainDependencies } from './types/brain-dependencies.types';
import { createDurableDatabase } from './adapters/durable-sql-database';

import { DurableMediaPreparationContainer } from './adapters/durable-media-preparation-container';
import { MediaPreparationCore } from './media-preparation-core';

import { systemRandom } from './adapters/random-adapter';
import { systemTimingSafeComparer } from './adapters/timing-safe-comparer-adapter';
import { withHardenedHeaders } from './responses';
import { embeddingModelOf } from './adapters/embedder-adapter';
import { embedderOf } from './source-embedder';
import { systemPasskeyLibraryOf } from './adapters/passkey-library-adapter';
import { mediaAiOf } from './adapters/extractor-adapter';
import { classifiedMediaAiOf } from './media-extraction-failure';
import { extractorOf, providerBudgetOf } from './media-text-extractor';
import { htmlTextPortOf } from './adapters/html-text-adapter';
import { MEDIA_VISION_PROMPT, clientEdgeExtractionPromptOf, handoffAttachmentKeyOf, preparationInstanceNameOf } from '@akasha/core';
import { SQL_ERROR_CAUSE_ENABLED_VALUE } from './constants';

export { plainTextExtractor, extractorOf, providerBudgetOf } from './media-text-extractor';
export { mediaAiOf } from './adapters/extractor-adapter';
export { classifiedMediaAiOf, extractionFailureOf } from './media-extraction-failure';
export { htmlTextPortOf } from './adapters/html-text-adapter';
export { embedderOf } from './source-embedder';
export { embeddingModelOf } from './adapters/embedder-adapter';
export { edgeExtractionIdentityOf } from './adapters/edge-extraction-adapter';

export function serverPortsOf({ env }: { env: Cloudflare.Env }): ServerPorts {
  const configuration = serverEnvironmentOf({ env }).configuration();
  const { mediaBlobStorageOf: storageOf, ...stores } = serverStoresOf({ env, instanceNameOf: preparationInstanceNameOf });
  return {
    stores: { ...stores, mediaBlobStoreOf: ({ ownerId }) => mediaBlobStoreOf({ storage: storageOf({ ownerId }) }) },
    grants: grantStoreOf({ namespace: env.OAUTH_KV }),
    limiters: {
      authorize: bindingLimiterOf({ binding: env.AUTHORIZE_LIMITER }),
      invite: bindingLimiterOf({ binding: env.INVITE_LIMITER }),
      register: bindingLimiterOf({ binding: env.REGISTER_LIMITER }),
      token: bindingLimiterOf({ binding: env.TOKEN_LIMITER }),
      mcp: bindingLimiterOf({ binding: env.MCP_LIMITER }),
    },
    brainOf: brainRouterOf({ env }),
    recoveryEvents: brainRecoveryEventsOf({ directory: serverEnvironmentOf({ env }).directoryBinding() }),
    passkeys: systemPasskeyLibraryOf(),
    publicOrigin: configuration.publicOrigin,
    trustedRedirectUris: configuration.trustedRedirectUris,
    operatorToken: configuration.operatorToken,
  };
}

export function sqlErrorCauseExposedOf({ env }: { env: Cloudflare.Env }): () => boolean {
  return () => env.EXPOSE_SQL_ERROR_CAUSE === SQL_ERROR_CAUSE_ENABLED_VALUE;
}

export function brainDependenciesOf({
  storage,
  env,
  exposeSqlErrorCause,
}: {
  storage: DurableObjectStorage;
  env: Cloudflare.Env;
  exposeSqlErrorCause: () => boolean;
}): BrainDependencies {
  const environment = serverEnvironmentOf({ env });
  const database = createDurableDatabase({ storage, exposeCause: exposeSqlErrorCause });
  const ledger = sqlSpendLedger({ database });
  const ownerTimeZone = storedOwnerTimeZoneOf({ storage });
  const ownerEdgeCeiling = storedOwnerEdgeCeilingOf({ storage });
  const ownerRelationshipReview = storedOwnerRelationshipReviewOf({ storage });
  const ownerIgnoredChunkKinds = storedOwnerIgnoredChunkKindsOf({ storage });
  const ownerSettingsWriter = storedOwnerSettingsWriterOf({ storage });
  const sourceVerifier = withSpendCap({
    verifier: sourceVerifierOf({
      attempt: systemSourceVerificationAttemptOf({
        key: verifierKeyOf({ value: environment.verifierApiKey() }),
        urlOf: () => environment.verifierSystemUrl(),
        clock: systemClock,
        recordPaidCall: paidCallRecorderOf({ ledger, provider: verifierSpendProviderOf(), clock: systemClock, ownerTimeZone }),
      }),
      pause: systemPause,
      costs: sourceVerifierCostsOf(),
    }),
    spend: {
      ledger,
      provider: verifierSpendProviderOf(),
      capUsd: environment.verifierDailySpendCapUsd(),
      clock: systemClock,
      ownerTimeZone,
    },
  });
  const embeddingSpend: SpendCap = {
    ledger,
    provider: EMBEDDING_SPEND_PROVIDER,
    capUsd: environment.embeddingDailySpendCapUsd(),
    clock: systemClock,
    ownerTimeZone,
  };
  return {
    clock: systemClock,
    exposeSqlErrorCause,
    random: systemRandom(),
    digest: serverRecordDigest,
    pause: systemPause,
    sourceVerifier,
    sourceEmbedder: withEmbeddingSpendCap({
      embedder: embedderOf({ embeddingModel: embeddingModelOf({ ai: env.AI }) }),
      spend: embeddingSpend,
    }),
    embeddingSpend,
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    handoffAttachmentRepository: sqlHandoffAttachmentRepository({ database }),
    harnessReadModel: sqlHarnessReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    boxRepository: sqlBoxRepository({ database }),
    brainInventory: sqlBrainInventory({ database }),
    notImportedRepository: sqlNotImportedRepository({ database }),
    importRepository: sqlImportRepository({ database }),
    verificationRepository: sqlVerificationRepository({ database }),
    sourceMoveRepository: sqlSourceMoveRepository({ database }),
    mediaJobRepository: sqlMediaJobRepository({ database }),
    mediaPreparationRepository: sqlMediaPreparationRepository({ database }),
    splitRepository: sqlSplitRepository({ database }),
    intakeRepository: sqlIntakeRepository({ database }),
    edgeJobRepository: sqlEdgeJobRepository({ database }),
    crossBoxCountRepository: sqlCrossBoxCountRepository({ database }),
    edgeSourceCatalog: sqlEdgeSourceCatalog({ database }),
    entityRepository: sqlEntityRepository({ database }),
    unifiedEntityRepository: sqlUnifiedEntityRepository({ database }),
    graphRepository: sqlGraphRepository(),
    edgeOriginRepository: sqlEdgeOriginRepository(),
    exportRepository: sqlExportRepository({ database }),
    restoreRepository: sqlRestoreRepository({ database }),
    graphReadModel: sqlGraphReadModel({ database }),
    lexicalIndex: sqlLexicalIndex({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
    stopwatch: systemStopwatch(),
    boundedBodyReader: boundedBodyReaderOf(),
    mediaAlarm: {
      extractor: extractorOf({
        ai: classifiedMediaAiOf({ ai: mediaAiOf({ ai: env.AI, budget: providerBudgetOf({ pause: systemPause }) }) }),
        htmlText: htmlTextPortOf(),
        ownerLanguage: storedOwnerLanguageOf({ storage, languageOf: ownerLanguageOf }),
        visionPrompt: MEDIA_VISION_PROMPT,
      }),
      htmlText: htmlTextPortOf(),
      port: mediaPreparationPortOf({
        isBound: env.MEDIA_PREPARER !== undefined,
        requesterOf: () => preparationRequesterOf({ namespace: env.MEDIA_PREPARER, instanceNameOf: preparationInstanceNameOf }),
      }),
    },
    preparesMedia: env.MEDIA_PREPARER !== undefined,
    edgeJobIdentity: edgeExtractionIdentityOf(),
    clientEdgePromptOf: clientEdgeExtractionPromptOf,
    edgeDailySpendCapUsd: environment.edgeDailySpendCapUsd(),
    edgeTotalSpendCapUsd: environment.edgeTotalSpendCapUsd(),
    chunkEdgeModels: chunkEdgeModelsOver({
      isConfigured: env.OPENROUTER_API_KEY !== undefined,
      completionOf: () => edgeCompletionOf({ env }),
    }),
    chunkJudgmentRepository: sqlChunkJudgmentRepository({ database }),
    judgmentPolicyMemory: storedJudgmentPolicyMemoryOf({ storage }),
    spendLedger: ledger,
    ownerTimeZone,
    ownerEdgeCeiling,
    storeOwnerEdgeCeiling: ownerSettingsWriter.storeEdgeCeiling,
    ownerRelationshipReview,
    storeOwnerRelationshipReview: ownerSettingsWriter.storeRelationshipReview,
    ownerIgnoredChunkKinds,
    storeOwnerIgnoredChunkKinds: ownerSettingsWriter.storeIgnoredChunkKinds,
    mediaBlobStoreOf: ({ ownerId }) => mediaBlobStoreOf({ storage: mediaBlobStorageOf({ env, ownerId }) }),
    handoffAttachmentBlobStoreOf: ({ ownerId }) =>
      handoffAttachmentBlobStoreOf({ env, keyOf: ({ handoffId, sha256 }) => handoffAttachmentKeyOf({ ownerId, handoffId, sha256 }) }),
    mcpRequestHandlerOf,
  };
}

export class BrainStore extends DurableBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    const exposeSqlErrorCause = sqlErrorCauseExposedOf({ env });
    super(state, env, {
      clock: systemClock,
      brainOf: ({ runtime }) =>
        new BrainCore({ runtime, dependencies: brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause }) }),
    });
  }
}

export class MediaPreparationDurableContainer extends DurableMediaPreparationContainer {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env, { coreOf: (input) => new MediaPreparationCore(input), pause: systemPause });
  }
}

export default {
  async fetch(request: Request, env: Cloudflare.Env, executionContext: ExecutionContext): Promise<Response> {
    const response = await serveRequest({
      request,
      ports: serverPortsOf({ env }),
      clock: systemClock,
      random: systemRandom(),
      timingSafeComparer: systemTimingSafeComparer(),
      digest: serverRecordDigest,
      oauthServerOf: (input) => oauthServerOf({ env, executionContext, ...input }),
    });
    return withHardenedHeaders({ response });
  },
};
