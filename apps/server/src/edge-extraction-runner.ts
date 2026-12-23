import {
  EDGE_CONCURRENCY,
  EDGE_DAILY_SPEND_LIMIT_USD,
  EDGE_JOB_STALE_MILLISECONDS,
  EDGE_MAX_ATTEMPTS,
  EDGE_SPEND_PROVIDER,
  EdgeExtractionFailureReason,
  EdgeJobEvent,
  EdgeJobState,
  EdgeRunStatus,
  Sensitivity,
  VerificationLanguage,
  edgeRetryDelayMillisecondsOf,
  localDayOf,
  extractEdgesOf,
  isEligibleForEdges,
  nextEdgeJobStateOf,
  nextLocalMidnightMilliseconds,
  type Clock,
  type DueEdgeJob,
  type EdgeExtractor,
  type EdgeJobRepository,
  type OwnerEdgeCeiling,
  type OwnerTimeZone,
  type Pause,
  type ProposedEdge,
  type Random,
  type SpendLedger,
} from '@akasha/core';
import { contentHashOf } from './source-intake';

export type EdgeSource = { text: string; contentHash: string; sensitivity: Sensitivity; injectionSuspected: boolean };

export type EdgeSourceReader = { readSource: ({ sourceId }: { sourceId: string }) => Promise<EdgeSource | null> };

export type EdgeWriter = { write: ({ sourceId, edges }: { sourceId: string; edges: ProposedEdge[] }) => Promise<void> };

const EDGE_SOURCE_MISSING_ERROR = 'source not found';

enum JobStep {
  Continue = 'Continue',
  Stop = 'Stop',
}

type EdgeRunEnvironment = {
  language: VerificationLanguage;
  edgeJobs: EdgeJobRepository;
  spendLedger: SpendLedger;
  extractor: EdgeExtractor;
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
  const { language, edgeJobs, spendLedger, extractor, sources, writer, clock, random, pause, ownerTimeZone, ownerEdgeCeiling } =
    environment;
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
  const isCurrentText = job.contentSha256 === contentHashOf({ text: source.text }) || job.contentSha256 === source.contentHash;
  if (!isCurrentText) {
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
  if (!isEligibleForEdges({ text: source.text, sensitivity: source.sensitivity, ceiling, injectionSuspected: source.injectionSuspected })) {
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
  const outcome = await extractEdgesOf({ extractor, text: source.text, language });
  if (outcome.status === EdgeRunStatus.Extracted) {
    await spendLedger.record({
      provider: EDGE_SPEND_PROVIDER,
      day: localDayOf({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() }),
      costUsd: outcome.costUsd,
    });
    await writer.write({ sourceId: job.sourceId, edges: outcome.edges });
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

export async function runEdgeSlice({
  language,
  edgeJobs,
  spendLedger,
  extractor,
  sources,
  writer,
  clock,
  random,
  pause,
  ownerTimeZone,
  ownerEdgeCeiling,
}: EdgeRunEnvironment): Promise<string | null> {
  const at = isoOf({ milliseconds: clock.now() });
  const staleBefore = isoOf({ milliseconds: clock.now() - EDGE_JOB_STALE_MILLISECONDS });
  await edgeJobs.resetStaleRunning({ staleBefore, at });
  return drainWaves({
    environment: { language, edgeJobs, spendLedger, extractor, sources, writer, clock, random, pause, ownerTimeZone, ownerEdgeCeiling },
  });
}
