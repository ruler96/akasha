import { EdgeJobState, SubmissionRefusal, SubmissionStatus, type EdgeRejection, type SubmittedWindow } from '@akasha/core';
import { EdgeClientRefusal } from '../edge-client-lease';

export type EdgeClientSubmission = { jobId: number; leaseId: string; model: string; windows: SubmittedWindow[] };

export type EdgeClientSubmitOutcome =
  | { status: SubmissionStatus.Refused; refusal: EdgeClientRefusal | SubmissionRefusal }
  | { status: SubmissionStatus.Accepted; state: EdgeJobState; savedEdgeCount: number; rejections: EdgeRejection[] };
