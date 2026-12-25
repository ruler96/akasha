import {
  EdgeJobEvent,
  EdgeJobState,
  isEligibleForChunkJudgment,
  nextEdgeJobStateOf,
  redactedTextOf,
  Sensitivity,
  textWindowsOf,
  type ChunkKind,
  type EdgeJobRepository,
  type LeasedEdgeJob,
  type OwnerEdgeCeiling,
  type SubmissionWindow,
  type VerificationLanguage,
} from '@akasha/core';
import { isJobTextCurrentOf, type ChunkEdgeSourceReader } from './chunk-edge-runner';
import { EDGE_SOURCE_MISSING_ERROR } from './constants';
import { sha256Hex } from './sha256-hex';

type ClaimedEdgeWindow = { index: number; text: string };

export type ClaimedEdgeJob = {
  jobId: number;
  leaseId: string;
  sourceId: string;
  language: VerificationLanguage;
  ignoredKinds: ChunkKind[];
  windows: ClaimedEdgeWindow[];
  instructions: string;
};

export type ClientEdgePromptOf = ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => string;

export async function submissionWindowsOf({ text }: { text: string }): Promise<SubmissionWindow[]> {
  const windows = textWindowsOf({ text: redactedTextOf({ text }) });
  return Promise.all(
    windows.map(async (window, windowIndex) => ({ windowIndex, window, windowSha256: await sha256Hex({ text: window }) })),
  );
}

async function finishJobOf({
  edgeJobs,
  job,
  state,
  lastError,
  at,
}: {
  edgeJobs: EdgeJobRepository;
  job: LeasedEdgeJob;
  state: EdgeJobState;
  lastError: string | null;
  at: string;
}): Promise<null> {
  await edgeJobs.finish({ id: job.id, state, attempts: job.attempts, lastError, costUsd: 0, at });
  return null;
}

async function claimedJobOf({
  job,
  language,
  ignoredKinds,
  ceiling,
  edgeJobs,
  sources,
  at,
  clientPromptOf,
}: {
  job: LeasedEdgeJob;
  language: VerificationLanguage;
  ignoredKinds: ChunkKind[];
  ceiling: Sensitivity;
  edgeJobs: EdgeJobRepository;
  sources: ChunkEdgeSourceReader;
  at: string;
  clientPromptOf: ClientEdgePromptOf;
}): Promise<ClaimedEdgeJob | null> {
  const running = nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Exhaust });
  const source = await sources.readSource({ sourceId: job.sourceId });
  if (source === null)
    return finishJobOf({
      edgeJobs,
      job,
      state: running,
      lastError: EDGE_SOURCE_MISSING_ERROR,
      at,
    });
  const isEligible = isEligibleForChunkJudgment({ text: source.text, sensitivity: source.sensitivity, ceiling });
  if (!isEligible || !(await isJobTextCurrentOf({ edgeJobs, job, source })))
    return finishJobOf({
      edgeJobs,
      job,
      state: nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Succeed }),
      lastError: null,
      at,
    });
  const windows = await submissionWindowsOf({ text: source.text });
  return {
    jobId: job.id,
    leaseId: job.leaseId,
    sourceId: job.sourceId,
    language,
    ignoredKinds,
    windows: windows.map(({ windowIndex, window }) => ({ index: windowIndex, text: window })),
    instructions: clientPromptOf({ ignoredKinds }),
  };
}

export async function claimEdgeJobsOf({
  limit,
  leaseId,
  at,
  language,
  ignoredKinds,
  edgeJobs,
  sources,
  ownerEdgeCeiling,
  clientPromptOf,
}: {
  limit: number;
  leaseId: string;
  at: string;
  language: VerificationLanguage;
  ignoredKinds: ChunkKind[];
  edgeJobs: EdgeJobRepository;
  sources: ChunkEdgeSourceReader;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  clientPromptOf: ClientEdgePromptOf;
}): Promise<ClaimedEdgeJob[]> {
  const leasedJobs = await edgeJobs.leaseDue({ limit, leaseId, at });
  const ceiling = await ownerEdgeCeiling.current();
  const claimed = await Promise.all(
    leasedJobs.map((job) => claimedJobOf({ job, language, ignoredKinds, ceiling, edgeJobs, sources, at, clientPromptOf })),
  );
  return claimed.flatMap((job) => (job === null ? [] : [job]));
}
