import type { SubmissionStatus, SubmissionRefusal } from '@akasha/core';
import type { EdgeClientRefusal } from '../edge-client-lease';
import type { ClaimedEdgeWindow } from './edge-client-claim.types';

export type EdgeClientWindowOutcome =
  | { status: SubmissionStatus.Refused; refusal: EdgeClientRefusal | SubmissionRefusal }
  | { status: SubmissionStatus.Accepted; window: ClaimedEdgeWindow };
