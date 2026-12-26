import { ChunkKind, ExportRecordKind } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import {
  RehearsalRelation,
  ignoredEdgeCountOf,
  isPassingOf,
  kindCountsOf,
  relationsOf,
  reportLinesOf,
} from '../scripts/cutover-rehearse-report';
import { type ExportCounts, type KindCounts, type RehearsalResult } from '../scripts/types/cutover-rehearse-report.types';

const MAIN_COUNTS: ExportCounts = {
  [ExportRecordKind.Entity]: 4,
  [ExportRecordKind.Edge]: 2,
  [ExportRecordKind.Fact]: 2,
  [ExportRecordKind.Commitment]: 1,
};

const TRUNK_COUNTS: ExportCounts = {
  [ExportRecordKind.Entity]: 4,
  [ExportRecordKind.EntityName]: 4,
  [ExportRecordKind.EntityRedirect]: 0,
  [ExportRecordKind.Edge]: 2,
  [ExportRecordKind.MergedEdgeArchive]: 0,
  [ExportRecordKind.Fact]: 2,
  [ExportRecordKind.Commitment]: 1,
};

const BEFORE: KindCounts = kindCountsOf({ exportCounts: MAIN_COUNTS, mayBeAbsent: true });
const AFTER: KindCounts = kindCountsOf({ exportCounts: TRUNK_COUNTS, mayBeAbsent: false });

const PASSING_RESULT: RehearsalResult = {
  before: BEFORE,
  after: AFTER,
  crossBoxBefore: 0,
  crossBoxAfter: 0,
  ignoredBefore: 0,
  ignoredAfter: 0,
  ownedAcrossBoxesAfter: 0,
  sharedEvidenceAfter: 0,
  sameLabelAfter: 0,
  windowedWithoutVersion: null,
};

function resultOf(overrides: Partial<RehearsalResult>): RehearsalResult {
  return { ...PASSING_RESULT, ...overrides };
}

describe('kindCountsOf', () => {
  it('counts a kind the main export does not know as zero', () => {
    expect(BEFORE[ExportRecordKind.EntityName]).toBe(0);
    expect(BEFORE[ExportRecordKind.Entity]).toBe(4);
  });

  it('refuses a kind the trunk export does not report', () => {
    expect(() => kindCountsOf({ exportCounts: MAIN_COUNTS, mayBeAbsent: false })).toThrow('The export reports no count for entity_name');
  });
});

describe('relationsOf', () => {
  it('passes when the trunk keeps every count of the main export', () => {
    expect(isPassingOf({ relations: relationsOf({ result: PASSING_RESULT }) })).toBe(true);
  });

  it('fails the entity relation when entities are lost without a redirect', () => {
    const relations = relationsOf({ result: resultOf({ after: { ...AFTER, [ExportRecordKind.Entity]: 3 } }) });
    expect(relations[RehearsalRelation.Entity]).toBe(false);
    expect(isPassingOf({ relations })).toBe(false);
  });

  it('accepts one fewer entity for each redirect the trunk creates', () => {
    const relations = relationsOf({
      result: resultOf({ after: { ...AFTER, [ExportRecordKind.Entity]: 3, [ExportRecordKind.EntityRedirect]: 1 } }),
    });
    expect(relations[RehearsalRelation.Entity]).toBe(true);
  });

  it('accepts regrouped edges up to the cross-box origins before the cut-over', () => {
    const relations = relationsOf({ result: resultOf({ after: { ...AFTER, [ExportRecordKind.Edge]: 3 }, crossBoxBefore: 1 }) });
    expect(relations[RehearsalRelation.Edge]).toBe(true);
  });

  it('fails the edge relation when edges are regrouped without any cross-box origin before', () => {
    const relations = relationsOf({ result: resultOf({ after: { ...AFTER, [ExportRecordKind.Edge]: 3 }, crossBoxBefore: 0 }) });
    expect(relations[RehearsalRelation.Edge]).toBe(false);
  });

  it('fails the edge relation when edges are lost and not archived', () => {
    const relations = relationsOf({ result: resultOf({ after: { ...AFTER, [ExportRecordKind.Edge]: 1 } }) });
    expect(relations[RehearsalRelation.Edge]).toBe(false);
  });

  it('counts an archived edge as still present', () => {
    const relations = relationsOf({
      result: resultOf({ after: { ...AFTER, [ExportRecordKind.Edge]: 1, [ExportRecordKind.MergedEdgeArchive]: 1 } }),
    });
    expect(relations[RehearsalRelation.Edge]).toBe(true);
  });

  it('fails when an origin still crosses boxes after the cut-over', () => {
    const relations = relationsOf({ result: resultOf({ crossBoxAfter: 1 }) });
    expect(relations[RehearsalRelation.OriginsAcrossBoxes]).toBe(false);
  });

  it('fails when an edge is still owned by a source from another box', () => {
    const relations = relationsOf({ result: resultOf({ ownedAcrossBoxesAfter: 1 }) });
    expect(relations[RehearsalRelation.EdgesOwnedAcrossBoxes]).toBe(false);
  });

  it('fails when an edge in another box shares evidence with an edge', () => {
    const relations = relationsOf({ result: resultOf({ sharedEvidenceAfter: 1 }) });
    expect(relations[RehearsalRelation.SharedEvidenceAcrossBoxes]).toBe(false);
  });

  it('fails when the ignored edge count changes across the move', () => {
    const relations = relationsOf({ result: resultOf({ ignoredBefore: 2, ignoredAfter: 1 }) });
    expect(relations[RehearsalRelation.IgnoredEdges]).toBe(false);
  });
});

describe('ignoredEdgeCountOf', () => {
  it('counts judged edges whose kind is ignored by the owner', () => {
    const tallies = [
      { kind: ChunkKind.Code, injectionSignal: false, count: 2 },
      { kind: ChunkKind.Legal, injectionSignal: false, count: 5 },
    ];
    expect(ignoredEdgeCountOf({ tallies, ignoredKinds: [ChunkKind.Code] })).toBe(2);
  });
});

describe('reportLinesOf', () => {
  it('prints only counts and verdicts', () => {
    const lines = reportLinesOf({ result: PASSING_RESULT }).join('\n');
    expect(lines).toContain('relation entity: ok');
    expect(lines).toContain('origins across boxes: before 0, after 0');
    expect(lines).toContain('ignored edges: before 0, after 0');
    expect(lines).toContain('edges owned across boxes after: 0');
    expect(lines).toContain('windowed origins without prompt_version: column absent');
    expect(lines).not.toMatch(/Marta|Brisa/);
  });
});
