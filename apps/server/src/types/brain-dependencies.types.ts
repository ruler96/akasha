import {
  type BoundedBodyReader,
  type OwnerEdgeCeiling,
  type OwnerRelationshipReview,
  type RelationshipReview,
  type OwnerIgnoredChunkKinds,
  type ChunkKind,
  type Sensitivity,
  type OwnerTimeZone,
  type AuditLog,
  type BoxRepository,
  type BrainInventory,
  type Clock,
  type ChunkEdgeExtractor,
  type ChunkJudgmentRepository,
  type ChunkKindJudge,
  type EmbeddingBackfill,
  type ImportRepository,
  type GraphReadModel,
  type LexicalIndex,
  type Stopwatch,
  type VectorIndex,
  type Embedder,
  type HandoffAttachmentRepository,
  type HandoffRepository,
  type HarnessReadModel,
  type IntakeDuplicates,
  type MediaTextExtractor,
  type NotImportedRepository,
  type Pause,
  type Random,
  type RecordDigestPort,
  type RoleReadModel,
  type SpendCap,
  type SpendLedger,
  type UnitOfWork,
  type Verifier,
  type VerificationRepository,
  type ExportRepository,
  type RestoreRepository,
  type SourceMoveRepository,
  type MediaJobRepository,
  type MediaPreparationRepository,
  type SplitRepository,
  type ChunkJudgmentIdentity,
  type CrossBoxCountRepository,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type EntityRepository,
  type UnifiedEntityNames,
  type GraphRepository,
  type EdgeOriginRepository,
  type IntakeRepository,
  type HandoffAttachmentBlobStore,
  type MediaBlobStore,
} from '@akasha/core';
import { type JudgmentPolicyMemory } from './chunk-edge-runner.types';
import { type HtmlTextPort } from '../html-text-port';
import { type MediaPreparationPort } from '../media-preparation-port';
import { type ToolsServerPorts } from './tools-server.types';

type ChunkEdgeModels = { extractor: ChunkEdgeExtractor; judge: ChunkKindJudge };

export type OptionalChunkEdgeModels = ChunkEdgeModels | null;

export type MediaAlarmDependencies = { extractor: MediaTextExtractor; htmlText: HtmlTextPort; port: MediaPreparationPort };

export type BrainDependencies = {
  clock: Clock;
  exposeSqlErrorCause: () => boolean;
  random: Random;
  digest: RecordDigestPort;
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
  boundedBodyReader: BoundedBodyReader;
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
