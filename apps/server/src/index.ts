import {
  paidCallRecorderOf,
  systemClock,
  systemRandom,
  withSpendCap,
  type BoxRepository,
  type EmbeddingBackfill,
  type AuditLog,
  type BrainInventory,
  type HandoffRepository,
  type GraphReadModel,
  type HarnessReadModel,
  type IntakeDuplicates,
  type ImportRepository,
  type NotImportedRepository,
  type SourceMoveRepository,
  type ExportRepository,
  type RestoreRepository,
  type VerificationRepository,
  type LexicalIndex,
  type Pause,
  type RoleReadModel,
  type UnitOfWork,
  type SpendLedger,
  type Stopwatch,
  type Verifier,
  type VectorIndex,
} from '@akasha/core';
import {
  sqlImportRepository,
  sqlIntakeDuplicates,
  sqlNotImportedRepository,
  sqlExportRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlSpendLedger,
  sqlVerificationRepository,
  sqlAuditLog,
  sqlBoxRepository,
  sqlEmbeddingBackfill,
  sqlBrainInventory,
  sqlHandoffRepository,
  sqlGraphReadModel,
  sqlHarnessReadModel,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlUnitOfWork,
  sqlVectorIndex,
} from '@akasha/store-sqlite';
import { systemStopwatch } from './stopwatch-adapter';
import type { MediaPreparationPort } from './media-preparation-port';
import { systemFetchOf, typeSafeJevVerifier } from './typesafe-jev-verifier-adapter';
import { containerPreparationPort } from './media-preparation-adapter';
import { systemPause } from './pause-adapter';
import { verifierKeyOf } from './verifier-key';
import { typeSafeTransportOf, type JevTransport, JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { ConfigKey, requiredConfigOf, spendCapUsdOf } from './configuration';
import { DirectoryUnavailableError } from './directory';
import { BrainStore as CoreBrainStore } from './brain-store';
import { createDurableDatabase } from './durable-sql-database';
import { preparationStubOf } from './brain-routing';
import { HttpStatus } from './enums';
import { MediaPreparationDurableContainer } from './media-preparation-container';
import { serveRequest } from './oauth-adapter';
import { RateLimiterUnavailableError } from './rate-limiter';
import { textResponse, withHardenedHeaders } from './responses';

const DIRECTORY_UNAVAILABLE_TEXT = 'Service is temporarily unavailable';

export class BrainStore extends CoreBrainStore {
  protected ownerSpendLedger(): SpendLedger {
    return sqlSpendLedger({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected boxRepository(): BoxRepository {
    return sqlBoxRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected intakeDuplicates(): IntakeDuplicates {
    return sqlIntakeDuplicates({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected notImportedRepository(): NotImportedRepository {
    return sqlNotImportedRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected importRepository(): ImportRepository {
    return sqlImportRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected verificationRepository(): VerificationRepository {
    return sqlVerificationRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected sourceMoveRepository(): SourceMoveRepository {
    return sqlSourceMoveRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected exportRepository(): ExportRepository {
    return sqlExportRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected restoreRepository(): RestoreRepository {
    return sqlRestoreRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected lexicalIndex(): LexicalIndex {
    return sqlLexicalIndex({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected vectorIndex(): VectorIndex {
    return sqlVectorIndex({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected embeddingBackfill(): EmbeddingBackfill {
    return sqlEmbeddingBackfill({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected stopwatch(): Stopwatch {
    return systemStopwatch();
  }

  protected handoffRepository(): HandoffRepository {
    return sqlHandoffRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected brainInventory(): BrainInventory {
    return sqlBrainInventory({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected roleReadModel(): RoleReadModel {
    return sqlRoleReadModel({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected unitOfWork(): UnitOfWork {
    return sqlUnitOfWork({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected auditLog(): AuditLog {
    return sqlAuditLog({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected harnessReadModel(): HarnessReadModel {
    return sqlHarnessReadModel({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected graphReadModel(): GraphReadModel {
    return sqlGraphReadModel({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected preparationPort(): MediaPreparationPort | null {
    const namespace = this.env.MEDIA_PREPARER;
    if (namespace === undefined) return null;
    return containerPreparationPort({ stubOf: ({ instance }) => preparationStubOf({ namespace, instance }) });
  }

  protected pause(): Pause {
    return systemPause;
  }

  protected ownerJevVerifier(): Verifier {
    const ledger = this.ownerSpendLedger();
    return withSpendCap({
      verifier: typeSafeJevVerifier({
        key: verifierKeyOf({ value: this.env.TYPESAFE_API_KEY }),
        transportOf: () => this.jevTransport(),
        pause: systemPause,
        recordPaidCall: paidCallRecorderOf({ ledger, provider: JEV_SPEND_PROVIDER, clock: systemClock }),
      }),
      spend: {
        ledger,
        provider: JEV_SPEND_PROVIDER,
        capUsd: spendCapUsdOf({ key: ConfigKey.JevDailySpendCapUsd, value: this.env.JEV_DAILY_SPEND_CAP_USD }),
        clock: systemClock,
      },
    });
  }

  private jevTransport(): JevTransport {
    return typeSafeTransportOf({
      fetcher: systemFetchOf(),
      url: requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: this.env.JEV_SYSTEM_ONE_URL }),
    });
  }
}

export { MediaPreparationDurableContainer };

export default {
  async fetch(request: Request, env: Cloudflare.Env, executionContext: ExecutionContext): Promise<Response> {
    const response = await serveRequest({ request, env, executionContext }).catch((error: unknown) => {
      if (error instanceof DirectoryUnavailableError)
        return textResponse({ text: DIRECTORY_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
      if (error instanceof RateLimiterUnavailableError)
        return textResponse({ text: DIRECTORY_UNAVAILABLE_TEXT, status: HttpStatus.ServiceUnavailable });
      throw error;
    });
    return withHardenedHeaders({ response });
  },
};
