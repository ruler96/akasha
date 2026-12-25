import { sqlList } from './boxes-schema';
import { Domain, Sensitivity } from '@akasha/core';

const DOMAIN_VALUES = sqlList({ values: Object.values(Domain) });
const SENSITIVITY_VALUES = sqlList({ values: Object.values(Sensitivity) });

export const HANDOFFS_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS handoffs (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  current_state TEXT NOT NULL,
  decisions TEXT NOT NULL,
  next_steps TEXT NOT NULL,
  open_questions TEXT NOT NULL,
  source_ids TEXT NOT NULL,
  model TEXT NOT NULL,
  target_hint TEXT,
  domain TEXT NOT NULL CHECK (domain IN (${DOMAIN_VALUES})),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN (${SENSITIVITY_VALUES})),
  box_id INTEGER NOT NULL,
  injection_suspected INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)
);

CREATE INDEX IF NOT EXISTS handoffs_by_box ON handoffs (box_id, closed_at);

CREATE TABLE IF NOT EXISTS handoff_pickups (
  id INTEGER PRIMARY KEY,
  handoff_id INTEGER NOT NULL REFERENCES handoffs (id),
  model TEXT NOT NULL,
  picked_up_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS handoff_pickups_by_handoff ON handoff_pickups (handoff_id, id);
`;
