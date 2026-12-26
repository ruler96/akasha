import { describe, expect, it } from 'vitest';
import { EDGE_MERGE_CANDIDATE_LABEL } from '../src/constants';
import { EdgeRejectionReason } from '../src/edge-extractor-port';
import { EnrichmentStatus, FactStatus } from '../src/graph-enums';
import { MediaJobStatus } from '../src/media-extraction';
import {
  currentFactRuleOf,
  edgeAutoAcceptRuleOf,
  enrichmentEligibilityOf,
  mediaPreparationActivityOf,
  sourceEligibilityOf,
  timelineFactStatusesOf,
  ungroundedClientJobPolicyOf,
  unverifiedSourceEligibilityOf,
} from '../src/graph-state-rules';
import type {
  EdgeAutoAcceptRule,
  EnrichmentEligibility,
  MediaPreparationActivity,
  SourceEligibility,
  TimelineFactStatuses,
  UngroundedClientJobPolicy,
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

  it('refuses an ungrounded job policy built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: UngroundedClientJobPolicy = { rejectionReason: EdgeRejectionReason.Unreadable };
    expect(handBuilt.rejectionReason).toBe(EdgeRejectionReason.Unreadable);
  });

  it('keeps only ungrounded client jobs as candidates for the ungrounded rerun', () => {
    expect(ungroundedClientJobPolicyOf()).toMatchObject({ rejectionReason: EdgeRejectionReason.Ungrounded });
  });

  it('refuses a source eligibility built by hand that lets injection through', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: SourceEligibility = { excludeSuperseded: true, excludeInjectionSuspected: false };
    expect(handBuilt.excludeInjectionSuspected).toBe(false);
  });

  it('refuses an enrichment eligibility built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: EnrichmentEligibility = { status: EnrichmentStatus.Pending, source: sourceEligibilityOf() };
    expect(handBuilt.status).toBe(EnrichmentStatus.Pending);
  });

  it('refuses a media preparation activity built by hand', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: MediaPreparationActivity = { jobStatus: MediaJobStatus.Pending, steps: [] };
    expect(handBuilt.steps).toEqual([]);
  });

  it('hides superseded and injection suspected sources from enrichment', () => {
    expect(enrichmentEligibilityOf()).toMatchObject({
      status: EnrichmentStatus.Pending,
      source: { excludeSuperseded: true, excludeInjectionSuspected: true },
    });
  });

  it('keeps injection suspected sources visible only to the unverified listing', () => {
    expect(sourceEligibilityOf()).toMatchObject({ excludeSuperseded: true, excludeInjectionSuspected: true });
    expect(unverifiedSourceEligibilityOf()).toMatchObject({ excludeSuperseded: true, excludeInjectionSuspected: false });
  });

  it('produces the media preparation activity for pending jobs', () => {
    expect(mediaPreparationActivityOf()).toMatchObject({ jobStatus: MediaJobStatus.Pending });
  });

  it('keeps merge candidates out of automatic acceptance', () => {
    expect(edgeAutoAcceptRuleOf()).toMatchObject({ status: FactStatus.Proposed, excludedLabel: EDGE_MERGE_CANDIDATE_LABEL });
  });
});
