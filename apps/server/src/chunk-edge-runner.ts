import {
  ChunkRunStatus,
  type ProposedEdge,
  type UnitOfWork,
  type WriteOperation,
  EDGE_CONCURRENCY,
  EDGE_JOB_STALE_MILLISECONDS,
  EDGE_MAX_ATTEMPTS,
  EDGE_SPEND_PROVIDER,
  EdgeExtractionFailureReason,
  EdgeJobEvent,
  EdgeJobState,
  Sensitivity,
  VerificationLanguage,
  edgeRetryDelayMillisecondsOf,
  localDayOf,
  isEligibleForChunkJudgment,
  judgeSourceChunksOf,
  judgmentPolicyKeyOf,
  nextEdgeJobStateOf,
  nextLocalMidnightMilliseconds,
  type ChunkEdgeExtractor,
  type ChunkJudgmentIdentity,
  type ChunkJudgmentRepository,
  type ChunkKindJudge,
  type Clock,
  type DueEdgeJob,
  type EdgeJobRepository,
  type OwnerEdgeCeiling,
  type OwnerIgnoredChunkKinds,
  type OwnerTimeZone,
  type Pause,
  type Random,
  type SpendLedger,
  type RecordDigestPort,
} from '@akasha/core';

import { EDGE_SOURCE_MISSING_ERROR } from './constants';

const EDGE_DAILY_CAP_REACHED_ERROR = 'daily spend cap reached';
const EDGE_TOTAL_LIMIT_REACHED_ERROR = 'total spend limit reached';
const UNKNOWN_COST_LABEL_SUFFIX = ':unknown-cost';
const NON_RETRYABLE_REASONS: EdgeExtractionFailureReason[] = [
  EdgeExtractionFailureReason.InvalidResponse,
  EdgeExtractionFailureReason.Truncated,
];

enum JobStep {
  Continue = 'Continue',
  Stop = 'Stop',
}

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

type EdgeRunEnvironment = {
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

function failureLabelOf({
  outcome,
}: {
  outcome: { reason: EdgeExtractionFailureReason; invalidPath: string | null; costUsd: number | null };
}): string {
  const label = outcome.invalidPath === null ? outcome.reason : `${outcome.reason}:${outcome.invalidPath}`;
  return outcome.costUsd === null ? `${label}${UNKNOWN_COST_LABEL_SUFFIX}` : label;
}

function isoOf({ milliseconds }: { milliseconds: number }): string {
  return new Date(milliseconds).toISOString();
}

async function isQueuedUnder({
  edgeJobs,
  job,
  contentSha256,
}: {
  edgeJobs: EdgeJobRepository;
  job: DueEdgeJob;
  contentSha256: string;
}): Promise<boolean> {
  const keys = await edgeJobs.queuedKeys({ model: job.model });
  return keys.some((key) => key.sourceId === job.sourceId && key.contentSha256 === contentSha256);
}

export async function isJobTextCurrentOf({
  edgeJobs,
  job,
  source,
  digest,
}: {
  edgeJobs: EdgeJobRepository;
  job: DueEdgeJob;
  source: ChunkEdgeSource;
  digest: RecordDigestPort;
}): Promise<boolean> {
  const currentContentSha256 = await digest.digestOf({ text: source.text });
  const isCurrentText = job.contentSha256 === currentContentSha256 || job.contentSha256 === source.contentHash;
  if (!isCurrentText) return false;
  const isSupersededLegacy =
    job.contentSha256 === source.contentHash &&
    currentContentSha256 !== source.contentHash &&
    (await isQueuedUnder({ edgeJobs, job, contentSha256: currentContentSha256 }));
  return !isSupersededLegacy;
}

async function runJob({ environment, job }: { environment: EdgeRunEnvironment; job: DueEdgeJob }): Promise<JobStep> {
  const {
    language,
    jobReservationUsd,
    dailySpendLimitUsd,
    totalSpendLimitUsd,
    judge,
    judgeIdentity,
    extractionIdentity,
    edgeJobs,
    spendLedger,
    extractor,
    judgments,
    unitOfWork,
    ownerIgnoredChunkKinds,
    windowSha256Of,
    sources,
    writer,
    clock,
    random,
    digest,
    pause,
    ownerTimeZone,
    ownerEdgeCeiling,
  } = environment;
  const at = isoOf({ milliseconds: clock.now() });
  const running = nextEdgeJobStateOf({ state: EdgeJobState.Pending, event: EdgeJobEvent.Claim });
  await edgeJobs.claim({ id: job.id, at, promptVersion: extractionIdentity.promptVersion, model: extractionIdentity.model });
  const source = await sources.readSource({ sourceId: job.sourceId });
  if (source === null) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Exhaust }),
      attempts: job.attempts,
      lastError: EDGE_SOURCE_MISSING_ERROR,
      costUsd: 0,
      at,
    });
    return JobStep.Continue;
  }
  if (!(await isJobTextCurrentOf({ edgeJobs, job, source, digest }))) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Succeed }),
      attempts: job.attempts,
      lastError: null,
      costUsd: 0,
      at,
    });
    return JobStep.Continue;
  }
  const ceiling = await ownerEdgeCeiling.current();
  if (!isEligibleForChunkJudgment({ text: source.text, sensitivity: source.sensitivity, ceiling })) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Succeed }),
      attempts: job.attempts,
      lastError: null,
      costUsd: 0,
      at,
    });
    return JobStep.Continue;
  }
  const day = localDayOf({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() });
  await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day, costUsd: jobReservationUsd });
  const reservedDayUsd = await spendLedger.spentOn({ provider: EDGE_SPEND_PROVIDER, day });
  const reservedTotalUsd = await spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER });
  if (reservedDayUsd > dailySpendLimitUsd || reservedTotalUsd > totalSpendLimitUsd) {
    await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day, costUsd: -jobReservationUsd });
    const capError = reservedTotalUsd > totalSpendLimitUsd ? EDGE_TOTAL_LIMIT_REACHED_ERROR : EDGE_DAILY_CAP_REACHED_ERROR;
    await edgeJobs.defer({ id: job.id, attempts: job.attempts, lastError: capError, costUsd: 0, at });
    return JobStep.Stop;
  }
  const outcome = await judgeSourceChunksOf({
    sourceId: job.sourceId,
    text: source.text,
    language,
    judgedAt: at,
    ignoredKinds: await ownerIgnoredChunkKinds.current(),
    judge,
    judgeIdentity,
    extractor,
    extractionIdentity,
    judgments,
    windowSha256Of,
  }).catch(async (error: unknown) => {
    await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day, costUsd: -jobReservationUsd });
    throw error;
  });
  const chargedCostUsd = outcome.costUsd === null ? jobReservationUsd : outcome.costUsd;
  await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day, costUsd: chargedCostUsd - jobReservationUsd });
  const isEdgeWriteDue = outcome.status === ChunkRunStatus.Judged || outcome.chunks.length > 0;
  const edgeOperations = isEdgeWriteDue
    ? await writer.operationsOf({
        sourceId: job.sourceId,
        chunks: outcome.chunks.map(({ windowIndex, edges, judgment }) => ({ windowIndex, windowSha256: judgment.windowSha256, edges })),
        isComplete: outcome.status === ChunkRunStatus.Judged,
      })
    : [];
  await unitOfWork.commit({
    operations: [
      ...edgeOperations,
      ...outcome.newJudgments.map((judgment) => judgments.saveOperation(judgment)),
      ...outcome.rejections.map((rejection) => edgeJobs.rejectionOperation({ edgeJobId: job.id, rejection })),
    ],
  });
  if (outcome.status === ChunkRunStatus.Judged) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Succeed }),
      attempts: job.attempts,
      lastError: null,
      costUsd: chargedCostUsd,
      at,
    });
    return JobStep.Continue;
  }
  if (outcome.status === ChunkRunStatus.JudgedSkipped) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Skip }),
      attempts: job.attempts,
      lastError: null,
      costUsd: chargedCostUsd,
      at,
    });
    return JobStep.Continue;
  }
  if (outcome.reason === EdgeExtractionFailureReason.Unauthorized) {
    await edgeJobs.defer({ id: job.id, attempts: job.attempts, lastError: failureLabelOf({ outcome }), costUsd: chargedCostUsd, at });
    return JobStep.Stop;
  }
  const attempts = job.attempts + 1;
  const isRetryable = !NON_RETRYABLE_REASONS.includes(outcome.reason) && attempts < EDGE_MAX_ATTEMPTS;
  if (!isRetryable) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Exhaust }),
      attempts,
      lastError: failureLabelOf({ outcome }),
      costUsd: chargedCostUsd,
      at,
    });
    return JobStep.Continue;
  }
  await edgeJobs.defer({ id: job.id, attempts, lastError: failureLabelOf({ outcome }), costUsd: chargedCostUsd, at });
  await pause({ milliseconds: edgeRetryDelayMillisecondsOf({ attempts, random }), signal: new AbortController().signal });
  return JobStep.Continue;
}

