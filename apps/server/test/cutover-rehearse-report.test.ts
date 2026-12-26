import { ChunkKind, ExportRecordKind } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createOwner } from './owners';
import { withBrain } from './adapters/brain';
import {
  sameLabelAcrossBoxesStatementOf,
  sharedEvidenceAcrossBoxesStatementOf,
  RehearsalRelation,
  countOf,
  ignoredEdgeCountOf,
  isPassingOf,
  kindCountsOf,
  relationsOf,
  reportLinesOf,
  windowedOriginsWithoutVersionOf,
} from '../scripts/cutover-rehearse-report';
import {
  type ExportCounts,
  type KindCounts,
  type RehearsalDatabase,
  type RehearsalResult,
} from '../scripts/types/cutover-rehearse-report.types';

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

describe('countOf', () => {
  it('reads the total of the statement', () => {
    expect(countOf({ database: databaseOf({ columns: [], total: 2 }), statement: 'SELECT 2 AS total' })).toBe(2);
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
    const lines = reportLinesOf({ result: PASSING_RESULT }).join('\n');
    expect(lines).toContain('relation entity: ok');
    expect(lines).toContain('origins across boxes: before 0, after 0');
    expect(lines).toContain('ignored edges: before 0, after 0');
    expect(lines).toContain('edges owned across boxes after: 0');
    expect(lines).toContain('windowed origins without prompt_version: column absent');
    expect(lines).not.toMatch(/Marta|Brisa/);
  });
});

const COPY_CHECK_TABLE = 'copy_check_edges';
const EDGES_SCHEMA = `CREATE TABLE ${COPY_CHECK_TABLE} (
  id INTEGER PRIMARY KEY,
  box_id INTEGER NOT NULL,
  from_entity_id INTEGER NOT NULL,
  to_entity_id INTEGER NOT NULL,
  relation TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  label TEXT,
  evidence TEXT
)`;
const INSERT_EDGE_STATEMENT = `INSERT INTO ${COPY_CHECK_TABLE} (id, box_id, from_entity_id, to_entity_id, relation, valid_from, label, evidence) VALUES (?, ?, 1, 2, ?, ?, ?, ?)`;
const DROP_EDGES_STATEMENT = `DROP TABLE ${COPY_CHECK_TABLE}`;
const KINSHIP_RELATION = 'parent_of';
const VALID_FROM = '2020-01-01';
const SHARED_LABEL = 'pai';
const SHARED_EVIDENCE = 'Marta é a mãe do Dhyego';
const OTHER_EVIDENCE = 'Vamos ao cinema no sábado';
const FIRST_BOX = 1;
const SECOND_BOX = 2;
const FIRST_EDGE_ID = 1;
const SECOND_EDGE_ID = 2;
const PAIR_COUNT = 1;
const NO_PAIR_COUNT = 0;

type EdgeRow = { box: number; label: string | null; evidence: string | null };
type PairCounts = { sharedEvidence: number; sameLabel: number };

function totalOf({ row }: { row: { total: number } | undefined }): number {
  return row === undefined ? NO_PAIR_COUNT : row.total;
}

async function pairCountsOf({ rows }: { rows: EdgeRow[] }): Promise<PairCounts> {
  const owner = await createOwner();
  return withBrain({
    owner,
    work: async (_database, storage) => {
      storage.sql.exec(EDGES_SCHEMA);
      rows.forEach((row, index) =>
        storage.sql.exec(INSERT_EDGE_STATEMENT, index + FIRST_EDGE_ID, row.box, KINSHIP_RELATION, VALID_FROM, row.label, row.evidence),
      );
      const [evidence] = storage.sql
        .exec<{ total: number }>(sharedEvidenceAcrossBoxesStatementOf({ edgesTable: COPY_CHECK_TABLE }))
        .toArray();
      const [label] = storage.sql.exec<{ total: number }>(sameLabelAcrossBoxesStatementOf({ edgesTable: COPY_CHECK_TABLE })).toArray();
      storage.sql.exec(DROP_EDGES_STATEMENT);
      return { sharedEvidence: totalOf({ row: evidence }), sameLabel: totalOf({ row: label }) };
    },
  });
}

describe('text shared across boxes', () => {
  it('does not fail on two independent edges that share only a label, and counts that pair as information', async () => {
    expect(
      await pairCountsOf({
        rows: [
          { box: FIRST_BOX, label: SHARED_LABEL, evidence: SHARED_EVIDENCE },
          { box: SECOND_BOX, label: SHARED_LABEL, evidence: OTHER_EVIDENCE },
        ],
      }),
    ).toEqual({ sharedEvidence: NO_PAIR_COUNT, sameLabel: PAIR_COUNT });
  });

  it('counts a pair of edges in different boxes with the same evidence as a leak', async () => {
    expect(
      await pairCountsOf({
        rows: [
          { box: FIRST_BOX, label: SHARED_LABEL, evidence: SHARED_EVIDENCE },
          { box: SECOND_BOX, label: null, evidence: SHARED_EVIDENCE },
        ],
      }),
    ).toEqual({ sharedEvidence: PAIR_COUNT, sameLabel: NO_PAIR_COUNT });
  });

  it('does not count a copy without text, as the normalization makes it', async () => {
    expect(
      await pairCountsOf({
        rows: [
          { box: FIRST_BOX, label: SHARED_LABEL, evidence: SHARED_EVIDENCE },
          { box: SECOND_BOX, label: null, evidence: null },
        ],
      }),
    ).toEqual({ sharedEvidence: NO_PAIR_COUNT, sameLabel: NO_PAIR_COUNT });
  });
});
