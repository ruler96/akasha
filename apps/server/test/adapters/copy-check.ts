import { sameLabelAcrossBoxesStatementOf, sharedEvidenceAcrossBoxesStatementOf } from '../../scripts/cutover-rehearse-report';
import type { CopyCheckPort } from '../copy-check-port';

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
const FIRST_EDGE_ID = 1;
const NO_PAIR_COUNT = 0;

function totalOf({ row }: { row: { total: number } | undefined }): number {
  return row === undefined ? NO_PAIR_COUNT : row.total;
}

export function storageCopyCheckOf({ storage }: { storage: DurableObjectStorage }): CopyCheckPort {
  return {
    countsOf: async ({ edges }) => {
      storage.sql.exec(EDGES_SCHEMA);
      edges.forEach((edge, index) =>
        storage.sql.exec(INSERT_EDGE_STATEMENT, index + FIRST_EDGE_ID, edge.box, KINSHIP_RELATION, VALID_FROM, edge.label, edge.evidence),
      );
      const [evidence] = storage.sql
        .exec<{ total: number }>(sharedEvidenceAcrossBoxesStatementOf({ edgesTable: COPY_CHECK_TABLE }))
        .toArray();
      const [label] = storage.sql.exec<{ total: number }>(sameLabelAcrossBoxesStatementOf({ edgesTable: COPY_CHECK_TABLE })).toArray();
      storage.sql.exec(DROP_EDGES_STATEMENT);
      return { sharedEvidence: totalOf({ row: evidence }), sameLabel: totalOf({ row: label }) };
    },
  };
}