async function drainWaves({ environment }: { environment: EdgeRunEnvironment }): Promise<string | null> {
  const { edgeJobs, spendLedger, clock, ownerTimeZone, dailySpendLimitUsd, totalSpendLimitUsd } = environment;
  const timeZone = await ownerTimeZone.current();
  const day = localDayOf({ milliseconds: clock.now(), timeZone });
  const spentUsd = await spendLedger.spentOn({ provider: EDGE_SPEND_PROVIDER, day });
  if ((await spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER })) >= totalSpendLimitUsd) return null;
  if (spentUsd >= dailySpendLimitUsd)
    return isoOf({ milliseconds: nextLocalMidnightMilliseconds({ milliseconds: clock.now(), timeZone }) });
  const dueJobs = await edgeJobs.dueJobs({ limit: EDGE_CONCURRENCY });
  if (dueJobs.length === 0) return null;
  const steps = await Promise.all(dueJobs.map((job) => runJob({ environment, job })));
  if (steps.includes(JobStep.Stop)) return null;
  return drainWaves({ environment });
}

async function requeueOnPolicyChange({ environment, at }: { environment: EdgeRunEnvironment; at: string }): Promise<void> {
  const { edgeJobs, ownerIgnoredChunkKinds, judgmentPolicy } = environment;
  const policyKey = judgmentPolicyKeyOf({ ignoredKinds: await ownerIgnoredChunkKinds.current() });
  if ((await judgmentPolicy.lastKey()) === policyKey) return;
  await edgeJobs.requeueJudgedSkipped({ at });
  await judgmentPolicy.remember({ key: policyKey });
}

export async function runChunkEdgeSlice(environment: EdgeRunEnvironment): Promise<string | null> {
  const { edgeJobs, clock } = environment;
  const at = isoOf({ milliseconds: clock.now() });
  const staleBefore = isoOf({ milliseconds: clock.now() - EDGE_JOB_STALE_MILLISECONDS });
  await edgeJobs.resetStaleRunning({ staleBefore, at });
  await requeueOnPolicyChange({ environment, at });
  return drainWaves({ environment });
}
