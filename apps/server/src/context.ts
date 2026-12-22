import type { ConnectionCapability } from './connection-capability';
import type {
  Clock,
  SourceVectorCache,
  Embedder,
  ExportRepository,
  GrantScope,
  AuditLog,
  EdgeJobRepository,
  EdgeSourceCatalog,
  EntityRepository,
  GraphRepository,
  HandoffRepository,
  HarnessReadModel,
  IntakeDuplicates,
  ImportRepository,
  NotImportedRepository,
  MediaJobRepository,
  MediaPreparationRepository,
  SplitRepository,
  SourceMoveRepository,
  IntakeRepository,
  VerificationRepository,
  VerificationLanguage,
  Verifier,
  Pause,
  Random,
  RestoreRepository,
  SpendCap,
  SpendLedger,
  SqlDatabase,
  UnitOfWork,
} from '@akasha/core';

export type VerificationFlight = { isRunning: boolean };

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  jevVerifier: Verifier;
  jevLanguage: VerificationLanguage;
  connection: ConnectionCapability;
  verificationFlight: VerificationFlight;
  scheduleMediaExtraction: () => Promise<void>;
  preparesMedia: boolean;
  embedder: Embedder;
  embeddingSpend: SpendCap;
  intakeDuplicates: IntakeDuplicates;
  notImportedRepository: NotImportedRepository;
  importRepository: ImportRepository;
  verificationRepository: VerificationRepository;
  intakeRepository: IntakeRepository;
  sourceMoveRepository: SourceMoveRepository;
  mediaJobRepository: MediaJobRepository;
  mediaPreparationRepository: MediaPreparationRepository;
  splitRepository: SplitRepository;
  exportRepository: ExportRepository;
  restoreRepository: RestoreRepository;
  handoffRepository: HandoffRepository;
  edgeJobs: EdgeJobRepository;
  edgeSources: EdgeSourceCatalog;
  entityRepository: EntityRepository;
  graphRepository: GraphRepository;
  harnessReadModel: HarnessReadModel;
  auditLog: AuditLog;
  unitOfWork: UnitOfWork;
  vectorCache: SourceVectorCache;
  pause: Pause;
  scheduleSourceVectors: () => Promise<void>;
  isEdgeExtractorConfigured: boolean;
  spendLedger: SpendLedger;
  random: Random;
  clock: Clock;
};
