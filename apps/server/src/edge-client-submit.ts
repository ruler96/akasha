import {
  CHUNK_EDGE_PROMPT_VERSION,
  CHUNK_KIND_JUDGE_PROMPT_VERSION,
  EdgeJobEvent,
  EdgeJobState,
  SubmissionRefusal,
  SubmissionStatus,
  nextEdgeJobStateOf,
  submittedWindowsOf,
  type ChunkJudgment,
  type ChunkJudgmentRepository,
  type Clock,
  type EdgeJobRepository,
  type EdgeRejection,
  type OwnerEdgeCeiling,
  type OwnerIgnoredChunkKinds,
  type SubmittedWindow,
  type UnitOfWork,
  type RecordDigestPort,
} from '@akasha/core';
import type { ChunkEdgeSourceReader, EdgeWriter } from './chunk-edge-runner';
import { submissionWindowsOf } from './edge-client-claim';
import { EdgeClientRefusal, activeLeaseOf, leaseRefusalOf, leasedSourceOf } from './edge-client-lease';
import { instantOf } from './time';

export type EdgeClientSubmission = { jobId: number; leaseId: string; model: string; windows: SubmittedWindow[] };

export type EdgeClientSubmitOutcome =
  | { status: SubmissionStatus.Refused; refusal: EdgeClientRefusal | SubmissionRefusal }
  | { status: SubmissionStatus.Accepted; state: EdgeJobState; savedEdgeCount: number; rejections: EdgeRejection[] };

function refusedOf({ refusal }: { refusal: EdgeClientRefusal | SubmissionRefusal }): EdgeClientSubmitOutcome {
  return { status: SubmissionStatus.Refused, refusal };
}

async function unsavedJudgmentsOf({
  judgments,
  candidates,
}: {
  judgments: ChunkJudgmentRepository;
  candidates: ChunkJudgment[];
}): Promise<ChunkJudgment[]> {
  const unsaved = await Promise.all(candidates.map(async (candidate) => ((await judgments.find(candidate)) === null ? [candidate] : [])));
  return unsaved.flat();
}

export async function submitEdgeJobOf({
  submission,
  edgeJobs,
  sources,
  ownerEdgeCeiling,
  ownerIgnoredChunkKinds,
  judgments,
  unitOfWork,
  writer,
  clock,
  digest,
}: {
  submission: EdgeClientSubmission;
  edgeJobs: EdgeJobRepository;
  sources: ChunkEdgeSourceReader;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  ownerIgnoredChunkKinds: OwnerIgnoredChunkKinds;
  judgments: ChunkJudgmentRepository;
  unitOfWork: UnitOfWork;
  writer: EdgeWriter;
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<EdgeClientSubmitOutcome> {
  const { jobId, leaseId, model, windows: submitted } = submission;
  const at = instantOf({ clock });
  const active = await activeLeaseOf({ edgeJobs, jobId, leaseId, at, clock });
  if ('refusal' in active) return refusedOf({ refusal: active.refusal });
  const sourced = await leasedSourceOf({ leased: active.leased, at, edgeJobs, sources, ownerEdgeCeiling, digest });
  if ('refusal' in sourced) return refusedOf({ refusal: sourced.refusal });
  const outcome = submittedWindowsOf({
    sourceId: active.leased.sourceId,
    windows: await submissionWindowsOf({ text: sourced.source.text, digest }),
    submitted,
    ignoredKinds: await ownerIgnoredChunkKinds.current(),
    model,
    judgePromptVersion: CHUNK_KIND_JUDGE_PROMPT_VERSION,
    extractionPromptVersion: CHUNK_EDGE_PROMPT_VERSION,
    judgedAt: at,
  });
  const isUngroundedRefusal = outcome.status === SubmissionStatus.Refused && outcome.refusal === SubmissionRefusal.AllEdgesUngrounded;
  if (isUngroundedRefusal) await edgeJobs.releaseLease({ id: jobId, at });
  if (outcome.status === SubmissionStatus.Refused) return refusedOf({ refusal: outcome.refusal });
  const edgeOperations =
    outcome.chunks.length === 0
      ? []
      : await writer.operationsOf({ sourceId: active.leased.sourceId, chunks: outcome.chunks, isComplete: true });
  const newJudgments = await unsavedJudgmentsOf({ judgments, candidates: outcome.judgments });
  const stillLeaseRefusal = leaseRefusalOf({ leased: await edgeJobs.leasedJob({ id: jobId }), leaseId });
  if (stillLeaseRefusal !== null) return refusedOf({ refusal: stillLeaseRefusal });
  const state = nextEdgeJobStateOf({
    state: EdgeJobState.Running,
    event: outcome.isAllIgnored ? EdgeJobEvent.Skip : EdgeJobEvent.Succeed,
  });
  await unitOfWork.commit({
    operations: [
      ...edgeOperations,
      ...newJudgments.map((judgment) => judgments.saveOperation(judgment)),
      ...outcome.rejections.map((rejection) => edgeJobs.rejectionOperation({ edgeJobId: jobId, rejection })),
      edgeJobs.finishOperation({ id: jobId, state, attempts: active.leased.attempts, lastError: null, costUsd: 0, at }),
    ],
  });
  return {
    status: SubmissionStatus.Accepted,
    state,
    savedEdgeCount: outcome.chunks.reduce((total, chunk) => total + chunk.edges.length, 0),
    rejections: outcome.rejections,
  };
}
