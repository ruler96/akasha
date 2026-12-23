import { Domain, RelationKind, Sensitivity } from './contract';
import { sqlList } from './boxes-schema';
import {
  CandidateReason,
  CandidateStatus,
  CommitmentStatus,
  EntityKind,
  EvidenceKind,
  FactStatus,
  MergeOrigin,
  ReviewOrigin,
  ReviewState,
} from './graph-enums';
import { foldedNameSql } from './name-fold-sql';

const MIGRATION_RUN = 1;
const SINGLE_TOKEN = 1;
const EXACT_NAME_MIN_TOKENS = 2;

const DOMAIN_COLUMN = `domain TEXT NOT NULL CHECK (domain IN (${sqlList({ values: Object.values(Domain) })}))`;
const SENSITIVITY_COLUMN = `sensitivity TEXT NOT NULL CHECK (sensitivity IN (${sqlList({ values: Object.values(Sensitivity) })}))`;
const BOX_COLUMNS = `${DOMAIN_COLUMN},
  ${SENSITIVITY_COLUMN},
  box_id INTEGER NOT NULL,
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)`;
const FACT_STATUS_IN = `CHECK (status IN (${sqlList({ values: Object.values(FactStatus) })}))`;

const UNIFIED_ENTITIES_TABLES_SQL = `CREATE TABLE IF NOT EXISTS legacy_entity_map (
  legacy_entity_id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL,
  box_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS unified_open_entities (
  id INTEGER PRIMARY KEY,
  box_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  folded TEXT NOT NULL,
  tokens INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entities_unified (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entity_aliases_unified (
  normalized_alias TEXT NOT NULL,
  alias TEXT NOT NULL,
  entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  origin_source_id TEXT NOT NULL,
  ${BOX_COLUMNS},
  PRIMARY KEY (normalized_alias, entity_id, box_id)
);

CREATE TABLE IF NOT EXISTS evidence_unified (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  kind TEXT NOT NULL CHECK (kind IN (${sqlList({ values: Object.values(EvidenceKind) })})),
  quote TEXT NOT NULL,
  span_start INTEGER,
  span_end INTEGER,
  entity_id INTEGER REFERENCES entities_unified (id),
  iso_date TEXT,
  ${BOX_COLUMNS}
);

CREATE INDEX IF NOT EXISTS evidence_unified_by_entity ON evidence_unified (entity_id, source_id);

CREATE TABLE IF NOT EXISTS facts_unified (
  id INTEGER PRIMARY KEY,
  subject_entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  predicate TEXT NOT NULL,
  object_text TEXT NOT NULL,
  object_entity_id INTEGER REFERENCES entities_unified (id),
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  superseded_by INTEGER REFERENCES facts_unified (id),
  confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  origin_model TEXT NOT NULL,
  status TEXT NOT NULL ${FACT_STATUS_IN},
  source_id TEXT NOT NULL REFERENCES sources (id),
  evidence_id INTEGER REFERENCES evidence_unified (id),
  ${BOX_COLUMNS}
);

CREATE INDEX IF NOT EXISTS facts_unified_by_subject ON facts_unified (subject_entity_id, predicate, status, valid_from);

CREATE TABLE IF NOT EXISTS commitments_unified (
  id INTEGER PRIMARY KEY,
  owner_entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  description TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${sqlList({ values: Object.values(CommitmentStatus) })})),
  source_id TEXT NOT NULL REFERENCES sources (id),
  evidence_id INTEGER REFERENCES evidence_unified (id),
  ${BOX_COLUMNS}
);

CREATE TABLE IF NOT EXISTS edges_unified (
  id INTEGER PRIMARY KEY,
  from_entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  to_entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  relation TEXT NOT NULL CHECK (relation IN (${sqlList({ values: Object.values(RelationKind) })})),
  label TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  origin_model TEXT NOT NULL,
  status TEXT NOT NULL ${FACT_STATUS_IN},
  evidence TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources (id),
  review_origin TEXT NOT NULL CHECK (review_origin IN (${sqlList({ values: Object.values(ReviewOrigin) })})),
  ${BOX_COLUMNS},
  CHECK (from_entity_id <> to_entity_id),
  UNIQUE (from_entity_id, to_entity_id, relation, valid_from, box_id)
);

CREATE INDEX IF NOT EXISTS edges_unified_by_from ON edges_unified (box_id, from_entity_id);
CREATE INDEX IF NOT EXISTS edges_unified_by_to ON edges_unified (box_id, to_entity_id);

CREATE TABLE IF NOT EXISTS edge_origins_unified (
  id INTEGER PRIMARY KEY,
  edge_id INTEGER NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources (id),
  window_index INTEGER CHECK (window_index >= 0),
  window_sha256 TEXT
);
`;

