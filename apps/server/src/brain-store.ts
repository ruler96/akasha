import {
  AgentRole,
  paidCallRecorderOf,
  registerMediaStatement,
  SpendProvider,
  sqlSpendLedger,
  systemClock,
  visibleBoxesStatement,
  withSpendCap,
  type BoxRecord,
  type JevVerifier,
  type MediaTextExtractor,
  type SpendCap,
  type SpendLedger,
  withEmbeddingSpendCap,
} from '@akasha/core';
import { createMcpHandler } from 'agents/mcp/server';
import { DurableObject } from 'cloudflare:workers';
import type { AccountCapability } from './account-capability';
import type { ConnectionCapability } from './connection-capability';
import type { VerificationFlight } from './context';
import { preparationStubOf } from './brain-routing';
import { BRAIN_MIGRATIONS, applyBrainSchema } from './brain-schema';
import { workersAiEmbedder } from './source-embedder';
import { MEDIA_OWNER_ID_KEY, RESOURCE_ROUTE } from './constants';
import { createDurableDatabase } from './durable-sql-database';
import {
  BackfillStatus,
  backfillSourceVectorsUnlessCapped,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  invalidateChunkCache,
  createSourceVectorCache,
  type SourceVectorCache,
  type Embedder,
} from '@akasha/core';
import { r2MediaBlobStoreOf } from './media-blob-store';
import { readMediaOf, runExtractionSlice, type MediaVerifier } from './media-extraction-runner';
import { containerPreparationPort } from './media-preparation-adapter';
import type { MediaPreparationPort } from './media-preparation-port';
import { readMediaRangeOf, writeMediaOf } from './media-preparation-runner';
import { cappedResponseOf } from './brain-response';
import { workersAiExtractor } from './media-extractors';
import { jevLanguageOf } from './jev-language';
import { mediaVerifierOf } from './media-jev-verifier';
import { typeSafeJevVerifier } from './typesafe-jev-verifier';
import { systemPause } from './pause-adapter';
import { typeSafeTransportOf, type JevTransport } from '@akasha/jev-client';
import { ConfigKey, requiredConfigOf, spendCapUsdOf } from './config';
import { verifierKeyOf } from './verifier-key';
import { createToolsServer } from './server';
import { nowInstant } from './time';

export type BrainGrant = { role: AgentRole; clientId: string; allowedBoxes: string[] | null; isSetupNeeded: boolean };

const COUNT_ROW_MISSING_MESSAGE = 'Brain count returned no row';

export type MediaAlarmDependencies = { extractor: MediaTextExtractor; port: MediaPreparationPort | null };

export class BrainStore extends DurableObject<Cloudflare.Env> {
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
    await this.ctx.storage.setAlarm(Date.now());
  }

  async runMediaExtractionSlice({
    extractor,
    verify = this.jevVerifier(),
    port = this.preparationPort(),
  }: {
    extractor: MediaTextExtractor;
    verify?: MediaVerifier;
    port?: MediaPreparationPort | null;
  }): Promise<string | null> {
    const ownerId = await this.ctx.storage.get<string>(MEDIA_OWNER_ID_KEY);
    if (ownerId === undefined) return null;
    const blobs = r2MediaBlobStoreOf({ env: this.env, ownerId });
    return runExtractionSlice({
      database: createDurableDatabase({ storage: this.ctx.storage }),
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

  protected preparationPort(): MediaPreparationPort | null {
    const namespace = this.env.MEDIA_PREPARER;
    if (namespace === undefined) return null;
    return containerPreparationPort({ stubOf: ({ instance }) => preparationStubOf({ namespace, instance }) });
  }

  protected jevVerifier(): MediaVerifier {
    const language = jevLanguageOf({ value: this.env.JEV_LANGUAGE });
    return mediaVerifierOf({ verifier: this.ownerJevVerifier(), language });
  }

  protected ownerJevVerifier(): JevVerifier {
    const ledger = this.ownerSpendLedger();
    return withSpendCap({
      verifier: typeSafeJevVerifier({
        key: verifierKeyOf({ value: this.env.TYPESAFE_API_KEY }),
        transportOf: () => this.jevTransport(),
        pause: systemPause,
        recordPaidCall: paidCallRecorderOf({ ledger, provider: SpendProvider.Jev, clock: systemClock }),
      }),
      spend: {
        ledger,
        provider: SpendProvider.Jev,
        capUsd: spendCapUsdOf({ key: ConfigKey.JevDailySpendCapUsd, value: this.env.JEV_DAILY_SPEND_CAP_USD }),
        clock: systemClock,
      },
    });
  }

  private jevTransport(): JevTransport {
    return typeSafeTransportOf({ url: requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: this.env.JEV_SYSTEM_ONE_URL }) });
  }

  protected mediaAlarmDependencies(): MediaAlarmDependencies | null {
    return { extractor: workersAiExtractor({ ai: this.env.AI }), port: this.preparationPort() };
  }

  async scheduleSourceVectors(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now());
  }

  protected sourceEmbedder(): Embedder {
    return withEmbeddingSpendCap({ embedder: workersAiEmbedder({ ai: this.env.AI }), spend: this.embeddingSpend() });
  }

  protected embeddingSpend(): SpendCap {
    return {
      ledger: this.ownerSpendLedger(),
      provider: SpendProvider.Embedding,
      capUsd: spendCapUsdOf({ key: ConfigKey.EmbeddingDailySpendCapUsd, value: this.env.EMBEDDING_DAILY_SPEND_CAP_USD }),
      clock: systemClock,
    };
  }

  protected ownerSpendLedger(): SpendLedger {
    return sqlSpendLedger({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  async alarm(): Promise<void> {
    const vectorWake = await this.sourceVectorWake();
    const dependencies = this.mediaAlarmDependencies();
    const nextWake = dependencies === null ? null : await this.runMediaExtractionSlice(dependencies);
    invalidateChunkCache({ cache: this.sourceVectorCache });
    const wake = earliestWakeOf({ wakes: [vectorWake, nextWake] });
    if (wake === null) return;
    await this.ctx.storage.setAlarm(Date.parse(wake));
  }

  protected async sourceVectorWake(): Promise<string | null> {
    const outcome = await backfillSourceVectorsUnlessCapped({
      database: createDurableDatabase({ storage: this.ctx.storage }),
      embedder: this.sourceEmbedder(),
      clock: systemClock,
      pause: systemPause,
    });
    if (outcome.status === BackfillStatus.Deferred) return new Date(outcome.resumeAtMilliseconds).toISOString();
    if (outcome.embeddedCount !== SOURCE_BACKFILL_SOURCES_PER_ALARM) return null;
    return new Date().toISOString();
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
            vectorCache: this.sourceVectorCache,
            pause: systemPause,
            scheduleSourceVectors: () => this.scheduleSourceVectors(),
          },
          account,
          isSetupNeeded: grant.isSetupNeeded,
        }),
      { route: RESOURCE_ROUTE },
    );
    return cappedResponseOf({ response: await handler.fetch(request) });
  }
}

function earliestWakeOf({ wakes }: { wakes: (string | null)[] }): string | null {
  const scheduled = wakes.filter((wake): wake is string => wake !== null);
  if (scheduled.length === 0) return null;
  return scheduled.reduce((earliest, wake) => (Date.parse(wake) < Date.parse(earliest) ? wake : earliest));
}
