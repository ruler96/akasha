import type { ChunkKind } from '../constants';
import type { EdgeRejectionReason } from '../edge-extractor-port';
import type { CommitmentStatus, EnrichmentStatus, FactStatus } from '../graph-enums';
import type { MediaJobStatus } from '../media-extraction';
import type { MediaPreparationStatus } from '../media-preparation';

declare const stateRuleBrand: unique symbol;

type StateRule<Kind extends string> = { readonly [stateRuleBrand]: Kind };

export type TimelineFactStatuses = StateRule<'timelineFactStatuses'> & { excludedStatuses: FactStatus[] };

export type CurrentFactRule = StateRule<'currentFactRule'> & { statuses: FactStatus[]; openEndedOnly: boolean };

export type OpenCommitmentStatuses = StateRule<'openCommitmentStatuses'> & { statuses: CommitmentStatus[] };

export type ActiveFactStatuses = StateRule<'activeFactStatuses'> & { statuses: FactStatus[] };

export type ActiveEdgeStatuses = StateRule<'activeEdgeStatuses'> & { statuses: FactStatus[] };

export type EdgeAutoAcceptRule = StateRule<'edgeAutoAcceptRule'> & { status: FactStatus; excludedLabel: string };

export type SourceEligibility = StateRule<'sourceEligibility'> & { excludeSuperseded: boolean; excludeInjectionSuspected: boolean };

export type EnrichmentEligibility = StateRule<'enrichmentEligibility'> & { status: EnrichmentStatus; source: SourceEligibility };

type MediaPreparationStep = { status: MediaPreparationStatus; requiresUploadedBytes: boolean };

export type MediaPreparationActivity = StateRule<'mediaPreparationActivity'> & {
  jobStatus: MediaJobStatus;
  steps: MediaPreparationStep[];
};

export type UngroundedClientJobPolicy = StateRule<'ungroundedClientJobPolicy'> & { rejectionReason: EdgeRejectionReason; costUsd: number };

export type VisibleOriginPolicy = StateRule<'visibleOrigin'> & { ignoredKinds: ChunkKind[]; hidesInjectionSignalled: boolean };
