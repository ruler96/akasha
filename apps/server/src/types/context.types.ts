import { type ConnectionCapabilityPort } from '../connection-capability-port';
import { type ChunkEdgeSourceReader } from '../chunk-edge-source-reader-port';
import { type EdgeWriter } from '../edge-writer-port';
import {
  type Clock,
  type OwnerEdgeCeiling,
  type OwnerRelationshipReview,
  type RelationshipReview,
  type OwnerIgnoredChunkKinds,
  type ChunkJudgmentRepository,
  type ChunkKind,
  type Sensitivity,
  type OwnerTimeZone,
  type SourceVectorCache,
  type Embedder,
  type ExportRepository,
  type GrantScope,
  type AuditLog,
  type ChunkJudgmentIdentity,
  type CrossBoxCountRepository,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type EntityRepository,
  type UnifiedEntityNames,
  type GraphRepository,
  type EdgeOriginRepository,
  type RoleReadModel,
  type HandoffAttachmentBlobStore,
  type HandoffAttachmentRepository,
  type HandoffRepository,
  type GraphReadModel,
  type HarnessReadModel,
  type IntakeDuplicates,
  type ImportRepository,
  type NotImportedRepository,
  type MediaJobRepository,
  type MediaPreparationRepository,
  type SplitRepository,
  type SourceMoveRepository,
  type IntakeRepository,
  type VerificationRepository,
  type OwnerLanguage,
  type Verifier,
  type Pause,
  type Random,
  type RestoreRepository,
  type SpendCap,
  type SpendLedger,
  type BoxRepository,
  type EmbeddingBackfill,
  type LexicalIndex,
  type Stopwatch,
  type VectorIndex,
  type UnitOfWork,
  type UserLocale,
  type RecordDigestPort,
} from '@akasha/core';

export type VerificationFlight = { isRunning: boolean };

export type RoleContext = {
  scope: GrantScope;
  clientId: string;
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
