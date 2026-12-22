import {
  AgentRole,
  paidCallRecorderOf,
  registerMediaStatement,
  systemClock,
  type Clock,
  type Random,
  visibleBoxesStatement,
  withSpendCap,
  type BoxRecord,
  type Verifier,
  type MediaTextExtractor,
  type AuditLog,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type EntityRepository,
  type GraphRepository,
  type HandoffRepository,
  type HarnessReadModel,
  type IntakeDuplicates,
  type ImportRepository,
  type NotImportedRepository,
  type MediaJobRepository,
  type MediaPreparationRepository,
  type SplitRepository,
  type SourceMoveRepository,
  type ExportRepository,
  type RestoreRepository,
  type IntakeRepository,
  type VerificationRepository,
  type UnitOfWork,
  type SpendCap,
  type SpendLedger,
  withEmbeddingSpendCap,
  type BackfillOutcome,
  BackfillStatus,
  backfillSourceVectorsUnlessCapped,
  nextSourceRetryAt,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  invalidateChunkCache,
  createSourceVectorCache,
  systemRandom,
  type SourceVectorCache,
  type Embedder,
  type EdgeExtractor,
  EMBEDDING_SPEND_PROVIDER,
  type Pause,
} from '@akasha/core';
import { createMcpHandler } from 'agents/mcp/server';
import { DurableObject } from 'cloudflare:workers';
import type { AccountCapability } from './account-capability';
import type { ConnectionCapability } from './connection-capability';
import type { VerificationFlight } from './context';
import { preparationStubOf } from './brain-routing';
import { BRAIN_MIGRATIONS, applyBrainSchema } from './brain-schema';
import { workersAiEmbedder } from './source-embedder';
import { openRouterBaseUrlOf } from './config';
import { OPENROUTER_EDGE_MODEL, openRouterEdgeExtractorOf } from '@akasha/edge-extractor-openrouter';
import { edgeWriterOf } from './edge-entity-writer';
import { runEdgeSlice } from './edge-extraction-runner';
import { edgeSourceReaderOf } from './edge-source-reader';
import { EXTENSION_ORIGIN_REFUSED_TEXT, MEDIA_OWNER_ID_KEY, RESOURCE_ROUTE, SOURCE_BACKFILL_RETRY_MILLISECONDS } from './constants';
import { HttpHeader, HttpStatus } from './enums';
import { textResponse } from './responses';
import { createDurableDatabase } from './durable-sql-database';
import { r2MediaBlobStoreOf } from './media-blob-store';
import { readMediaOf, runExtractionSlice, type MediaVerifier } from './media-extraction-runner';
import type { MediaPreparationPort } from './media-preparation-port';
import { readMediaRangeOf, writeMediaOf } from './media-preparation-runner';
import { cappedResponseOf } from './brain-response';
import { workersAiExtractor } from './media-extractors';
import { jevLanguageOf } from './jev-language';
import { mediaVerifierOf } from './media-jev-verifier';
import { ConfigKey, isExtensionOriginOf, requiredConfigOf, spendCapUsdOf } from './configuration';
import { createToolsServer } from './server';
import { nowInstant } from './time';

export type BrainGrant = { role: AgentRole; clientId: string; allowedBoxes: string[] | null; isSetupNeeded: boolean };

const COUNT_ROW_MISSING_MESSAGE = 'Brain count returned no row';

export type MediaAlarmDependencies = { extractor: MediaTextExtractor; port: MediaPreparationPort | null };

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

