import {
  EDGE_JOB_STALE_MILLISECONDS,
  isEligibleForChunkJudgment,
  type Clock,
  type EdgeJobRepository,
  type LeasedEdgeJob,
  type OwnerEdgeCeiling,
  type RecordDigestPort,
} from '@akasha/core';
import { isJobTextCurrentOf } from './chunk-edge-runner';
import { type ChunkEdgeSource } from './types/chunk-edge-runner.types';
import { type ChunkEdgeSourceReader } from './chunk-edge-source-reader-port';

export enum EdgeClientRefusal {
  NotLeased = 'The edge job is not leased: it is done, missing or was never claimed',
  WrongLease = 'The lease does not match the edge job',
  Expired = 'The lease expired, the edge job is back in the queue',
  SourceNotCurrent = 'The source changed or is gone since the claim, the edge job is back in the queue',
  NotEligible = 'The source is no longer eligible for edge extraction, the edge job is back in the queue',
}

export function leaseRefusalOf({ leased, leaseId }: { leased: LeasedEdgeJob | null; leaseId: string }): EdgeClientRefusal | null {
  if (leased === null) return EdgeClientRefusal.NotLeased;
  if (leased.leaseId !== leaseId) return EdgeClientRefusal.WrongLease;
  return null;
}

export async function activeLeaseOf({
  edgeJobs,
  jobId,
  leaseId,
  at,
  clock,
}: {
  edgeJobs: EdgeJobRepository;
  jobId: number;
  leaseId: string;
  at: string;
  clock: Clock;
}): Promise<{ refusal: EdgeClientRefusal } | { leased: LeasedEdgeJob }> {
  const leased = await edgeJobs.leasedJob({ id: jobId });
  if (leased === null) return { refusal: EdgeClientRefusal.NotLeased };
  if (leased.leaseId !== leaseId) return { refusal: EdgeClientRefusal.WrongLease };
  if (Date.parse(leased.leasedAt) + EDGE_JOB_STALE_MILLISECONDS <= clock.now()) {
    await edgeJobs.releaseLease({ id: jobId, at });
    return { refusal: EdgeClientRefusal.Expired };
  }
  return { leased };
}

export async function leasedSourceOf({
  leased,
  at,
  edgeJobs,
  sources,
  ownerEdgeCeiling,
  digest,
}: {
  leased: LeasedEdgeJob;
  at: string;
  edgeJobs: EdgeJobRepository;
  sources: ChunkEdgeSourceReader;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  digest: RecordDigestPort;
}): Promise<{ refusal: EdgeClientRefusal } | { source: ChunkEdgeSource }> {
  const source = await sources.readSource({ sourceId: leased.sourceId });
  if (source === null || !(await isJobTextCurrentOf({ edgeJobs, job: leased, source, digest }))) {
    await edgeJobs.releaseLease({ id: leased.id, at });
    return { refusal: EdgeClientRefusal.SourceNotCurrent };
  }
  const ceiling = await ownerEdgeCeiling.current();
  if (!isEligibleForChunkJudgment({ text: source.text, sensitivity: source.sensitivity, ceiling })) {
    await edgeJobs.releaseLease({ id: leased.id, at });
    return { refusal: EdgeClientRefusal.NotEligible };
  }
  return { source };
}
