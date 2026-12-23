import {
  ChunkRunStatus,
  EDGE_CONCURRENCY,
  EDGE_DAILY_SPEND_LIMIT_USD,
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
  isEligibleForEdges,
  judgeSourceChunksOf,
  judgmentPolicyKeyOf,
  nextEdgeJobStateOf,
  nextLocalMidnightMilliseconds,
  type ChunkEdgeExtractor,
  type ChunkJudgmentRepository,
  type Clock,
  type DueEdgeJob,
  type EdgeJobRepository,
  type OwnerEdgeCeiling,
  type OwnerIgnoredChunkKinds,
  type OwnerTimeZone,
  type Pause,
  type ProposedEdge,
  type Random,
  type SpendLedger,
} from '@akasha/core';

export type EdgeSource = { text: string; sensitivity: Sensitivity };

export type EdgeSourceReader = { readSource: ({ sourceId }: { sourceId: string }) => Promise<EdgeSource | null> };

export type EdgeWriter = { write: ({ sourceId, edges }: { sourceId: string; edges: ProposedEdge[] }) => Promise<void> };

const EDGE_SOURCE_MISSING_ERROR = 'source not found';

enum JobStep {
  Continue = 'Continue',
  Stop = 'Stop',
}

export type JudgmentPolicyMemory = {
  lastKey: () => Promise<string | null>;
  remember: ({ key }: { key: string }) => Promise<void>;
};

type EdgeRunEnvironment = {
  language: VerificationLanguage;
  promptVersion: string;
  model: string;
  edgeJobs: EdgeJobRepository;
  spendLedger: SpendLedger;
  extractor: ChunkEdgeExtractor;
  judgments: ChunkJudgmentRepository;
  ownerIgnoredChunkKinds: OwnerIgnoredChunkKinds;
  judgmentPolicy: JudgmentPolicyMemory;
  windowSha256Of: ({ text }: { text: string }) => Promise<string>;
  sources: EdgeSourceReader;
  writer: EdgeWriter;
  clock: Clock;
  random: Random;
  pause: Pause;
  ownerTimeZone: OwnerTimeZone;
  ownerEdgeCeiling: OwnerEdgeCeiling;
};

function isoOf({ milliseconds }: { milliseconds: number }): string {
  return new Date(milliseconds).toISOString();
}

async function runJob({ environment, job }: { environment: EdgeRunEnvironment; job: DueEdgeJob }): Promise<JobStep> {
  const {
    language,
    promptVersion,
    model,
    edgeJobs,
    spendLedger,
    extractor,
    judgments,
    ownerIgnoredChunkKinds,
    windowSha256Of,
    sources,
    writer,
    clock,
    random,
    pause,
    ownerTimeZone,
    ownerEdgeCeiling,
  } = environment;
  const at = isoOf({ milliseconds: clock.now() });
  const running = nextEdgeJobStateOf({ state: EdgeJobState.Pending, event: EdgeJobEvent.Claim });
  await edgeJobs.claim({ id: job.id, at });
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
  const ceiling = await ownerEdgeCeiling.current();
  if (!isEligibleForEdges({ text: source.text, sensitivity: source.sensitivity, ceiling })) {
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
  const outcome = await judgeSourceChunksOf({
    sourceId: job.sourceId,
    text: source.text,
    language,
    promptVersion,
    model,
    judgedAt: at,
    ignoredKinds: await ownerIgnoredChunkKinds.current(),
    extractor,
    judgments,
    windowSha256Of,
  });
  if (outcome.costUsd > 0) {
    await spendLedger.record({
      provider: EDGE_SPEND_PROVIDER,
      day: localDayOf({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() }),
      costUsd: outcome.costUsd,
    });
  }
  if (outcome.status === ChunkRunStatus.Judged) {
    await writer.write({ sourceId: job.sourceId, edges: outcome.chunks.flatMap((chunk) => chunk.edges) });
    await Promise.all(outcome.chunks.map((chunk) => judgments.save(chunk.judgment)));
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Succeed }),
      attempts: job.attempts,
      lastError: null,
      costUsd: outcome.costUsd,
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
      costUsd: outcome.costUsd,
      at,
    });
    return JobStep.Continue;
  }
  if (outcome.reason === EdgeExtractionFailureReason.Unauthorized) {
    await edgeJobs.defer({ id: job.id, attempts: job.attempts, lastError: outcome.reason, at });
    return JobStep.Stop;
  }
  const attempts = job.attempts + 1;
  if (attempts >= EDGE_MAX_ATTEMPTS) {
    await edgeJobs.finish({
      id: job.id,
      state: nextEdgeJobStateOf({ state: running, event: EdgeJobEvent.Exhaust }),
      attempts,
      lastError: outcome.reason,
      costUsd: 0,
      at,
    });
    return JobStep.Continue;
  }
  await edgeJobs.defer({ id: job.id, attempts, lastError: outcome.reason, at });
  await pause({ milliseconds: edgeRetryDelayMillisecondsOf({ attempts, random }), signal: new AbortController().signal });
  return JobStep.Continue;
}

async function drainWaves({ environment }: { environment: EdgeRunEnvironment }): Promise<string | null> {
  const { edgeJobs, spendLedger, clock, ownerTimeZone } = environment;
  const timeZone = await ownerTimeZone.current();
  const day = localDayOf({ milliseconds: clock.now(), timeZone });
  const spentUsd = await spendLedger.spentOn({ provider: EDGE_SPEND_PROVIDER, day });
  if (spentUsd >= EDGE_DAILY_SPEND_LIMIT_USD)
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

export async function runEdgeSlice(environment: EdgeRunEnvironment): Promise<string | null> {
  const { edgeJobs, clock } = environment;
  const at = isoOf({ milliseconds: clock.now() });
  const staleBefore = isoOf({ milliseconds: clock.now() - EDGE_JOB_STALE_MILLISECONDS });
  await edgeJobs.resetStaleRunning({ staleBefore, at });
  await requeueOnPolicyChange({ environment, at });
  return drainWaves({ environment });
}
