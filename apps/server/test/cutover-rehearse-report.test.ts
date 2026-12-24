import { ExportRecordKind } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import {
  RehearsalRelation,
  isPassingOf,
  kindCountsOf,
  relationsOf,
  reportLinesOf,
  windowedOriginsWithoutVersionOf,
  type ExportCounts,
  type KindCounts,
  type RehearsalDatabase,
} from '../scripts/cutover-rehearse-report';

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

function databaseOf({ columns, total }: { columns: string[]; total: number }): RehearsalDatabase {
  return {
    prepare: () => ({
      all: () => columns.map((name) => ({ name })),
      get: () => ({ total }),
    }),
  };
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
    const relations = relationsOf({ before: BEFORE, after: AFTER });
    expect(isPassingOf({ relations })).toBe(true);
  });

  it('fails the entity relation when entities are lost without a redirect', () => {
    const relations = relationsOf({ before: BEFORE, after: { ...AFTER, [ExportRecordKind.Entity]: 3 } });
    expect(relations[RehearsalRelation.Entity]).toBe(false);
    expect(isPassingOf({ relations })).toBe(false);
  });

  it('accepts one fewer entity for each redirect the trunk creates', () => {
    const relations = relationsOf({
      before: BEFORE,
      after: { ...AFTER, [ExportRecordKind.Entity]: 3, [ExportRecordKind.EntityRedirect]: 1 },
    });
    expect(relations[RehearsalRelation.Entity]).toBe(true);
  });

  it('fails the edge relation when an edge is neither kept nor archived', () => {
    const relations = relationsOf({ before: BEFORE, after: { ...AFTER, [ExportRecordKind.Edge]: 1 } });
    expect(relations[RehearsalRelation.Edge]).toBe(false);
  });

  it('counts an archived edge as still present', () => {
    const relations = relationsOf({
      before: BEFORE,
      after: { ...AFTER, [ExportRecordKind.Edge]: 1, [ExportRecordKind.MergedEdgeArchive]: 1 },
    });
    expect(relations[RehearsalRelation.Edge]).toBe(true);
  });
});

describe('windowedOriginsWithoutVersionOf', () => {
  it('reports the count when the trunk has the prompt version column', () => {
    const database = databaseOf({ columns: ['id', 'window_index', 'prompt_version'], total: 3 });
    expect(windowedOriginsWithoutVersionOf({ database })).toBe(3);
  });

  it('reports the column as absent when the trunk does not have it', () => {
    const database = databaseOf({ columns: ['id', 'window_index'], total: 3 });
    expect(windowedOriginsWithoutVersionOf({ database })).toBeNull();
  });
});

describe('reportLinesOf', () => {
  it('prints only counts and verdicts', () => {
    const lines = reportLinesOf({
      result: { before: BEFORE, after: AFTER, originsAcrossBoxes: 0, windowedWithoutVersion: null },
    });
    expect(lines).toContain('relation entity: ok');
    expect(lines).toContain('origins across boxes: 0');
    expect(lines).toContain('windowed origins without prompt_version: column absent');
    expect(lines.join('\n')).not.toMatch(/Marta|Brisa/);
  });
});
