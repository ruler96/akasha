import { MoveAction, MovedTable, ReservationReason } from './graph-enums';
import { sqlList } from './boxes-schema';

const MOVED_TABLE_IN = `CHECK (moved_table IN (${sqlList({ values: Object.values(MovedTable) })}))`;
const MOVE_ACTION_IN = `CHECK (action IN (${sqlList({ values: Object.values(MoveAction) })}))`;

export const ENTITY_MERGE_LEDGER_SCHEMA_SQL = `CREATE TABLE entity_id_reservations (
  entity_id INTEGER PRIMARY KEY,
  reason TEXT NOT NULL CHECK (reason IN (${sqlList({ values: Object.values(ReservationReason) })})),
  created_at TEXT NOT NULL
);

INSERT INTO entity_id_reservations (entity_id, reason, created_at)
  SELECT from_entity_id, '${ReservationReason.Merged}', created_at FROM entity_redirects;

CREATE TABLE entity_merge_moves_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_entity_id INTEGER NOT NULL REFERENCES entity_redirects (from_entity_id),
  moved_table TEXT NOT NULL ${MOVED_TABLE_IN},
  moved_row_id INTEGER NOT NULL,
  moved_column TEXT NOT NULL,
  action TEXT NOT NULL ${MOVE_ACTION_IN},
  before_json TEXT NOT NULL,
  box_id INTEGER NOT NULL
);

INSERT INTO entity_merge_moves_next (id, from_entity_id, moved_table, moved_row_id, moved_column, action, before_json, box_id)
  SELECT id, from_entity_id, moved_table, moved_row_id, moved_column, action, before_json, box_id FROM entity_merge_moves;

DROP TABLE entity_merge_moves;

ALTER TABLE entity_merge_moves_next RENAME TO entity_merge_moves;

CREATE UNIQUE INDEX entity_merge_moves_repointed ON entity_merge_moves (from_entity_id, moved_table, moved_row_id, moved_column) WHERE action = '${MoveAction.Repointed}';

CREATE TRIGGER entity_merge_moves_undo_latest_first_delete BEFORE DELETE ON entity_merge_moves
WHEN OLD.action IN ('${MoveAction.Repointed}', '${MoveAction.InsertedRow}') AND EXISTS (
  SELECT 1 FROM entity_merge_moves later
  WHERE later.moved_table = OLD.moved_table AND later.moved_row_id = OLD.moved_row_id AND later.moved_column = OLD.moved_column
    AND later.id > OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'a later merge moved this row: undo that merge first, last in first out');
END;

CREATE TRIGGER entity_merge_moves_undo_latest_first_update BEFORE UPDATE ON entity_merge_moves
WHEN OLD.action IN ('${MoveAction.Repointed}', '${MoveAction.InsertedRow}') AND EXISTS (
  SELECT 1 FROM entity_merge_moves later
  WHERE later.moved_table = OLD.moved_table AND later.moved_row_id = OLD.moved_row_id AND later.moved_column = OLD.moved_column
    AND later.id > OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'a later merge moved this row: undo that merge first, last in first out');
END;`;
