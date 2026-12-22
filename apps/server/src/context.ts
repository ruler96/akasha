import type { ConnectionCapability } from './connection-capability';
import type {
  Clock,
  SourceVectorCache,
  Embedder,
  GrantScope,
  AuditLog,
  EntityRepository,
  GraphRepository,
  EdgeJobRepository,
  EdgeSourceCatalog,
  HandoffRepository,
  HarnessReadModel,
  IntakeDuplicates,
  VerificationLanguage,
  Verifier,
  Pause,
  Random,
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
  handoffRepository: HandoffRepository;
  entityRepository: EntityRepository;
  graphRepository: GraphRepository;
  edgeJobs: EdgeJobRepository;
  edgeSources: EdgeSourceCatalog;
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
