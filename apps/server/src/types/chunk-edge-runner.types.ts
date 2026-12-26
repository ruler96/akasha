import {
  type ProposedEdge,
  type UnitOfWork,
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
import { type ChunkEdgeSourceReader } from '../chunk-edge-source-reader-port';
import { type JudgmentPolicyMemory } from '../judgment-policy-memory-port';
import { type EdgeWriter } from '../edge-writer-port';

export type EdgeChunk = { windowIndex: number; windowSha256: string; edges: ProposedEdge[] };

export type ChunkEdgeSource = { text: string; contentHash: string; sensitivity: Sensitivity };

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
