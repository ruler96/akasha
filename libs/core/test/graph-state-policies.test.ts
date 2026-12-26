import { describe, expect, it } from 'vitest';
import { EDGE_MERGE_CANDIDATE_LABEL } from '../src/constants';
import { FactStatus } from '../src/graph-enums';
import { currentFactRuleOf, edgeAutoAcceptRuleOf, timelineFactStatusesOf } from '../src/graph-state-rules';
import type { EdgeAutoAcceptRule, TimelineFactStatuses } from '../src/types/graph-state-rules.types';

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
});
