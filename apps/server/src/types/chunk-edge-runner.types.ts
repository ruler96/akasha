import {
  type ProposedEdge,
  type UnitOfWork,
  type WriteOperation,
  Sensitivity,
  VerificationLanguage,
  type ChunkEdgeExtractor,
  type ChunkJudgmentIdentity,
  type ChunkJudgmentRepository,
  type ChunkKindJudge,
  type Clock,
  type EdgeJobRepository,
  type OwnerEdgeCeiling,
  type OwnerIgnoredChunkKinds,
  type OwnerTimeZone,
  type Pause,
  type Random,
  type RecordDigestPort,
  type SpendLedger,
} from '@akasha/core';

export type EdgeChunk = { windowIndex: number; windowSha256: string; edges: ProposedEdge[] };

export type EdgeWriter = {
  operationsOf: ({
    sourceId,
    chunks,
    isComplete,
  }: {
    sourceId: string;
    chunks: EdgeChunk[];
    isComplete: boolean;
  }) => Promise<WriteOperation[]>;
};

export type ChunkEdgeSource = { text: string; contentHash: string; sensitivity: Sensitivity };

export type ChunkEdgeSourceReader = { readSource: ({ sourceId }: { sourceId: string }) => Promise<ChunkEdgeSource | null> };

export type JudgmentPolicyMemory = {
  lastKey: () => Promise<string | null>;
  remember: ({ key }: { key: string }) => Promise<void>;
};

export type EdgeRunEnvironment = {
  language: VerificationLanguage;
  jobReservationUsd: number;
  dailySpendLimitUsd: number;
  totalSpendLimitUsd: number;
  judge: ChunkKindJudge;
  judgeIdentity: ChunkJudgmentIdentity;
  extractionIdentity: ChunkJudgmentIdentity;
  edgeJobs: EdgeJobRepository;
  spendLedger: SpendLedger;
  extractor: ChunkEdgeExtractor;
  judgments: ChunkJudgmentRepository;
  unitOfWork: UnitOfWork;
  ownerIgnoredChunkKinds: OwnerIgnoredChunkKinds;
  judgmentPolicy: JudgmentPolicyMemory;
  windowSha256Of: ({ text }: { text: string }) => Promise<string>;
  sources: ChunkEdgeSourceReader;
  writer: EdgeWriter;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
  pause: Pause;
  ownerTimeZone: OwnerTimeZone;
  ownerEdgeCeiling: OwnerEdgeCeiling;
};
