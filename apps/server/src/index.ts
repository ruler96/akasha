import {
  EMBEDDING_SPEND_PROVIDER,
  paidCallRecorderOf,
  systemClock,
  withEmbeddingSpendCap,
  withSpendCap,
  type SpendCap,
  type BoxRepository,
  type EmbeddingBackfill,
  type AuditLog,
  type EntityRepository,
  type GraphRepository,
  type BrainInventory,
  type ImportRepository,
  type NotImportedRepository,
  type SourceMoveRepository,
  type ExportRepository,
  type RestoreRepository,
  type VerificationRepository,
  type ChunkKind,
  type RelationshipReview,
  type Sensitivity,
  CHUNK_EDGE_PROMPT_VERSION,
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
import { mediaBlobStoreOf } from './adapters/media-blob-store';
import { mcpRequestHandlerOf } from './adapters/mcp/handler';
import { chunkEdgeModelsOf, clientEdgePromptFactoryOf, edgeExtractionIdentityOf } from './adapters/edge-extraction-adapter';
import { serverRecordDigest } from './adapters/record-digest';
import { serverStoresOf } from './adapters/server-stores';
import { grantStoreOf } from './adapters/grant-store';
import { brainRecoveryEventsOf } from './adapters/brain-recovery-events';
import { bindingLimiterOf } from './adapters/rate-limiter-adapter';
import { brainRouterOf, preparationRequesterOf } from './adapters/object-stubs-adapter';
import { containerPreparationPort } from './adapters/media-preparation-adapter';
import { oauthServerOf } from './adapters/oauth-adapter';
import { serveRequest } from './application';
import type { ServerPorts } from './server-ports';
import { systemStopwatch } from './adapters/stopwatch-adapter';
import type { MediaPreparationPort } from './media-preparation-port';
import { systemSourceVerifierOf, verifierSpendProviderOf } from './adapters/source-verifier-adapter';
import { storedOwnerLanguageOf } from './adapters/owner-language-adapter';
import { storedOwnerEdgeCeilingOf } from './adapters/owner-edge-ceiling-adapter';
import { storedJudgmentPolicyMemoryOf } from './adapters/judgment-policy-memory-adapter';
import { storedOwnerIgnoredChunkKindsOf } from './adapters/owner-ignored-chunk-kinds-adapter';
import { storedOwnerTimeZoneOf } from './adapters/owner-time-zone-adapter';
import { storedOwnerRelationshipReviewOf } from './adapters/owner-relationship-review-adapter';
import { systemPause } from './adapters/pause-adapter';
import { verifierKeyOf } from './verifier-key';
import { RateLimiterUnavailableError, ownerLanguageOf } from '@akasha/core';
import { DirectoryUnavailableError } from './directory';
import { DurableBrainStore } from './adapters/durable-brain-store';
export { DurableBrainStore } from './adapters/durable-brain-store';
import { BrainCore } from './brain-core';
import type { BrainDependencies } from './brain-dependencies';
import { createDurableDatabase } from './adapters/durable-sql-database';
import { HttpStatus } from './enums';
import { DurableMediaPreparationContainer } from './adapters/durable-media-preparation-container';
import { MediaPreparationCore, type MediaPreparationCoreInput } from './media-preparation-core';
import { systemRandom } from './adapters/random-adapter';
import { systemTimingSafeComparer } from './adapters/timing-safe-comparer-adapter';
import { textResponse, withHardenedHeaders } from './responses';
import { embedderOf } from './adapters/embedder-adapter';
import { systemPasskeyLibraryOf } from './adapters/passkey-library-adapter';
import { extractorOf } from './adapters/extractor-adapter';
import { MEDIA_VISION_PROMPT } from '@akasha/core';
import {
  OWNER_EDGE_CEILING_KEY,
  OWNER_IGNORED_CHUNK_KINDS_KEY,
  OWNER_RELATIONSHIP_REVIEW_KEY,
  SQL_ERROR_CAUSE_ENABLED_VALUE,
} from './constants';

export { plainTextExtractor, extractorOf } from './adapters/extractor-adapter';
export { embedderOf } from './adapters/embedder-adapter';
export { edgeExtractionIdentityOf } from './adapters/edge-extraction-adapter';

const DIRECTORY_UNAVAILABLE_TEXT = 'Service is temporarily unavailable';

export function preparationPortOf({ env }: { env: Cloudflare.Env }): MediaPreparationPort | null {
  const namespace = env.MEDIA_PREPARER;
  if (namespace === undefined) return null;
  return containerPreparationPort({ requester: preparationRequesterOf({ namespace }) });
}

export function serverPortsOf({ env }: { env: Cloudflare.Env }): ServerPorts {
  const configuration = serverEnvironmentOf({ env }).configuration();
  return {
    stores: serverStoresOf({ env }),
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
  const sourceVerifier = withSpendCap({
    verifier: systemSourceVerifierOf({
      key: verifierKeyOf({ value: environment.verifierApiKey() }),
      urlOf: () => environment.verifierSystemUrl(),
      clock: systemClock,
      pause: systemPause,
      recordPaidCall: paidCallRecorderOf({ ledger, provider: verifierSpendProviderOf(), clock: systemClock, ownerTimeZone }),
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
    sourceEmbedder: withEmbeddingSpendCap({ embedder: embedderOf({ ai: env.AI }), spend: embeddingSpend }),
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
    mediaAlarm: {
      extractor: extractorOf({
        ai: env.AI,
        pause: systemPause,
        ownerLanguage: storedOwnerLanguageOf({ storage, languageOf: ownerLanguageOf }),
        visionPrompt: MEDIA_VISION_PROMPT,
      }),
      port: preparationPortOf({ env }),
    },
    preparesMedia: env.MEDIA_PREPARER !== undefined,
    edgeJobIdentity: edgeExtractionIdentityOf(),
    clientEdgePromptOf: clientEdgePromptFactoryOf(),
    edgeDailySpendCapUsd: environment.edgeDailySpendCapUsd(),
    edgeTotalSpendCapUsd: environment.edgeTotalSpendCapUsd(),
    chunkEdgeModels: chunkEdgeModelsOf({ env }),
    chunkJudgmentRepository: sqlChunkJudgmentRepository({ database }),
    judgmentPolicyMemory: storedJudgmentPolicyMemoryOf({ storage }),
    spendLedger: ledger,
    ownerTimeZone,
    ownerEdgeCeiling,
    storeOwnerEdgeCeiling: ({ ceiling }) => storeOwnerEdgeCeiling({ storage, ceiling }),
    ownerRelationshipReview,
    storeOwnerRelationshipReview: ({ mode }) => storeOwnerRelationshipReview({ storage, mode }),
    ownerIgnoredChunkKinds,
    storeOwnerIgnoredChunkKinds: ({ ignoredKinds }) => storeOwnerIgnoredChunkKinds({ storage, ignoredKinds }),
    mediaBlobStoreOf: ({ ownerId }) => mediaBlobStoreOf({ env, ownerId }),
    handoffAttachmentBlobStoreOf: ({ ownerId }) => handoffAttachmentBlobStoreOf({ env, ownerId }),
    mcpRequestHandlerOf,
  };
}

export class BrainStore extends DurableBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    const exposeSqlErrorCause = sqlErrorCauseExposedOf({ env });
    super(state, env, {
      exposeSqlErrorCause,
      brainOf: ({ runtime, database }) =>
        new BrainCore({ runtime, database, dependencies: brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause }) }),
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
      executionContext,
      clock: systemClock,
      random: systemRandom(),
      timingSafeComparer: systemTimingSafeComparer(),
      digest: serverRecordDigest,
      oauthServerOf: (input) => oauthServerOf({ env, ...input }),
    }).catch((error: unknown) => {
      if (error instanceof DirectoryUnavailableError)
        return textResponse({ text: DIRECTORY_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
      if (error instanceof RateLimiterUnavailableError)
        return textResponse({ text: DIRECTORY_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
      throw error;
    });
    return withHardenedHeaders({ response });
  },
};

type OwnerStorageWriter = { put: (key: string, value: unknown) => Promise<void> };

async function storeOwnerEdgeCeiling({ storage, ceiling }: { storage: OwnerStorageWriter; ceiling: Sensitivity }): Promise<void> {
  await storage.put(OWNER_EDGE_CEILING_KEY, ceiling);
}

async function storeOwnerIgnoredChunkKinds({
  storage,
  ignoredKinds,
}: {
  storage: OwnerStorageWriter;
  ignoredKinds: ChunkKind[];
}): Promise<void> {
  await storage.put(OWNER_IGNORED_CHUNK_KINDS_KEY, ignoredKinds);
}

async function storeOwnerRelationshipReview({ storage, mode }: { storage: OwnerStorageWriter; mode: RelationshipReview }): Promise<void> {
  await storage.put(OWNER_RELATIONSHIP_REVIEW_KEY, mode);
}
