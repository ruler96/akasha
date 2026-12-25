import {
  CHUNK_EDGE_PROMPT_VERSION,
  EDGE_JOB_RESERVATION_USD,
  AgentRole,
  type Clock,
  type Random,
  invalidateChunkCache,
  createSourceVectorCache,
  type BoxRepository,
  backfillSourceVectorsUnlessCapped,
  nextSourceRetryAt,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  BackfillStatus,
  type BackfillOutcome,
  type BoxRecord,
  type Embedder,
  EMBEDDING_SPEND_PROVIDER,
  type Pause,
  type SourceVectorCache,
  type SqlDatabase,
  type ChunkKind,
  type Sensitivity,
  type UserLocale,
  ownerLanguageOf,
  type VerificationLanguage,
  type RelationshipReview,
} from '@akasha/core';
import type { AccountCapabilityPort, ConnectionCapabilityPort } from './capabilities';
import type { VerificationFlight } from './context';
import type { BrainDependencies, MediaAlarmDependencies } from './brain-dependencies';
import { edgeWriterOf } from './edge-entity-writer';
import { runChunkEdgeSlice, type EdgeWriter } from './chunk-edge-runner';
import { edgeSourceReaderOf } from './edge-source-reader';
import {
  EXTENSION_ORIGIN_REFUSED_TEXT,
  MEDIA_OWNER_ID_KEY,
  OWNER_LOCALE_KEY,
  OWNER_EDGE_CEILING_KEY,
  OWNER_RELATIONSHIP_REVIEW_KEY,
  OWNER_IGNORED_CHUNK_KINDS_KEY,
  OWNER_TIME_ZONE_KEY,
  RESOURCE_ROUTE,
  SOURCE_BACKFILL_RETRY_MILLISECONDS,
  BRAIN_RESTART_REASON,
} from './constants';
import { HttpHeader, HttpStatus } from './enums';
import { textResponse } from './responses';
import { mediaVerifierOf } from './media-verifier';
import { readMediaOf, runExtractionSlice, type MediaVerifier } from './media-extraction-runner';
import { readMediaRangeOf, writeMediaOf } from './media-preparation-runner';
import { cappedResponseOf } from './brain-response';
import { isExtensionOriginOf } from './configuration';
import { registerToolsOf } from './tools-server';
import { instantOf } from './time';

export type BrainGrant = { role: AgentRole; clientId: string; allowedBoxes: string[] | null; isSetupNeeded: boolean };

type BrainStorage = {
  getCurrentBookmark(): Promise<string>;
  onNextSessionRestoreBookmark(bookmark: string): Promise<unknown>;
  deleteAlarm(): Promise<void>;
  deleteAll(): Promise<void>;
  get<Value>(key: string): Promise<Value | undefined>;
  put<Value>(key: string, value: Value): Promise<void>;
  setAlarm(scheduledTimeMilliseconds: number): Promise<void>;
};

export type BrainRuntime = {
  storage: BrainStorage;
  abort(reason: string): void;
  applySchema(): Promise<void>;
};

function earliestWakeOf({ wakes }: { wakes: (string | null)[] }): string | null {
  return wakes.reduce<string | null>((earliest, wake) => {
    if (wake === null) return earliest;
    if (earliest === null) return wake;
    return Date.parse(wake) < Date.parse(earliest) ? wake : earliest;
  }, null);
}

function nextAlarmWakeOf({
  isBackfillFull,
  retryAtMilliseconds,
  extractionWake,
  nowIso,
}: {
  isBackfillFull: boolean;
  retryAtMilliseconds: number | null;
  extractionWake: string | null;
  nowIso: string;
}): string | null {
  if (isBackfillFull) return nowIso;
  const retryWake = retryAtMilliseconds === null ? null : new Date(retryAtMilliseconds).toISOString();
  return earliestWakeOf({ wakes: [extractionWake, retryWake] });
}

