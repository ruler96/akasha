import {
  paidCallRecorderOf,
  systemClock,
  withSpendCap,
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
  type Pause,
  type UnitOfWork,
  type SpendLedger,
  type Verifier,
} from '@akasha/core';
import {
  sqlImportRepository,
  sqlIntakeDuplicates,
  sqlNotImportedRepository,
  sqlExportRepository,
  sqlRestoreRepository,
  sqlMediaJobRepository,
  sqlMediaPreparationRepository,
  sqlSplitRepository,
  sqlSourceMoveRepository,
  sqlSpendLedger,
  sqlIntakeRepository,
  sqlVerificationRepository,
  sqlAuditLog,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlGraphRepository,
  sqlHandoffRepository,
  sqlHarnessReadModel,
  sqlUnitOfWork,
} from '@akasha/store-sqlite';
import type { MediaPreparationPort } from './media-preparation-port';
import { typeSafeJevVerifier } from './typesafe-jev-verifier-adapter';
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

  protected intakeRepository(): IntakeRepository {
    return sqlIntakeRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected sourceMoveRepository(): SourceMoveRepository {
    return sqlSourceMoveRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected mediaJobRepository(): MediaJobRepository {
    return sqlMediaJobRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected mediaPreparationRepository(): MediaPreparationRepository {
    return sqlMediaPreparationRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected splitRepository(): SplitRepository {
    return sqlSplitRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected exportRepository(): ExportRepository {
    return sqlExportRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected restoreRepository(): RestoreRepository {
    return sqlRestoreRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected handoffRepository(): HandoffRepository {
    return sqlHandoffRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected edgeJobRepository(): EdgeJobRepository {
    return sqlEdgeJobRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected edgeSourceCatalog(): EdgeSourceCatalog {
    return sqlEdgeSourceCatalog({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected entityRepository(): EntityRepository {
    return sqlEntityRepository({ database: createDurableDatabase({ storage: this.ctx.storage }) });
  }

  protected graphRepository(): GraphRepository {
    return sqlGraphRepository();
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
    return typeSafeTransportOf({ url: requiredConfigOf({ key: ConfigKey.JevSystemOneUrl, value: this.env.JEV_SYSTEM_ONE_URL }) });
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
