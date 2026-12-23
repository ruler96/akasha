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
  RoleReadModel,
  HandoffRepository,
  GraphReadModel,
  HarnessReadModel,
  IntakeDuplicates,
  VerificationLanguage,
  Verifier,
  Pause,
  Random,
  SpendCap,
  SpendLedger,
  SqlDatabase,
  BoxRepository,
  EmbeddingBackfill,
  LexicalIndex,
  Stopwatch,
  VectorIndex,
  UnitOfWork,
} from '@akasha/core';

export type VerificationFlight = { isRunning: boolean };

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  boxRepository: BoxRepository;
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
  graphReadModel: GraphReadModel;
  auditLog: AuditLog;
  unitOfWork: UnitOfWork;
  roleReadModel: RoleReadModel;
  vectorCache: SourceVectorCache;
  lexicalIndex: LexicalIndex;
  vectorIndex: VectorIndex;
  embeddingBackfill: EmbeddingBackfill;
  stopwatch: Stopwatch;
  pause: Pause;
  scheduleSourceVectors: () => Promise<void>;
  isEdgeExtractorConfigured: boolean;
  spendLedger: SpendLedger;
  random: Random;
  clock: Clock;
};
