import type { SubmittedWindow, SubmissionStatus, SubmissionRefusal, EdgeJobState, EdgeRejection } from '@akasha/core';
import type { EdgeClientRefusal } from '../edge-client-lease';

export type EdgeClientSubmission = { jobId: number; leaseId: string; model: string; windows: SubmittedWindow[] };
export type EdgeClientSubmitOutcome =
  | { status: SubmissionStatus.Refused; refusal: EdgeClientRefusal | SubmissionRefusal }
  | { status: SubmissionStatus.Accepted; state: EdgeJobState; savedEdgeCount: number; rejections: EdgeRejection[] };
