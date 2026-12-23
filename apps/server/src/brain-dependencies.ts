import type {
  AuditLog,
  BoxRepository,
  BrainInventory,
  Clock,
  EdgeExtractor,
  EmbeddingBackfill,
  ImportRepository,
  GraphReadModel,
  LexicalIndex,
  Stopwatch,
  VectorIndex,
  Embedder,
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
  VerificationLanguage,
  VerificationRepository,
} from '@akasha/core';
import type { MediaPreparationPort } from './media-preparation-port';
import type { ToolServerOf } from './tool-registrar';

export type MediaAlarmDependencies = { extractor: MediaTextExtractor; port: MediaPreparationPort | null };

export type BrainDependencies = {
  clock: Clock;
  random: Random;
  pause: Pause;
  jevVerifier: Verifier;
  jevLanguage: VerificationLanguage;
  boxRepository: BoxRepository;
  brainInventory: BrainInventory;
  notImportedRepository: NotImportedRepository;
  importRepository: ImportRepository;
  verificationRepository: VerificationRepository;
  toolServerOf: ToolServerOf;
  sourceEmbedder: Embedder;
  embeddingSpend: SpendCap;
  intakeDuplicates: IntakeDuplicates;
  handoffRepository: HandoffRepository;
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
  edgeExtractor: EdgeExtractor | null;
  spendLedger: SpendLedger;
};