export type BrainPort = Pick<
  BrainCore,
  | 'reachableSlugs'
  | 'bookmark'
  | 'armRestore'
  | 'restart'
  | 'deleteAll'
  | 'countSources'
  | 'mediaSha256s'
  | 'registerMedia'
  | 'scheduleMediaExtraction'
  | 'runMediaExtractionSlice'
  | 'runEdgeExtractionSlice'
  | 'scheduleSourceVectors'
  | 'alarm'
  | 'serveMcp'
>;

export class BrainCore {
  private readonly verificationFlight: VerificationFlight = { isRunning: false };
  private readonly sourceVectorCache: SourceVectorCache = createSourceVectorCache();
  private readonly runtime: BrainRuntime;
  private readonly database: SqlDatabase;
  private readonly dependencies: BrainDependencies;

  constructor({ runtime, database, dependencies }: { runtime: BrainRuntime; database: SqlDatabase; dependencies: BrainDependencies }) {
    this.runtime = runtime;
    this.database = database;
    this.dependencies = dependencies;
  }

  async reachableSlugs({ role, slugs }: { role: AgentRole; slugs: string[] }): Promise<string[]> {
    const boxes = await this.dependencies.boxRepository.visibleBoxes({ scope: { role, allowedBoxes: slugs } });
    return boxes.map((box) => box.slug);
  }

  async bookmark(): Promise<string> {
    return this.runtime.storage.getCurrentBookmark();
  }

  async armRestore({ bookmark }: { bookmark: string }): Promise<void> {
    await this.runtime.storage.onNextSessionRestoreBookmark(bookmark);
  }

  async restart(): Promise<void> {
    this.runtime.abort(BRAIN_RESTART_REASON);
  }

  async deleteAll(): Promise<void> {
    await this.runtime.storage.deleteAlarm();
    await this.runtime.storage.deleteAll();
    this.sourceVectorCache.queryVectors.clear();
    invalidateChunkCache({ cache: this.sourceVectorCache });
    await this.runtime.applySchema();
  }

  async countSources(): Promise<number> {
    return this.dependencies.brainInventory.sourceCount();
  }

  async mediaSha256s(): Promise<string[]> {
    return this.dependencies.brainInventory.mediaSha256s();
  }

  async registerMedia({ sha256, mime, size }: { sha256: string; mime: string; size: number }): Promise<void> {
    await this.dependencies.unitOfWork.commit({
      operations: [
        this.dependencies.intakeRepository.registerMediaOperation({
          sha256,
          mime: mime.toLowerCase(),
          size,
          at: instantOf({ clock: this.dependencies.clock }),
        }),
      ],
    });
  }

  async scheduleMediaExtraction({ ownerId }: { ownerId: string }): Promise<void> {
    await this.runtime.storage.put(MEDIA_OWNER_ID_KEY, ownerId);
    await this.runtime.storage.setAlarm(this.dependencies.clock.now());
  }

  async runMediaExtractionSlice({
    extractor,
    verify,
    port,
    random,
    clock,
  }: MediaAlarmDependencies & { verify: MediaVerifier; random: Random; clock: Clock }): Promise<string | null> {
    const ownerId = await this.runtime.storage.get<string>(MEDIA_OWNER_ID_KEY);
    if (ownerId === undefined) return null;
    const blobs = this.dependencies.mediaBlobStoreOf({ ownerId });
    return runExtractionSlice({
      clock,
      random,
      digest: this.dependencies.digest,
      ownerTimeZone: this.dependencies.ownerTimeZone,
      repositories: {
        auditLog: this.dependencies.auditLog,
        edgeJobs: this.dependencies.edgeJobRepository,
        edgeJobIdentity: this.dependencies.edgeJobIdentity,
        intakeRepository: this.dependencies.intakeRepository,
        mediaJobRepository: this.dependencies.mediaJobRepository,
        mediaPreparationRepository: this.dependencies.mediaPreparationRepository,
        splitRepository: this.dependencies.splitRepository,
        unitOfWork: this.dependencies.unitOfWork,
        verificationRepository: this.dependencies.verificationRepository,
      },
      extractor,
      readMedia: readMediaOf({ blobs }),
      verify,
      writeMedia: writeMediaOf({ blobs }),
      preparation:
        port === null
          ? null
          : {
              port,
              ownerId,
              readRange: readMediaRangeOf({ blobs }),
              writeMedia: writeMediaOf({ blobs }),
              digest: this.dependencies.digest,
            },
    });
  }

