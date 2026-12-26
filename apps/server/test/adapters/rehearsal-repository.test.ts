import { describe, expect, it } from 'vitest';
import { RehearsalMeasure } from '@akasha/core';
import { createOwner } from '../owners';
import { withBrain } from './brain';
import {
  sameLabelAcrossBoxesStatementOf,
  sharedEvidenceAcrossBoxesStatementOf,
  sqlRehearsalRepository,
} from '../../scripts/adapters/rehearsal-repository-adapters';

const MIGRATED_MEASURES = [
  RehearsalMeasure.UnifiedCrossBox,
  RehearsalMeasure.OwnedAcrossBoxes,
  RehearsalMeasure.SharedEvidenceAcrossBoxes,
  RehearsalMeasure.SameLabelAcrossBoxes,
];

describe('sqlRehearsalRepository on the migrated brain', () => {
  it('counts zero for every post-cutover measure on an empty brain', async () => {
    const owner = await createOwner();
    const counts = await withBrain({
      owner,
      work: async (database) => {
        const repository = sqlRehearsalRepository({ database });
        return Promise.all(MIGRATED_MEASURES.map((measure) => repository.countOf({ measure })));
      },
    });
    expect(counts).toEqual(MIGRATED_MEASURES.map(() => 0));
  });

  it('reports the prompt version column as present on the migrated trunk', async () => {
    const owner = await createOwner();
    const windowed = await withBrain({
      owner,
      work: (database) => sqlRehearsalRepository({ database }).windowedOriginsWithoutVersion(),
    });
    expect(windowed).toBe(0);
  });

  it('reads no ignored kinds when the brain has no owner row', async () => {
    const owner = await createOwner();
    const rows = await withBrain({
      owner,
      work: (database) => sqlRehearsalRepository({ database }).ownerIgnoredKindRows(),
    });
    expect(rows).toEqual([]);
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
