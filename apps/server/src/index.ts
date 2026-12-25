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
import {
  OPENROUTER_EDGE_MODEL,
  clientEdgeExtractionPromptOf,
  openRouterChunkEdgeExtractorOf,
  openRouterChunkKindJudgeOf,
} from '@akasha/edge-extractor-openrouter';
import { serverConfigurationOf } from './adapters/environment';
import { serverStoresOf } from './composition/server-stores';
import { kvGrantStore } from './adapters/grant-store';
import { d1BrainRecoveryEventsOf } from './adapters/d1-brain-recovery-events';
import { bindingLimiterOf } from './adapters/rate-limiter-adapter';
import { brainRouterOf, preparationRequesterOf } from './adapters/durable-object-stubs-adapter';
import { containerPreparationPort } from './adapters/media-preparation-adapter';
import { oauthServerOf } from './adapters/oauth-adapter';
import { serveRequest } from './application';
import type { ServerPorts } from './server-ports';
import { systemStopwatch } from './adapters/stopwatch-adapter';
import type { MediaPreparationPort } from './media-preparation-port';
import { systemTypeSafeTransportOf, typeSafeJevVerifier } from './adapters/typesafe-jev-verifier-adapter';
import { storedOwnerLanguageOf } from './adapters/owner-language-adapter';
import { storedOwnerEdgeCeilingOf } from './adapters/owner-edge-ceiling-adapter';
import { storedJudgmentPolicyMemoryOf } from './adapters/judgment-policy-memory-adapter';
import { storedOwnerIgnoredChunkKindsOf } from './adapters/owner-ignored-chunk-kinds-adapter';
import { storedOwnerTimeZoneOf } from './adapters/owner-time-zone-adapter';
import { storedOwnerRelationshipReviewOf } from './adapters/owner-relationship-review-adapter';
import { systemPause } from './adapters/pause-adapter';
import { verifierKeyOf } from './verifier-key';
import { JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { BindingName, ConfigKey, requiredBindingOf, requiredConfigOf, spendCapUsdOf } from './configuration';
import { RateLimiterUnavailableError } from '@akasha/core';
import { DirectoryUnavailableError } from './directory';
import { BrainStore as CoreBrainStore } from './brain-store';
import type { BrainDependencies } from './brain-dependencies';
import { createDurableDatabase } from './adapters/durable-sql-database';
import { HttpStatus } from './enums';
import { MediaPreparationContainer as CoreMediaPreparationContainer } from './media-preparation-container';
import { systemRandom } from './adapters/random-adapter';
import { systemTimingSafeComparer } from './adapters/timing-safe-comparer-adapter';
import { textResponse, withHardenedHeaders } from './responses';
import { workersAiEmbedder } from './adapters/workers-ai-embedder-adapter';
import { workersAiExtractor } from './adapters/workers-ai-extractor-adapter';
import {
  OWNER_EDGE_CEILING_KEY,
  OWNER_IGNORED_CHUNK_KINDS_KEY,
  OWNER_RELATIONSHIP_REVIEW_KEY,
  SQL_ERROR_CAUSE_ENABLED_VALUE,
} from './constants';

export { plainTextExtractor, workersAiExtractor } from './adapters/workers-ai-extractor-adapter';
export { workersAiEmbedder } from './adapters/workers-ai-embedder-adapter';

const DIRECTORY_UNAVAILABLE_TEXT = 'Service is temporarily unavailable';

export function preparationPortOf({ env }: { env: Cloudflare.Env }): MediaPreparationPort | null {
  const namespace = env.MEDIA_PREPARER;
  if (namespace === undefined) return null;
  return containerPreparationPort({ requester: preparationRequesterOf({ namespace }) });
}

export function serverPortsOf({ env }: { env: Cloudflare.Env }): ServerPorts {
  const configuration = serverConfigurationOf({ env });
  return {
    stores: serverStoresOf({ env }),
    grants: kvGrantStore({ namespace: env.OAUTH_KV }),
    limiters: {
      authorize: bindingLimiterOf({ binding: env.AUTHORIZE_LIMITER }),
      invite: bindingLimiterOf({ binding: env.INVITE_LIMITER }),
      register: bindingLimiterOf({ binding: env.REGISTER_LIMITER }),
      token: bindingLimiterOf({ binding: env.TOKEN_LIMITER }),
      mcp: bindingLimiterOf({ binding: env.MCP_LIMITER }),
    },
    brainOf: brainRouterOf({ env }),
    recoveryEvents: d1BrainRecoveryEventsOf({ directory: requiredBindingOf({ name: BindingName.Directory, value: env.DIRECTORY }) }),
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
  const database = createDurableDatabase({ storage, exposeCause: exposeSqlErrorCause });
  const ledger = sqlSpendLedger({ database });
  const ownerTimeZone = storedOwnerTimeZoneOf({ storage });
  const ownerEdgeCeiling = storedOwnerEdgeCeilingOf({ storage });
  const ownerRelationshipReview = storedOwnerRelationshipReviewOf({ storage });
  const ownerIgnoredChunkKinds = storedOwnerIgnoredChunkKindsOf({ storage });
  const sourceVerifier = withSpendCap({
    verifier: typeSafeJevVerifier({
      key: verifierKeyOf({ value: env.TYPESAFE_API_KEY }),
      transportOf: () =>
        systemTypeSafeTransportOf({
          clock: systemClock,
          url: requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: env.JEV_SYSTEM_ONE_URL }),
        }),
      pause: systemPause,
      recordPaidCall: paidCallRecorderOf({ ledger, provider: JEV_SPEND_PROVIDER, clock: systemClock, ownerTimeZone }),
    }),
    spend: {
      ledger,
      provider: JEV_SPEND_PROVIDER,
      capUsd: spendCapUsdOf({ key: ConfigKey.JevDailySpendCapUsd, value: env.JEV_DAILY_SPEND_CAP_USD }),
      clock: systemClock,
      ownerTimeZone,
    },
  });
  const embeddingSpend: SpendCap = {
    ledger,
    provider: EMBEDDING_SPEND_PROVIDER,
    capUsd: spendCapUsdOf({ key: ConfigKey.EmbeddingDailySpendCapUsd, value: env.EMBEDDING_DAILY_SPEND_CAP_USD }),
    clock: systemClock,
    ownerTimeZone,
  };
  return {
    clock: systemClock,
    exposeSqlErrorCause,
    random: systemRandom(),
    pause: systemPause,
    sourceVerifier,
    sourceEmbedder: withEmbeddingSpendCap({ embedder: workersAiEmbedder({ ai: env.AI }), spend: embeddingSpend }),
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
      extractor: workersAiExtractor({ ai: env.AI, pause: systemPause, ownerLanguage: storedOwnerLanguageOf({ storage }) }),
      port: preparationPortOf({ env }),
    },
    preparesMedia: env.MEDIA_PREPARER !== undefined,
    edgeJobIdentity: { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_EDGE_PROMPT_VERSION },
    clientEdgePromptOf: clientEdgeExtractionPromptOf,
    edgeDailySpendCapUsd: spendCapUsdOf({ key: ConfigKey.EdgeDailySpendCapUsd, value: env.EDGE_DAILY_SPEND_CAP_USD }),
    edgeTotalSpendCapUsd: spendCapUsdOf({ key: ConfigKey.EdgeTotalSpendCapUsd, value: env.EDGE_TOTAL_SPEND_CAP_USD }),
    chunkEdgeModels:
      env.OPENROUTER_API_KEY === undefined
        ? null
        : {
            extractor: openRouterChunkEdgeExtractorOf({
              apiKey: env.OPENROUTER_API_KEY,
              baseUrl: serverConfigurationOf({ env }).modelGatewayBaseUrl,
            }),
            judge: openRouterChunkKindJudgeOf({
              apiKey: env.OPENROUTER_API_KEY,
              baseUrl: serverConfigurationOf({ env }).modelGatewayBaseUrl,
            }),
          },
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
  };
}

export class BrainStore extends CoreBrainStore {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env, brainDependenciesOf({ storage: state.storage, env, exposeSqlErrorCause: sqlErrorCauseExposedOf({ env }) }));
  }
}

export class MediaPreparationDurableContainer extends CoreMediaPreparationContainer {
  protected readonly pause = systemPause;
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
