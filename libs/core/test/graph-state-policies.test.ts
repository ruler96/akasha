import { describe, expect, it } from 'vitest';
import { ChunkKind, EDGE_MERGE_CANDIDATE_LABEL } from '../src/constants';
import { EdgeRejectionReason } from '../src/edge-extractor-port';
import { FactStatus } from '../src/graph-enums';
import {
  currentFactRuleOf,
  edgeAutoAcceptRuleOf,
  timelineFactStatusesOf,
  ungroundedClientJobPolicyOf,
  visibleOriginPolicyOf,
} from '../src/graph-state-rules';
import type {
  EdgeAutoAcceptRule,
  TimelineFactStatuses,
  UngroundedClientJobPolicy,
  VisibleOriginPolicy,
} from '../src/types/graph-state-rules.types';

describe('graph state policies are produced only by their core functions', () => {
  it('refuses a timeline policy built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: TimelineFactStatuses = { excludedStatuses: [] };
    expect(handBuilt.excludedStatuses).toEqual([]);
  });

  it('refuses an edge auto accept rule built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: EdgeAutoAcceptRule = { status: FactStatus.Proposed, excludedLabel: 'none' };
    expect(handBuilt.excludedLabel).toBe('none');
  });

  it('keeps rejected facts out of the timeline', () => {
    expect(timelineFactStatusesOf().excludedStatuses).toEqual([FactStatus.Rejected]);
  });

  it('keeps only open-ended accepted facts as current', () => {
    expect(currentFactRuleOf()).toMatchObject({ statuses: [FactStatus.Accepted], openEndedOnly: true });
  });

  it('keeps merge candidates out of automatic acceptance', () => {
    expect(edgeAutoAcceptRuleOf()).toMatchObject({ status: FactStatus.Proposed, excludedLabel: EDGE_MERGE_CANDIDATE_LABEL });
  });

  it('refuses an ungrounded job policy built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: UngroundedClientJobPolicy = { rejectionReason: EdgeRejectionReason.Unreadable };
    expect(handBuilt.rejectionReason).toBe(EdgeRejectionReason.Unreadable);
  });

  it('refuses a visible origin policy built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: VisibleOriginPolicy = { ignoredKinds: [], hidesInjectionSignalled: false };
    expect(handBuilt.hidesInjectionSignalled).toBe(false);
  });

  it('keeps only ungrounded client jobs as candidates for the ungrounded rerun', () => {
    expect(ungroundedClientJobPolicyOf()).toMatchObject({ rejectionReason: EdgeRejectionReason.Ungrounded });
  });

  it('hides injection signalled origins only when the owner ignores manipulation attempts', () => {
    expect(visibleOriginPolicyOf({ ignoredChunkKinds: [ChunkKind.ManipulationAttempt] })).toMatchObject({
      ignoredKinds: [ChunkKind.ManipulationAttempt],
      hidesInjectionSignalled: true,
    });
    expect(visibleOriginPolicyOf({ ignoredChunkKinds: [ChunkKind.Code] })).toMatchObject({
      ignoredKinds: [ChunkKind.Code],
      hidesInjectionSignalled: false,
    });
  });
});
