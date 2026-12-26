import {
  SubmissionRefusal,
  SubmissionStatus,
  type Clock,
  type EdgeJobRepository,
  type OwnerEdgeCeiling,
  type RecordDigestPort,
} from '@akasha/core';
import { activeLeaseOf, leasedSourceOf, type EdgeClientRefusal } from './edge-client-lease';
import { submissionWindowsOf } from './edge-client-claim';
import { type ClaimedEdgeWindow } from './types/edge-client-claim.types';
import { type ChunkEdgeSourceReader } from './types/chunk-edge-runner.types';
import { instantOf } from './time';
import type { EdgeClientWindowOutcome } from './types/edge-client-window.types';

export async function edgeJobWindowOf({
  jobId,
  leaseId,
  index,
  edgeJobs,
  sources,
  ownerEdgeCeiling,
  clock,
  digest,
}: {
  jobId: number;
  leaseId: string;
  index: number;
  edgeJobs: EdgeJobRepository;
  sources: ChunkEdgeSourceReader;
  ownerEdgeCeiling: OwnerEdgeCeiling;
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<EdgeClientWindowOutcome> {
  const at = instantOf({ clock });
  const active = await activeLeaseOf({ edgeJobs, jobId, leaseId, at, clock });
  if ('refusal' in active) return { status: SubmissionStatus.Refused, refusal: active.refusal };
  const sourced = await leasedSourceOf({ leased: active.leased, at, edgeJobs, sources, ownerEdgeCeiling, digest });
  if ('refusal' in sourced) return { status: SubmissionStatus.Refused, refusal: sourced.refusal };
  const windows = await submissionWindowsOf({ text: sourced.source.text, digest });
  const window = windows.find((candidate) => candidate.windowIndex === index);
  if (window === undefined) return { status: SubmissionStatus.Refused, refusal: SubmissionRefusal.UnknownWindow };
  return { status: SubmissionStatus.Accepted, window: { index, text: window.window } };
}
