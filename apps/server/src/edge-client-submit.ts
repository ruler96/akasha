import {
  CHUNK_EDGE_PROMPT_VERSION,
  CHUNK_KIND_JUDGE_PROMPT_VERSION,
  EDGE_JOB_STALE_MILLISECONDS,
  EdgeJobEvent,
  EdgeJobState,
  SubmissionStatus,
  isEligibleForChunkJudgment,
  nextEdgeJobStateOf,
  submittedWindowsOf,
  type ChunkJudgment,
  type ChunkJudgmentRepository,
  type Clock,
  type EdgeJobRepository,
  type EdgeRejection,
  type LeasedEdgeJob,
  type OwnerEdgeCeiling,
  type OwnerIgnoredChunkKinds,
  type SubmissionRefusal,
  type SubmittedWindow,
  type UnitOfWork,
} from '@akasha/core';
import { isJobTextCurrentOf, type ChunkEdgeSourceReader, type EdgeWriter } from './chunk-edge-runner';
import { submissionWindowsOf } from './edge-client-claim';
import { instantOf } from './time';

enum EdgeClientRefusal {
  NotLeased = 'The edge job is not leased: it is done, missing or was never claimed',
  WrongLease = 'The lease does not match the edge job',
  Expired = 'The lease expired, the edge job is back in the queue',
  SourceNotCurrent = 'The source changed or is gone since the claim, the edge job is back in the queue',
  NotEligible = 'The source is no longer eligible for edge extraction, the edge job is back in the queue',
}

export type EdgeClientSubmission = { jobId: number; leaseId: string; model: string; windows: SubmittedWindow[] };

export type EdgeClientSubmitOutcome =
  | { status: SubmissionStatus.Refused; refusal: EdgeClientRefusal | SubmissionRefusal }
  | { status: SubmissionStatus.Accepted; state: EdgeJobState; savedEdgeCount: number; rejections: EdgeRejection[] };

function refusedOf({ refusal }: { refusal: EdgeClientRefusal | SubmissionRefusal }): EdgeClientSubmitOutcome {
  return { status: SubmissionStatus.Refused, refusal };
}

function leaseRefusalOf({ leased, leaseId }: { leased: LeasedEdgeJob | null; leaseId: string }): EdgeClientRefusal | null {
  if (leased === null) return EdgeClientRefusal.NotLeased;
  if (leased.leaseId !== leaseId) return EdgeClientRefusal.WrongLease;
  return null;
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
}): Promise<EdgeClientSubmitOutcome> {
  const { jobId, leaseId, model, windows: submitted } = submission;
  const at = instantOf({ clock });
  const leased = await edgeJobs.leasedJob({ id: jobId });
  const leaseRefusal = leaseRefusalOf({ leased, leaseId });
  if (leaseRefusal !== null) return refusedOf({ refusal: leaseRefusal });
  if (leased === null) return refusedOf({ refusal: EdgeClientRefusal.NotLeased });
  if (Date.parse(leased.leasedAt) + EDGE_JOB_STALE_MILLISECONDS <= clock.now()) {
    await edgeJobs.releaseLease({ id: jobId, at });
    return refusedOf({ refusal: EdgeClientRefusal.Expired });
  }
  const source = await sources.readSource({ sourceId: leased.sourceId });
  if (source === null || !(await isJobTextCurrentOf({ edgeJobs, job: leased, source }))) {
    await edgeJobs.releaseLease({ id: jobId, at });
    return refusedOf({ refusal: EdgeClientRefusal.SourceNotCurrent });
  }
  const isEligible = isEligibleForChunkJudgment({
    text: source.text,
    sensitivity: source.sensitivity,
    ceiling: await ownerEdgeCeiling.current(),
  });
  if (!isEligible) {
    await edgeJobs.releaseLease({ id: jobId, at });
    return refusedOf({ refusal: EdgeClientRefusal.NotEligible });
  }
  const outcome = submittedWindowsOf({
    sourceId: leased.sourceId,
    windows: await submissionWindowsOf({ text: source.text }),
    submitted,
    ignoredKinds: await ownerIgnoredChunkKinds.current(),
    model,
    judgePromptVersion: CHUNK_KIND_JUDGE_PROMPT_VERSION,
    extractionPromptVersion: CHUNK_EDGE_PROMPT_VERSION,
    judgedAt: at,
  });
  if (outcome.status === SubmissionStatus.Refused) return refusedOf({ refusal: outcome.refusal });
  const edgeOperations =
    outcome.chunks.length === 0 ? [] : await writer.operationsOf({ sourceId: leased.sourceId, chunks: outcome.chunks, isComplete: true });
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
      edgeJobs.finishOperation({ id: jobId, state, attempts: leased.attempts, lastError: null, costUsd: 0, at }),
    ],
  });
  return {
    status: SubmissionStatus.Accepted,
    state,
    savedEdgeCount: outcome.chunks.reduce((total, chunk) => total + chunk.edges.length, 0),
    rejections: outcome.rejections,
  };
}
