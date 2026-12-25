import type {
  OwnerEdgeCeiling,
  OwnerRelationshipReview,
  RelationshipReview,
  OwnerIgnoredChunkKinds,
  ChunkKind,
  Sensitivity,
  OwnerTimeZone,
  AuditLog,
  BoxRepository,
  BrainInventory,
  Clock,
  ChunkEdgeExtractor,
  ChunkJudgmentRepository,
  ChunkKindJudge,
  EmbeddingBackfill,
  ImportRepository,
  GraphReadModel,
  LexicalIndex,
  Stopwatch,
  VectorIndex,
  Embedder,
  HandoffAttachmentRepository,
  HandoffRepository,
  HarnessReadModel,
  IntakeDuplicates,
  MediaTextExtractor,
  NotImportedRepository,
  Pause,
  Random,
  RoleReadModel,
  SpendCap,
  SpendLedger,
  UnitOfWork,
  Verifier,
  VerificationRepository,
  ExportRepository,
  RestoreRepository,
  SourceMoveRepository,
  MediaJobRepository,
  MediaPreparationRepository,
  SplitRepository,
  ChunkJudgmentIdentity,
  CrossBoxCountRepository,
  EdgeJobRepository,
  EdgeSourceCatalog,
  EntityRepository,
  UnifiedEntityNames,
  GraphRepository,
  EdgeOriginRepository,
  IntakeRepository,
  HandoffAttachmentBlobStore,
  MediaBlobStore,
} from '@akasha/core';
import type { HtmlTextPort } from './html-text-port';
import type { JudgmentPolicyMemory } from './chunk-edge-runner';
import type { MediaPreparationPort } from './media-preparation-port';
import type { ToolsServerPorts } from './tools-server';

type ChunkEdgeModels = { extractor: ChunkEdgeExtractor; judge: ChunkKindJudge };
export type OptionalChunkEdgeModels = ChunkEdgeModels | null;

export type MediaAlarmDependencies = { extractor: MediaTextExtractor; htmlText: HtmlTextPort; port: MediaPreparationPort };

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