  async runEdgeExtractionSlice({ language }: { language: VerificationLanguage }): Promise<string | null> {
    const {
      chunkEdgeModels,
      chunkJudgmentRepository,
      judgmentPolicyMemory,
      ownerIgnoredChunkKinds,
      sourceEmbedder,
      spendLedger,
      clock,
      random,
      pause,
      ownerTimeZone,
      ownerEdgeCeiling,
      ownerRelationshipReview,
    } = this.dependencies;
    if (chunkEdgeModels === null) return null;
    return runChunkEdgeSlice({
      language,
      jobReservationUsd: EDGE_JOB_RESERVATION_USD,
      dailySpendLimitUsd: this.dependencies.edgeDailySpendCapUsd,
      totalSpendLimitUsd: this.dependencies.edgeTotalSpendCapUsd,
      judge: chunkEdgeModels.judge,
      judgeIdentity: chunkEdgeModels.judge.identity,
      extractionIdentity: chunkEdgeModels.extractor.identity,
      edgeJobs: this.dependencies.edgeJobRepository,
      ownerTimeZone,
      ownerEdgeCeiling,
      extractor: chunkEdgeModels.extractor,
      judgments: chunkJudgmentRepository,
      unitOfWork: this.dependencies.unitOfWork,
      ownerIgnoredChunkKinds,
      judgmentPolicy: judgmentPolicyMemory,
      windowSha256Of: ({ text }) => this.dependencies.digest.digestOf({ text }),
      sources: edgeSourceReaderOf({ intakeRepository: this.dependencies.intakeRepository }),
      writer: this.edgeWriterFor({
        originModel: chunkEdgeModels.extractor.identity.model,
        promptVersion: chunkEdgeModels.extractor.identity.promptVersion,
      }),
      spendLedger,
      clock,
      random,
      digest: this.dependencies.digest,
      pause,
    });
  }

  private edgeWriterFor({ originModel, promptVersion }: { originModel: string; promptVersion: string }): EdgeWriter {
    return edgeWriterOf({
      ownerTimeZone: this.dependencies.ownerTimeZone,
      relationshipReview: this.dependencies.ownerRelationshipReview,
      auditLog: this.dependencies.auditLog,
      graphRepository: this.dependencies.graphRepository,
      edgeOriginRepository: this.dependencies.edgeOriginRepository,
      sources: this.dependencies.edgeSourceCatalog,
      entities: this.dependencies.entityRepository,
      unifiedEntities: this.dependencies.unifiedEntityRepository,
      embedder: this.dependencies.sourceEmbedder,
      clock: this.dependencies.clock,
      originModel,
      promptVersion,
    });
  }

  async scheduleSourceVectors(): Promise<void> {
    await this.runtime.storage.setAlarm(this.dependencies.clock.now());
  }

  private async embedSourceVectorsOrNull(): Promise<BackfillOutcome | null> {
    return backfillSourceVectorsUnlessCapped({
      embeddings: this.dependencies.embeddingBackfill,
      embedder: this.dependencies.sourceEmbedder,
      clock: this.dependencies.clock,
      pause: this.dependencies.pause,
      ownerTimeZone: this.dependencies.ownerTimeZone,
    }).then(
      (outcome) => outcome,
      () => null,
    );
  }

