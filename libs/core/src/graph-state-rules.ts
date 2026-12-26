import { ChunkKind, EDGE_MERGE_CANDIDATE_LABEL, UNGROUNDED_CLIENT_JOB_COST_USD } from './constants';
import { EdgeRejectionReason } from './edge-extractor-port';
import { CommitmentStatus, EnrichmentStatus, FactStatus } from './graph-enums';
import { MediaJobStatus } from './media-extraction';
import { MediaPreparationStatus } from './media-preparation';
import type {
  ActiveEdgeStatuses,
  ActiveFactStatuses,
  CurrentFactRule,
  EdgeAutoAcceptRule,
  EnrichmentEligibility,
  MediaPreparationActivity,
  OpenCommitmentStatuses,
  SourceEligibility,
  TimelineFactStatuses,
  UngroundedClientJobPolicy,
  VisibleOriginPolicy,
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

export function sourceEligibilityOf(): SourceEligibility {
  return { excludeSuperseded: true, excludeInjectionSuspected: true } as SourceEligibility;
}

export function unverifiedSourceEligibilityOf(): SourceEligibility {
  return { excludeSuperseded: true, excludeInjectionSuspected: false } as SourceEligibility;
}

export function enrichmentEligibilityOf(): EnrichmentEligibility {
  return { status: EnrichmentStatus.Pending, source: sourceEligibilityOf() } as EnrichmentEligibility;
}

export function mediaPreparationActivityOf(): MediaPreparationActivity {
  return {
    jobStatus: MediaJobStatus.Pending,
    steps: [
      { status: MediaPreparationStatus.Running, requiresUploadedBytes: false },
      { status: MediaPreparationStatus.Pending, requiresUploadedBytes: true },
    ],
  } as MediaPreparationActivity;
}

export function ungroundedClientJobPolicyOf(): UngroundedClientJobPolicy {
  return { rejectionReason: EdgeRejectionReason.Ungrounded, costUsd: UNGROUNDED_CLIENT_JOB_COST_USD } as UngroundedClientJobPolicy;
}

export function visibleOriginPolicyOf({ ignoredChunkKinds }: { ignoredChunkKinds: ChunkKind[] }): VisibleOriginPolicy {
  return {
    ignoredKinds: ignoredChunkKinds,
    hidesInjectionSignalled: ignoredChunkKinds.includes(ChunkKind.ManipulationAttempt),
  } as VisibleOriginPolicy;
}