const folded = (column: string): string => foldedNameSql({ column });
const tokenCountOf = (expression: string): string => `(length(${expression}) - length(replace(${expression}, ' ', '')) + 1)`;

const IDENTITY_NODES = `SELECT entity_a_id AS id FROM identity_links UNION SELECT entity_b_id FROM identity_links`;

const OPEN_ENTITIES_SQL = `DELETE FROM unified_open_entities;
INSERT INTO unified_open_entities (id, box_id, kind, folded, tokens)
SELECT e.id, e.box_id, e.kind, ${folded('e.canonical_name')}, ${tokenCountOf(folded('e.canonical_name'))}
FROM entities e
WHERE e.id NOT IN (SELECT legacy_entity_id FROM entity_redirects);`;

const IDENTITY_MERGE_SQL = `WITH RECURSIVE nodes(node) AS (${IDENTITY_NODES}),
reach(node, root) AS (
  SELECT node, node FROM nodes
  UNION
  SELECT CASE WHEN l.entity_a_id = r.node THEN l.entity_b_id ELSE l.entity_a_id END, r.root
  FROM reach r JOIN identity_links l ON l.entity_a_id = r.node OR l.entity_b_id = r.node
),
survivors(node, survivor) AS (SELECT node, MIN(root) FROM reach GROUP BY node)
INSERT OR IGNORE INTO entity_redirects (legacy_entity_id, legacy_box_id, entity_id, merge_origin, review_state, migration_run)
SELECT s.node, e.box_id, s.survivor, '${MergeOrigin.IdentityConfirmed}', '${ReviewState.NotApplicable}', ${MIGRATION_RUN}
FROM survivors s JOIN entities e ON e.id = s.node
WHERE s.node <> s.survivor;`;

const EXACT_NAME_MERGE_SQL = `INSERT OR IGNORE INTO entity_redirects (legacy_entity_id, legacy_box_id, entity_id, merge_origin, review_state, migration_run)
SELECT o.id, o.box_id, g.survivor, '${MergeOrigin.ExactFullName}', '${ReviewState.MergedAutomaticallyNotReviewed}', ${MIGRATION_RUN}
FROM unified_open_entities o
JOIN (
  SELECT folded, MIN(id) AS survivor FROM unified_open_entities
  WHERE kind = '${EntityKind.Person}' AND tokens >= ${EXACT_NAME_MIN_TOKENS} AND id NOT IN (${IDENTITY_NODES})
  GROUP BY folded
  HAVING COUNT(DISTINCT box_id) >= 2 AND COUNT(*) = COUNT(DISTINCT box_id)
) g ON g.folded = o.folded
WHERE o.id <> g.survivor AND o.id NOT IN (${IDENTITY_NODES});`;

const LEGACY_MAP_SQL = `INSERT OR IGNORE INTO legacy_entity_map (legacy_entity_id, entity_id, box_id)
SELECT e.id, CASE WHEN r.legacy_entity_id IS NULL THEN e.id ELSE r.entity_id END, e.box_id
FROM entities e LEFT JOIN entity_redirects r ON r.legacy_entity_id = e.id;`;

const CANDIDATE_NAME_SQL = `INSERT OR IGNORE INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
SELECT a.id, a.box_id, b.id, b.box_id,
  CASE
    WHEN a.kind = '${EntityKind.Person}' AND a.tokens = ${SINGLE_TOKEN} THEN '${CandidateReason.SingleTokenName}'
    WHEN a.kind = '${EntityKind.Person}' THEN '${CandidateReason.Ambiguous}'
    ELSE '${CandidateReason.Organization}'
  END,
  '${CandidateStatus.Pending}'
FROM unified_open_entities a
JOIN unified_open_entities b ON b.folded = a.folded AND b.kind = a.kind AND a.id < b.id AND b.box_id <> a.box_id;`;

const CANDIDATE_ALIAS_SQL = `INSERT OR IGNORE INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
SELECT MIN(o.id, n.id),
  CASE WHEN o.id < n.id THEN o.box_id ELSE n.box_id END,
  MAX(o.id, n.id),
  CASE WHEN o.id < n.id THEN n.box_id ELSE o.box_id END,
  '${CandidateReason.AliasOnly}', '${CandidateStatus.Pending}'
FROM entity_aliases al
JOIN unified_open_entities o ON o.id = al.entity_id
JOIN unified_open_entities n ON n.folded = al.normalized_alias AND n.id <> o.id AND n.box_id <> al.box_id
WHERE o.folded <> n.folded;`;