  private async retryAtMillisecondsOf({ outcome }: { outcome: BackfillOutcome | null }): Promise<number | null> {
    if (outcome === null) return this.dependencies.clock.now() + SOURCE_BACKFILL_RETRY_MILLISECONDS;
    if (outcome.status === BackfillStatus.Deferred) return outcome.resumeAtMilliseconds;
    return nextSourceRetryAt({ embeddings: this.dependencies.embeddingBackfill });
  }

  async alarm(): Promise<void> {
    const outcome = await this.embedSourceVectorsOrNull();
    const ownerLocale = await this.runtime.storage.get<string>(OWNER_LOCALE_KEY);
    const mediaAlarm = this.dependencies.mediaAlarm;
    const ownerLanguage = ownerLocale === undefined ? null : ownerLanguageOf({ locale: ownerLocale });
    const nextWake =
      mediaAlarm === null || ownerLanguage === null
        ? null
        : await this.runMediaExtractionSlice({
            ...mediaAlarm,
            verify: mediaVerifierOf({ verifier: this.dependencies.sourceVerifier, language: ownerLanguage.verification }),
            random: this.dependencies.random,
            clock: this.dependencies.clock,
          });
    const edgeWake = ownerLanguage === null ? null : await this.runEdgeExtractionSlice({ language: ownerLanguage.verification });
    invalidateChunkCache({ cache: this.sourceVectorCache });
    const retryAtMilliseconds = await this.retryAtMillisecondsOf({ outcome });
    const wake = nextAlarmWakeOf({
      isBackfillFull:
        outcome !== null && outcome.status === BackfillStatus.Embedded && outcome.embeddedCount === SOURCE_BACKFILL_SOURCES_PER_ALARM,
      retryAtMilliseconds,
      extractionWake: earliestWakeOf({ wakes: [nextWake, edgeWake] }),
      nowIso: instantOf({ clock: this.dependencies.clock }),
    });
    if (wake === null) return;
    await this.runtime.storage.setAlarm(Date.parse(wake));
  }

