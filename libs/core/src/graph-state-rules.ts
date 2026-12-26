import { EDGE_MERGE_CANDIDATE_LABEL } from './constants';
import { CommitmentStatus, FactStatus } from './graph-enums';
import type {
  ActiveEdgeStatuses,
  ActiveFactStatuses,
  CurrentFactRule,
  EdgeAutoAcceptRule,
  OpenCommitmentStatuses,
  TimelineFactStatuses,
} from './types/graph-state-rules.types';

export function timelineFactStatusesOf(): TimelineFactStatuses {
  return { excludedStatuses: [FactStatus.Rejected] } as TimelineFactStatuses;
}

export function currentFactRuleOf(): CurrentFactRule {
  return { statuses: [FactStatus.Accepted], openEndedOnly: true } as CurrentFactRule;
}

export function openCommitmentStatusesOf(): OpenCommitmentStatuses {
  return { statuses: [CommitmentStatus.Open] } as OpenCommitmentStatuses;
}

export function activeFactStatusesOf(): ActiveFactStatuses {
  return { statuses: [FactStatus.Accepted] } as ActiveFactStatuses;
}

export function activeEdgeStatusesOf(): ActiveEdgeStatuses {
  return { statuses: [FactStatus.Accepted] } as ActiveEdgeStatuses;
}

export function edgeAutoAcceptRuleOf(): EdgeAutoAcceptRule {
  return { status: FactStatus.Proposed, excludedLabel: EDGE_MERGE_CANDIDATE_LABEL } as EdgeAutoAcceptRule;
}