export abstract class BrainStore extends DurableObject<Cloudflare.Env> {
  private readonly verificationFlight: VerificationFlight = { isRunning: false };
  private readonly sourceVectorCache: SourceVectorCache = createSourceVectorCache();

  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);
    state.blockConcurrencyWhile(async () => applyBrainSchema({ storage: state.storage, migrations: BRAIN_MIGRATIONS }));
  }

  async reachableSlugs({ role, slugs }: { role: AgentRole; slugs: string[] }): Promise<string[]> {
    const database = createDurableDatabase({ storage: this.ctx.storage });
    const boxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope: { role, allowedBoxes: slugs } }));
    return boxes.map((box) => box.slug);
  }

  async deleteAll(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.sourceVectorCache.queryVectors.clear();
    invalidateChunkCache({ cache: this.sourceVectorCache });
    await applyBrainSchema({ storage: this.ctx.storage, migrations: BRAIN_MIGRATIONS });
  }

  async countSources(): Promise<number> {
    const row = await createDurableDatabase({ storage: this.ctx.storage }).first<{ count: number }>({
      sql: 'SELECT COUNT(*) AS count FROM sources',
      params: [],
    });
    if (row === null) throw new Error(COUNT_ROW_MISSING_MESSAGE);
    return row.count;
  }

  async mediaSha256s(): Promise<string[]> {
    const rows = await createDurableDatabase({ storage: this.ctx.storage }).all<{ sha256: string }>({
      sql: 'SELECT sha256 FROM media',
      params: [],
    });
    return rows.map((row) => row.sha256);
  }

  async registerMedia({ sha256, mime, size }: { sha256: string; mime: string; size: number }): Promise<void> {
    await createDurableDatabase({ storage: this.ctx.storage }).run(
      registerMediaStatement({ sha256, mime: mime.toLowerCase(), size, at: nowInstant() }),
    );
  }

  async scheduleMediaExtraction({ ownerId }: { ownerId: string }): Promise<void> {
    await this.ctx.storage.put(MEDIA_OWNER_ID_KEY, ownerId);
    await this.ctx.storage.setAlarm(systemClock.now());
  }

  async runMediaExtractionSlice({
    extractor,
    verify = this.jevVerifier(),
    port = this.preparationPort(),
    random,
    clock,
  }: {
    extractor: MediaTextExtractor;
    verify?: MediaVerifier;
    port?: MediaPreparationPort | null;
    random: Random;
    clock: Clock;
  }): Promise<string | null> {
    const ownerId = await this.ctx.storage.get<string>(MEDIA_OWNER_ID_KEY);
    if (ownerId === undefined) return null;
    const blobs = r2MediaBlobStoreOf({ env: this.env, ownerId });
    return runExtractionSlice({
      clock,
      random,
      repositories: {
        auditLog: this.auditLog(),
        intakeRepository: this.intakeRepository(),
        mediaJobRepository: this.mediaJobRepository(),
        mediaPreparationRepository: this.mediaPreparationRepository(),
        splitRepository: this.splitRepository(),
        unitOfWork: this.unitOfWork(),
        verificationRepository: this.verificationRepository(),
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
            },
    });
  }

  protected abstract preparationPort(): MediaPreparationPort | null;

  protected jevVerifier(): MediaVerifier {
    const language = jevLanguageOf({ value: this.env.JEV_LANGUAGE });
    return mediaVerifierOf({ verifier: this.ownerJevVerifier(), language });
  }

  protected abstract ownerJevVerifier(): Verifier;

  protected abstract pause(): Pause;

  protected edgeExtractor(): EdgeExtractor | null {
    const apiKey = this.env.OPENROUTER_API_KEY;
    if (apiKey === undefined) return null;
    return openRouterEdgeExtractorOf({ apiKey, baseUrl: openRouterBaseUrlOf({ env: this.env }) });
  }

  async runEdgeExtractionSlice(): Promise<string | null> {
    const extractor = this.edgeExtractor();
    if (extractor === null) return null;
    return runEdgeSlice({
      edgeJobs: this.edgeJobRepository(),
      extractor,
      sources: edgeSourceReaderOf({ intakeRepository: this.intakeRepository() }),
      writer: edgeWriterOf({
        unitOfWork: this.unitOfWork(),
        auditLog: this.auditLog(),
        graphRepository: this.graphRepository(),
        sources: this.edgeSourceCatalog(),
        entities: this.entityRepository(),
        embedder: this.sourceEmbedder(),
        clock: systemClock,
        originModel: OPENROUTER_EDGE_MODEL,
      }),
      spendLedger: this.ownerSpendLedger(),
      clock: systemClock,
      random: systemRandom,
      pause: this.pause(),
    });
  }

  protected mediaAlarmDependencies(): MediaAlarmDependencies | null {
    return { extractor: workersAiExtractor({ ai: this.env.AI, pause: this.pause() }), port: this.preparationPort() };
  }

  async scheduleSourceVectors(): Promise<void> {
    await this.ctx.storage.setAlarm(systemClock.now());
  }

  protected sourceEmbedder(): Embedder {
    return withEmbeddingSpendCap({ embedder: workersAiEmbedder({ ai: this.env.AI }), spend: this.embeddingSpend() });
  }

  protected embeddingSpend(): SpendCap {
    return {
      ledger: this.ownerSpendLedger(),
      provider: EMBEDDING_SPEND_PROVIDER,
      capUsd: spendCapUsdOf({ key: ConfigKey.EmbeddingDailySpendCapUsd, value: this.env.EMBEDDING_DAILY_SPEND_CAP_USD }),
      clock: systemClock,
    };
  }

  protected abstract ownerSpendLedger(): SpendLedger;

  protected abstract intakeDuplicates(): IntakeDuplicates;

  protected abstract notImportedRepository(): NotImportedRepository;

  protected abstract importRepository(): ImportRepository;

  protected abstract verificationRepository(): VerificationRepository;

  protected abstract intakeRepository(): IntakeRepository;

  protected abstract sourceMoveRepository(): SourceMoveRepository;
  protected abstract mediaJobRepository(): MediaJobRepository;

  protected abstract mediaPreparationRepository(): MediaPreparationRepository;

  protected abstract splitRepository(): SplitRepository;

  protected abstract exportRepository(): ExportRepository;

  protected abstract restoreRepository(): RestoreRepository;
  protected abstract handoffRepository(): HandoffRepository;

  protected abstract edgeJobRepository(): EdgeJobRepository;

  protected abstract edgeSourceCatalog(): EdgeSourceCatalog;
  protected abstract entityRepository(): EntityRepository;

  protected abstract graphRepository(): GraphRepository;

  protected abstract harnessReadModel(): HarnessReadModel;

  protected abstract auditLog(): AuditLog;

  protected abstract unitOfWork(): UnitOfWork;

  private async embedSourceVectorsOrNull(): Promise<BackfillOutcome | null> {
    return backfillSourceVectorsUnlessCapped({
      database: createDurableDatabase({ storage: this.ctx.storage }),
      embedder: this.sourceEmbedder(),
      clock: systemClock,
      pause: this.pause(),
    }).then(
      (outcome) => outcome,
      () => null,
    );
  }

  private async retryAtMillisecondsOf({ outcome }: { outcome: BackfillOutcome | null }): Promise<number | null> {
    if (outcome === null) return systemClock.now() + SOURCE_BACKFILL_RETRY_MILLISECONDS;
    if (outcome.status === BackfillStatus.Deferred) return outcome.resumeAtMilliseconds;
    return nextSourceRetryAt({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  async alarm(): Promise<void> {
    const outcome = await this.embedSourceVectorsOrNull();
    const dependencies = this.mediaAlarmDependencies();
    const nextWake =
      dependencies === null ? null : await this.runMediaExtractionSlice({ ...dependencies, random: systemRandom, clock: systemClock });
    const edgeWake = await this.runEdgeExtractionSlice();
    invalidateChunkCache({ cache: this.sourceVectorCache });
    const retryAtMilliseconds = await this.retryAtMillisecondsOf({ outcome });
    const wake = nextAlarmWakeOf({
      isBackfillFull:
        outcome !== null && outcome.status === BackfillStatus.Embedded && outcome.embeddedCount === SOURCE_BACKFILL_SOURCES_PER_ALARM,
      retryAtMilliseconds,
      extractionWake: earliestWakeOf({ wakes: [nextWake, edgeWake] }),
      nowIso: new Date(systemClock.now()).toISOString(),
    });
    if (wake === null) return;
    await this.ctx.storage.setAlarm(Date.parse(wake));
  }

  async serveMcp({
    request,
    grant,
    account,
    connection,
    ownerId,
  }: {
    request: Request;
    grant: BrainGrant;
    account: AccountCapability | null;
    connection: ConnectionCapability;
    ownerId: string;
  }): Promise<Response> {
    if (isExtensionOriginOf({ origin: request.headers.get(HttpHeader.Origin) })) {
      return textResponse({ text: EXTENSION_ORIGIN_REFUSED_TEXT, status: HttpStatus.Forbidden });
    }
    const handler = createMcpHandler(
      () =>
        createToolsServer({
          context: {
            scope: { role: grant.role, allowedBoxes: grant.allowedBoxes },
            clientId: grant.clientId,
            database: createDurableDatabase({ storage: this.ctx.storage }),
            jevVerifier: this.ownerJevVerifier(),
            jevLanguage: jevLanguageOf({ value: this.env.JEV_LANGUAGE }),
            connection,
            verificationFlight: this.verificationFlight,
            scheduleMediaExtraction: () => this.scheduleMediaExtraction({ ownerId }),
            preparesMedia: this.env.MEDIA_PREPARER !== undefined,
            embedder: this.sourceEmbedder(),
            embeddingSpend: this.embeddingSpend(),
            intakeDuplicates: this.intakeDuplicates(),
            notImportedRepository: this.notImportedRepository(),
            importRepository: this.importRepository(),
            verificationRepository: this.verificationRepository(),
            intakeRepository: this.intakeRepository(),
            sourceMoveRepository: this.sourceMoveRepository(),
            mediaJobRepository: this.mediaJobRepository(),
            mediaPreparationRepository: this.mediaPreparationRepository(),
            splitRepository: this.splitRepository(),
            exportRepository: this.exportRepository(),
            restoreRepository: this.restoreRepository(),
            handoffRepository: this.handoffRepository(),
            edgeJobs: this.edgeJobRepository(),
            edgeSources: this.edgeSourceCatalog(),
            entityRepository: this.entityRepository(),
            graphRepository: this.graphRepository(),
            harnessReadModel: this.harnessReadModel(),
            auditLog: this.auditLog(),
            unitOfWork: this.unitOfWork(),
            vectorCache: this.sourceVectorCache,
            pause: this.pause(),
            scheduleSourceVectors: () => this.scheduleSourceVectors(),
            isEdgeExtractorConfigured: this.env.OPENROUTER_API_KEY !== undefined,
            spendLedger: this.ownerSpendLedger(),
            random: systemRandom,
            clock: systemClock,
          },
          account,
          isSetupNeeded: grant.isSetupNeeded,
        }),
      { route: RESOURCE_ROUTE },
    );
    return cappedResponseOf({ response: await handler.fetch(request) });
  }
}
