import type {
  CorrectFactRequest,
  ReviewFactRequest,
  ReviewEdgeRequest,
  LinkIdentityRequest,
  ForgetSourceRequest,
  NewEdgeRequest,
  SubmitClassificationRequest,
  ProposedFactsRequest,
  InformedDateRequest,
  InformedCommitmentRequest,
  CompleteQueueRequest,
} from './types/graph-repository.types';
import type { WriteOperation } from './types/unit-of-work.types';
import type { EdgeAutoAcceptRule } from './types/graph-state-rules.types';

type AcceptAutomaticallyRequest = { limit: number; rule: EdgeAutoAcceptRule };

export type GraphRepository = {
  correctFactOperation(request: CorrectFactRequest): WriteOperation;
  reviewFactOperation(request: ReviewFactRequest): WriteOperation;
  reviewEdgeOperation(request: ReviewEdgeRequest): WriteOperation;
  acceptAutomaticallyOperation(request: AcceptAutomaticallyRequest): WriteOperation;
  linkIdentityOperation(request: LinkIdentityRequest): WriteOperation;
  forgetSourceOperation(request: ForgetSourceRequest): WriteOperation;
  submitClassificationOperation(request: SubmitClassificationRequest): WriteOperation;
  proposedFactsOperation(request: ProposedFactsRequest): WriteOperation;
  insertEdgeOperation(request: NewEdgeRequest): WriteOperation;
  informedDateOperation(request: InformedDateRequest): WriteOperation;
  informedCommitmentOperation(request: InformedCommitmentRequest): WriteOperation;
  completeQueueOperation(request: CompleteQueueRequest): WriteOperation;
};
