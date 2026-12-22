import { sqlList } from './boxes-schema';
import { Domain, Sensitivity } from './contract';
import { NotImportedReason } from './not-imported-reason';

const DOMAIN_VALUES = sqlList({ values: Object.values(Domain) });
const SENSITIVITY_VALUES = sqlList({ values: Object.values(Sensitivity) });
const REASON_VALUES = sqlList({ values: Object.values(NotImportedReason) });

export const NOT_IMPORTED_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS not_imported (
  id INTEGER PRIMARY KEY,
  box_id INTEGER NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN (${DOMAIN_VALUES})),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN (${SENSITIVITY_VALUES})),
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN (${REASON_VALUES})),
  detail TEXT,
  recorded_at TEXT NOT NULL,
  UNIQUE (box_id, sha256),
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)
);`;