  async serveMcp({
    request,
    grant,
    account,
    connection,
    ownerId,
    userLocale,
    edgeCeiling,
    relationshipReview,
    ignoredChunkKinds,
  }: {
    request: Request;
    grant: BrainGrant;
    account: AccountCapabilityPort | null;
    connection: ConnectionCapabilityPort;
    ownerId: string;
    userLocale: UserLocale;
    edgeCeiling: Sensitivity;
    relationshipReview: RelationshipReview;
    ignoredChunkKinds: ChunkKind[];
  }): Promise<Response> {
    if (isExtensionOriginOf({ origin: request.headers.get(HttpHeader.Origin) })) {
      return textResponse({ text: EXTENSION_ORIGIN_REFUSED_TEXT, status: HttpStatus.Forbidden });
    }
    await this.runtime.storage.put(OWNER_LOCALE_KEY, userLocale.locale);
    await this.runtime.storage.put(OWNER_TIME_ZONE_KEY, userLocale.timeZone);
    await this.runtime.storage.put(OWNER_EDGE_CEILING_KEY, edgeCeiling);
    await this.runtime.storage.put(OWNER_RELATIONSHIP_REVIEW_KEY, relationshipReview);
    await this.runtime.storage.put(OWNER_IGNORED_CHUNK_KINDS_KEY, ignoredChunkKinds);
    const handleMcpRequest = this.dependencies.mcpRequestHandlerOf({
      register: (ports) =>
        registerToolsOf({
          ports,
          context: {
            scope: { role: grant.role, allowedBoxes: grant.allowedBoxes },
            ownerTimeZone: this.dependencies.ownerTimeZone,
            ownerEdgeCeiling: this.dependencies.ownerEdgeCeiling,
            storeOwnerEdgeCeiling: this.dependencies.storeOwnerEdgeCeiling,
            storeOwnerRelationshipReview: this.dependencies.storeOwnerRelationshipReview,
            ownerRelationshipReview: this.dependencies.ownerRelationshipReview,
            ownerIgnoredChunkKinds: this.dependencies.ownerIgnoredChunkKinds,
            chunkJudgments: this.dependencies.chunkJudgmentRepository,
            edgeSourceReader: edgeSourceReaderOf({ intakeRepository: this.dependencies.intakeRepository }),
            edgeWriterFor: ({ originModel }) => this.edgeWriterFor({ originModel, promptVersion: CHUNK_EDGE_PROMPT_VERSION }),
            clientEdgePromptOf: this.dependencies.clientEdgePromptOf,
            storeOwnerIgnoredChunkKinds: this.dependencies.storeOwnerIgnoredChunkKinds,
            clientId: grant.clientId,
            digest: this.dependencies.digest,
            database: this.database,
            boxRepository: this.dependencies.boxRepository,
            intakeRepository: this.dependencies.intakeRepository,
            edgeJobs: this.dependencies.edgeJobRepository,
            edgeJobIdentity: this.dependencies.edgeJobIdentity,
            edgeSources: this.dependencies.edgeSourceCatalog,
            entityRepository: this.dependencies.entityRepository,
            unifiedEntityRepository: this.dependencies.unifiedEntityRepository,
            graphRepository: this.dependencies.graphRepository,
            edgeOriginRepository: this.dependencies.edgeOriginRepository,
            sourceVerifier: this.dependencies.sourceVerifier,
            ownerLanguage: ownerLanguageOf({ locale: userLocale.locale }),
            connection,
            verificationFlight: this.verificationFlight,
            scheduleMediaExtraction: () => this.scheduleMediaExtraction({ ownerId }),
            preparesMedia: this.dependencies.preparesMedia,
            embedder: this.dependencies.sourceEmbedder,
            embeddingSpend: this.dependencies.embeddingSpend,
            intakeDuplicates: this.dependencies.intakeDuplicates,
            handoffRepository: this.dependencies.handoffRepository,
            handoffAttachmentRepository: this.dependencies.handoffAttachmentRepository,
            handoffAttachmentBlobs: this.dependencies.handoffAttachmentBlobStoreOf({ ownerId }),
            harnessReadModel: this.dependencies.harnessReadModel,
            auditLog: this.dependencies.auditLog,
            unitOfWork: this.dependencies.unitOfWork,
            roleReadModel: this.dependencies.roleReadModel,
            graphReadModel: this.dependencies.graphReadModel,
            lexicalIndex: this.dependencies.lexicalIndex,
            vectorIndex: this.dependencies.vectorIndex,
            embeddingBackfill: this.dependencies.embeddingBackfill,
            stopwatch: this.dependencies.stopwatch,
            notImportedRepository: this.dependencies.notImportedRepository,
            importRepository: this.dependencies.importRepository,
            verificationRepository: this.dependencies.verificationRepository,
            sourceMoveRepository: this.dependencies.sourceMoveRepository,
            mediaJobRepository: this.dependencies.mediaJobRepository,
            crossBoxCountRepository: this.dependencies.crossBoxCountRepository,
            mediaPreparationRepository: this.dependencies.mediaPreparationRepository,
            splitRepository: this.dependencies.splitRepository,
            exportRepository: this.dependencies.exportRepository,
            restoreRepository: this.dependencies.restoreRepository,
            vectorCache: this.sourceVectorCache,
            pause: this.dependencies.pause,
            scheduleSourceVectors: () => this.scheduleSourceVectors(),
            isEdgeExtractorConfigured: this.dependencies.chunkEdgeModels !== null,
            edgeTotalSpendCapUsd: this.dependencies.edgeTotalSpendCapUsd,
            spendLedger: this.dependencies.spendLedger,
            random: this.dependencies.random,
            clock: this.dependencies.clock,
            userLocale,
          },
          account,
          isSetupNeeded: grant.isSetupNeeded,
        }),
      route: RESOURCE_ROUTE,
    });
    return cappedResponseOf({ response: await handleMcpRequest(request) });
  }
}