const EDGE_RANKING_SQL = `WITH mapped AS (
  SELECT e.*, mf.entity_id AS new_from, mt.entity_id AS new_to
  FROM edges e
  JOIN legacy_entity_map mf ON mf.legacy_entity_id = e.from_entity_id
  JOIN legacy_entity_map mt ON mt.legacy_entity_id = e.to_entity_id
),
ranked AS (
  SELECT mapped.*, ROW_NUMBER() OVER (PARTITION BY new_from, new_to, relation, valid_from, box_id ORDER BY id) AS rank_in_key
  FROM mapped
)`;

const UNIFIED_ENTITIES_DATA_SQL = `${IDENTITY_MERGE_SQL}
${OPEN_ENTITIES_SQL}
${EXACT_NAME_MERGE_SQL}
${LEGACY_MAP_SQL}
${OPEN_ENTITIES_SQL}
${CANDIDATE_NAME_SQL}
${CANDIDATE_ALIAS_SQL}
INSERT OR IGNORE INTO entities_unified (id, created_at)
SELECT m.entity_id, MIN(s.ingested_at)
FROM legacy_entity_map m JOIN entities e ON e.id = m.legacy_entity_id JOIN sources s ON s.id = e.origin_source_id
GROUP BY m.entity_id;
INSERT OR IGNORE INTO entity_names (entity_id, box_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity)
SELECT m.entity_id, e.box_id, e.canonical_name, ${folded('e.canonical_name')}, e.kind, e.origin_source_id, s.ingested_at, e.domain, e.sensitivity
FROM legacy_entity_map m JOIN entities e ON e.id = m.legacy_entity_id JOIN sources s ON s.id = e.origin_source_id;
INSERT OR IGNORE INTO entity_aliases_unified (normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
SELECT a.normalized_alias, a.alias, m.entity_id, a.origin_source_id, a.domain, a.sensitivity, a.box_id
FROM entity_aliases a JOIN legacy_entity_map m ON m.legacy_entity_id = a.entity_id;
INSERT OR IGNORE INTO evidence_unified (id, source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id)
SELECT ev.id, ev.source_id, ev.kind, ev.quote, ev.span_start, ev.span_end, m.entity_id, ev.iso_date, ev.domain, ev.sensitivity, ev.box_id
FROM evidence ev LEFT JOIN legacy_entity_map m ON m.legacy_entity_id = ev.entity_id;
INSERT OR IGNORE INTO facts_unified (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id)
SELECT f.id, ms.entity_id, f.predicate, f.object_text, mo.entity_id, f.valid_from, f.valid_to, f.superseded_by, f.confidence, f.origin_model, f.status, f.source_id, f.evidence_id, f.domain, f.sensitivity, f.box_id
FROM facts f
JOIN legacy_entity_map ms ON ms.legacy_entity_id = f.subject_entity_id
LEFT JOIN legacy_entity_map mo ON mo.legacy_entity_id = f.object_entity_id;
INSERT OR IGNORE INTO commitments_unified (id, owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id)
SELECT c.id, m.entity_id, c.description, c.due_date, c.status, c.source_id, c.evidence_id, c.domain, c.sensitivity, c.box_id
FROM commitments c JOIN legacy_entity_map m ON m.legacy_entity_id = c.owner_entity_id;
${EDGE_RANKING_SQL}
INSERT OR IGNORE INTO edges_unified (id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin)
${EDGE_RANKING_SQL}
SELECT id, new_from, new_to, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin
FROM ranked WHERE new_from <> new_to AND rank_in_key = 1;
INSERT OR IGNORE INTO merged_edge_archive (id, merge_id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin)
${EDGE_RANKING_SQL}
SELECT id, CASE WHEN new_from <> from_entity_id THEN from_entity_id ELSE to_entity_id END, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin
FROM ranked WHERE new_from = new_to OR rank_in_key > 1;
INSERT OR IGNORE INTO edge_origins_unified (id, edge_id, source_id, window_index, window_sha256)
SELECT id, edge_id, source_id, window_index, window_sha256 FROM edge_origins;
UPDATE sqlite_sequence SET seq = (SELECT MAX(id) FROM entities) WHERE name = 'entities_unified' AND seq < (SELECT MAX(id) FROM entities);
DROP TABLE unified_open_entities;
DROP TABLE legacy_entity_map;
`;

export const UNIFIED_ENTITIES_MIGRATION_SQL = `${UNIFIED_ENTITIES_TABLES_SQL}\n${UNIFIED_ENTITIES_DATA_SQL}`;
