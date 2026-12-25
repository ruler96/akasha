import type { ConnectionCapabilityPort } from './capabilities';
import type { ChunkEdgeSourceReader, EdgeWriter } from './chunk-edge-runner';
import type {
  Clock,
  OwnerEdgeCeiling,
  OwnerRelationshipReview,
  RelationshipReview,
  OwnerIgnoredChunkKinds,
  ChunkJudgmentRepository,
  ChunkKind,
  Sensitivity,
  OwnerTimeZone,
  SourceVectorCache,
  Embedder,
  ExportRepository,
  GrantScope,
  AuditLog,
  ChunkJudgmentIdentity,
  CrossBoxCountRepository,
  EdgeJobRepository,
  EdgeSourceCatalog,
  EntityRepository,
  UnifiedEntityNames,
  GraphRepository,
  EdgeOriginRepository,
  RoleReadModel,
  HandoffAttachmentBlobStore,
  HandoffAttachmentRepository,
  HandoffRepository,
  GraphReadModel,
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
  OwnerLanguage,
  Verifier,
  Pause,
  Random,
  RestoreRepository,
  SpendCap,
  SpendLedger,
  SqlDatabase,
  BoxRepository,
  EmbeddingBackfill,
  LexicalIndex,
  Stopwatch,
  VectorIndex,
  UnitOfWork,
  UserLocale,
  RecordDigestPort,
} from '@akasha/core';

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
  digest: RecordDigestPort;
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
