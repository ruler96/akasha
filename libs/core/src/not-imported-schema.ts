import { sqlList } from './boxes-schema';
import { Domain, Sensitivity } from './contract';

const DOMAIN_VALUES = sqlList({ values: Object.values(Domain) });
const SENSITIVITY_VALUES = sqlList({ values: Object.values(Sensitivity) });

export const NOT_IMPORTED_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS not_imported (
  id INTEGER PRIMARY KEY,
  box_id INTEGER NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN (${DOMAIN_VALUES})),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN (${SENSITIVITY_VALUES})),
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  reason TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  UNIQUE (box_id, sha256),
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)
);`;
