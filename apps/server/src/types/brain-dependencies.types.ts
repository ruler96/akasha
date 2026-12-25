import type {
  MediaTextExtractor,
  Clock,
  Random,
  Pause,
  Verifier,
  BoxRepository,
  BrainInventory,
  NotImportedRepository,
  ImportRepository,
  VerificationRepository,
  SourceMoveRepository,
  MediaJobRepository,
  MediaPreparationRepository,
  SplitRepository,
  IntakeRepository,
  EdgeJobRepository,
  CrossBoxCountRepository,
  EdgeSourceCatalog,
  EntityRepository,
  UnifiedEntityNames,
  GraphRepository,
  EdgeOriginRepository,
  ExportRepository,
  RestoreRepository,
  Embedder,
  SpendCap,
  IntakeDuplicates,
  HandoffRepository,
  HandoffAttachmentRepository,
  HarnessReadModel,
  AuditLog,
  UnitOfWork,
  RoleReadModel,
  GraphReadModel,
  LexicalIndex,
  VectorIndex,
  EmbeddingBackfill,
  Stopwatch,
  ChunkJudgmentIdentity,
  ChunkKind,
  ChunkJudgmentRepository,
  SpendLedger,
  OwnerTimeZone,
  MediaBlobStore,
  HandoffAttachmentBlobStore,
  OwnerEdgeCeiling,
  Sensitivity,
  OwnerRelationshipReview,
  RelationshipReview,
  OwnerIgnoredChunkKinds,
  ChunkEdgeExtractor,
  ChunkKindJudge,
} from '@akasha/core';
import type { MediaPreparationPort } from '../media-preparation-port';
import type { JudgmentPolicyMemory } from './chunk-edge-runner.types';
import type { ToolsServerPorts } from './tools-server.types';

type ChunkEdgeModels = { extractor: ChunkEdgeExtractor; judge: ChunkKindJudge };
export type OptionalChunkEdgeModels = ChunkEdgeModels | null;
export type MediaAlarmDependencies = { extractor: MediaTextExtractor; port: MediaPreparationPort };
export type BrainDependencies = {
  clock: Clock;
  exposeSqlErrorCause: () => boolean;
  random: Random;
  pause: Pause;
  sourceVerifier: Verifier;
  boxRepository: BoxRepository;
  brainInventory: BrainInventory;
  notImportedRepository: NotImportedRepository;
  importRepository: ImportRepository;
  verificationRepository: VerificationRepository;
  sourceMoveRepository: SourceMoveRepository;
  mediaJobRepository: MediaJobRepository;
  mediaPreparationRepository: MediaPreparationRepository;
  splitRepository: SplitRepository;
  intakeRepository: IntakeRepository;
  edgeJobRepository: EdgeJobRepository;
  crossBoxCountRepository: CrossBoxCountRepository;
  edgeSourceCatalog: EdgeSourceCatalog;
  entityRepository: EntityRepository;
  unifiedEntityRepository: UnifiedEntityNames;
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  exportRepository: ExportRepository;
  restoreRepository: RestoreRepository;
  sourceEmbedder: Embedder;
  embeddingSpend: SpendCap;
  intakeDuplicates: IntakeDuplicates;
  handoffRepository: HandoffRepository;
  handoffAttachmentRepository: HandoffAttachmentRepository;
  harnessReadModel: HarnessReadModel;
  auditLog: AuditLog;
  unitOfWork: UnitOfWork;
  roleReadModel: RoleReadModel;
  graphReadModel: GraphReadModel;
  lexicalIndex: LexicalIndex;
  vectorIndex: VectorIndex;
  embeddingBackfill: EmbeddingBackfill;
  stopwatch: Stopwatch;
  mediaAlarm: MediaAlarmDependencies | null;
  preparesMedia: boolean;
  chunkEdgeModels: ChunkEdgeModels | null;
  edgeJobIdentity: ChunkJudgmentIdentity;
  clientEdgePromptOf: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => string;
  edgeDailySpendCapUsd: number;
  edgeTotalSpendCapUsd: number;
  chunkJudgmentRepository: ChunkJudgmentRepository;
  judgmentPolicyMemory: JudgmentPolicyMemory;
  spendLedger: SpendLedger;
  ownerTimeZone: OwnerTimeZone;
  mediaBlobStoreOf: ({ ownerId }: { ownerId: string }) => MediaBlobStore;
  handoffAttachmentBlobStoreOf: ({ ownerId }: { ownerId: string }) => HandoffAttachmentBlobStore;
  mcpRequestHandlerOf: (input: { register: (ports: ToolsServerPorts) => void; route: string }) => (request: Request) => Promise<Response>;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  storeOwnerEdgeCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  ownerRelationshipReview: OwnerRelationshipReview;
  storeOwnerRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  ownerIgnoredChunkKinds: OwnerIgnoredChunkKinds;
  storeOwnerIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
};
