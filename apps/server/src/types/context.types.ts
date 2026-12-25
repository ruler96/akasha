import type {
  GrantScope,
  SqlDatabase,
  BoxRepository,
  Verifier,
  OwnerLanguage,
  Embedder,
  SpendCap,
  IntakeDuplicates,
  NotImportedRepository,
  ImportRepository,
  VerificationRepository,
  IntakeRepository,
  SourceMoveRepository,
  MediaJobRepository,
  MediaPreparationRepository,
  SplitRepository,
  ExportRepository,
  RestoreRepository,
  HandoffRepository,
  HandoffAttachmentRepository,
  HandoffAttachmentBlobStore,
  EdgeJobRepository,
  CrossBoxCountRepository,
  ChunkJudgmentIdentity,
  EdgeSourceCatalog,
  EntityRepository,
  UnifiedEntityNames,
  GraphRepository,
  EdgeOriginRepository,
  HarnessReadModel,
  GraphReadModel,
  AuditLog,
  UnitOfWork,
  RoleReadModel,
  SourceVectorCache,
  LexicalIndex,
  VectorIndex,
  EmbeddingBackfill,
  Stopwatch,
  Pause,
  SpendLedger,
  Random,
  Clock,
  UserLocale,
  OwnerTimeZone,
  OwnerEdgeCeiling,
  Sensitivity,
  OwnerRelationshipReview,
  RelationshipReview,
  OwnerIgnoredChunkKinds,
  ChunkJudgmentRepository,
  ChunkKind,
} from '@akasha/core';
import type { ConnectionCapabilityPort } from './capabilities.types';
import type { ChunkEdgeSourceReader, EdgeWriter } from './chunk-edge-runner.types';

export type VerificationFlight = { isRunning: boolean };
export type RoleContext = {
  scope: GrantScope;
  clientId: string;
  database: SqlDatabase;
  boxRepository: BoxRepository;
  sourceVerifier: Verifier;
  ownerLanguage: OwnerLanguage;
  connection: ConnectionCapabilityPort;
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
  handoffAttachmentRepository: HandoffAttachmentRepository;
  handoffAttachmentBlobs: HandoffAttachmentBlobStore;
  edgeJobs: EdgeJobRepository;
  crossBoxCountRepository: CrossBoxCountRepository;
  edgeJobIdentity: ChunkJudgmentIdentity;
  edgeSources: EdgeSourceCatalog;
  entityRepository: EntityRepository;
  unifiedEntityRepository: UnifiedEntityNames;
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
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
  edgeTotalSpendCapUsd: number;
  spendLedger: SpendLedger;
  random: Random;
  clock: Clock;
  userLocale: UserLocale;
  ownerTimeZone: OwnerTimeZone;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  storeOwnerEdgeCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  ownerRelationshipReview: OwnerRelationshipReview;
  storeOwnerRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  ownerIgnoredChunkKinds: OwnerIgnoredChunkKinds;
  chunkJudgments: ChunkJudgmentRepository;
  edgeSourceReader: ChunkEdgeSourceReader;
  edgeWriterFor: ({ originModel }: { originModel: string }) => EdgeWriter;
  clientEdgePromptOf: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => string;
  storeOwnerIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
};
