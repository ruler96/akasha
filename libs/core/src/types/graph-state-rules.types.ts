import type { CommitmentStatus, FactStatus } from '../graph-enums';

declare const stateRuleBrand: unique symbol;

type StateRule<Kind extends string> = { readonly [stateRuleBrand]: Kind };

export type TimelineFactStatuses = StateRule<'timelineFactStatuses'> & { excludedStatuses: FactStatus[] };

export type CurrentFactRule = StateRule<'currentFactRule'> & { statuses: FactStatus[]; openEndedOnly: boolean };

export type OpenCommitmentStatuses = StateRule<'openCommitmentStatuses'> & { statuses: CommitmentStatus[] };

export type ActiveFactStatuses = StateRule<'activeFactStatuses'> & { statuses: FactStatus[] };

export type ActiveEdgeStatuses = StateRule<'activeEdgeStatuses'> & { statuses: FactStatus[] };

export type EdgeAutoAcceptRule = StateRule<'edgeAutoAcceptRule'> & { status: FactStatus; excludedLabel: string };
