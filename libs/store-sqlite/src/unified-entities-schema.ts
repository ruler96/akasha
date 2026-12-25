import { Domain, Sensitivity } from '@akasha/core';
import { sqlList } from './boxes-schema';
import { CandidateReason, CandidateStatus, EntityKind, MergeOrigin, ReviewState } from '@akasha/core';

const DOMAIN_COLUMN = `domain TEXT NOT NULL CHECK (domain IN (${sqlList({ values: Object.values(Domain) })}))`;
const SENSITIVITY_COLUMN = `sensitivity TEXT NOT NULL CHECK (sensitivity IN (${sqlList({ values: Object.values(Sensitivity) })}))`;
const BOX_COLUMNS = `${DOMAIN_COLUMN},
  ${SENSITIVITY_COLUMN},
  box_id INTEGER NOT NULL,
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)`;

export const UNIFIED_ENTITIES_SCHEMA_SQL = `CREATE TABLE entity_names (
  entity_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (${sqlList({ values: Object.values(EntityKind) })})),
  origin_source_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ${BOX_COLUMNS},
  PRIMARY KEY (entity_id, box_id, normalized_name)
);

CREATE TABLE entity_redirects (
  legacy_entity_id INTEGER PRIMARY KEY,
  legacy_box_id INTEGER NOT NULL REFERENCES boxes (id),
  entity_id INTEGER NOT NULL,
  merge_origin TEXT NOT NULL CHECK (merge_origin IN (${sqlList({ values: Object.values(MergeOrigin) })})),
  review_state TEXT NOT NULL CHECK (review_state IN (${sqlList({ values: Object.values(ReviewState) })})),
  migration_run INTEGER NOT NULL
);

CREATE TABLE entity_merge_candidates (
  id INTEGER PRIMARY KEY,
  entity_a_id INTEGER NOT NULL,
  box_a_id INTEGER NOT NULL REFERENCES boxes (id),
  entity_b_id INTEGER NOT NULL,
  box_b_id INTEGER NOT NULL REFERENCES boxes (id),
  reason TEXT NOT NULL CHECK (reason IN (${sqlList({ values: Object.values(CandidateReason) })})),
  status TEXT NOT NULL DEFAULT '${CandidateStatus.Pending}' CHECK (status IN (${sqlList({ values: Object.values(CandidateStatus) })})),
  CHECK (entity_a_id < entity_b_id),
  UNIQUE (entity_a_id, entity_b_id)
);

CREATE TABLE merged_edge_archive (
  id INTEGER PRIMARY KEY,
  merge_id INTEGER NOT NULL,
  from_entity_id INTEGER NOT NULL,
  to_entity_id INTEGER NOT NULL,
  relation TEXT NOT NULL,
  label TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  confidence REAL NOT NULL,
  origin_model TEXT NOT NULL,
  status TEXT NOT NULL,
  evidence TEXT NOT NULL,
  source_id TEXT NOT NULL,
  review_origin TEXT NOT NULL,
  ${BOX_COLUMNS}
);
`;
