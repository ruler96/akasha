import { Domain, RelationKind, Sensitivity } from './contract';
import { EXACT_NAME_MIN_TOKENS, SINGLE_TOKEN_COUNT } from './constants';
import { sqlList } from './boxes-schema';
import { edgeOriginKindsViewSql } from './chunk-judgment-schema';
import {
  CandidateReason,
  CandidateStatus,
  CommitmentStatus,
  EntityKind,
  EntityRole,
  EvidenceKind,
  FactStatus,
  MergeOrigin,
  MoveAction,
  MovedTable,
  ReviewOrigin,
  ReviewState,
  ValidFromOrigin,
} from './graph-enums';
import { foldedNameSql } from './name-fold-sql';

export type LegacyTableNames = {
  entities: string;
  entityAliases: string;
  evidence: string;
  facts: string;
  commitments: string;
  edges: string;
  edgeOrigins: string;
  identityLinks: string;
  sources: string;
  entityAliasId: string;
};

export const LIVE_LEGACY_TABLE_NAMES: LegacyTableNames = {
  entities: 'entities',
  entityAliases: 'entity_aliases',
  evidence: 'evidence',
  facts: 'facts',
  commitments: 'commitments',
  edges: 'edges',
  edgeOrigins: 'edge_origins',
  identityLinks: 'identity_links',
  sources: 'sources',
  entityAliasId: 'rowid',
};

const MIGRATION_RUN = 1;

const DOMAIN_COLUMN = `domain TEXT NOT NULL CHECK (domain IN (${sqlList({ values: Object.values(Domain) })}))`;
const SENSITIVITY_COLUMN = `sensitivity TEXT NOT NULL CHECK (sensitivity IN (${sqlList({ values: Object.values(Sensitivity) })}))`;
const BOX_COLUMNS = `${DOMAIN_COLUMN},
  ${SENSITIVITY_COLUMN},
  box_id INTEGER NOT NULL,
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)`;
const FACT_STATUS_IN = `CHECK (status IN (${sqlList({ values: Object.values(FactStatus) })}))`;
const MOVED_TABLE_IN = `CHECK (moved_table IN (${sqlList({ values: [MovedTable.Entities, MovedTable.EntityNames, MovedTable.EntityAliases, MovedTable.Evidence, MovedTable.Facts, MovedTable.Commitments, MovedTable.Edges] })}))`;
const MOVE_ACTION_IN = `CHECK (action IN (${sqlList({ values: [MoveAction.Repointed, MoveAction.Removed] })}))`;

const FACT_COLUMNS = [
  'id',
  'subject_entity_id',
  'predicate',
  'object_text',
  'object_entity_id',
  'valid_from',
  'valid_to',
  'superseded_by',
  'confidence',
  'origin_model',
  'status',
  'source_id',
  'evidence_id',
  'domain',
  'sensitivity',
  'box_id',
];
const EVIDENCE_COLUMNS = [
  'id',
  'source_id',
  'kind',
  'quote',
  'span_start',
  'span_end',
  'entity_id',
  'iso_date',
  'domain',
  'sensitivity',
  'box_id',
];
const COMMITMENT_COLUMNS = [
  'id',
  'owner_entity_id',
  'description',
  'due_date',
  'status',
  'source_id',
  'evidence_id',
  'domain',
  'sensitivity',
  'box_id',
];
const EDGE_COLUMNS = [
  'id',
  'from_entity_id',
  'to_entity_id',
  'relation',
  'label',
  'valid_from',
  'valid_to',
  'confidence',
  'origin_model',
  'status',
  'evidence',
  'source_id',
  'domain',
  'sensitivity',
  'box_id',
  'review_origin',
];

function jsonOf({ alias, columns }: { alias: string; columns: string[] }): string {
  return `json_object(${columns.map((column) => `'${column}', ${alias}.${column}`).join(', ')})`;
}

const folded = (column: string): string => foldedNameSql({ column });
const tokenCountOf = (expression: string): string => `(length(${expression}) - length(replace(${expression}, ' ', '')) + 1)`;

function tablesSql(): string {
  return `DROP TABLE IF EXISTS entity_merge_moves;
DROP TABLE IF EXISTS entity_redirects;
DROP TABLE IF EXISTS entity_names;

CREATE TABLE entity_names (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (${sqlList({ values: Object.values(EntityKind) })})),
  origin_source_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '${EntityRole.None}' CHECK (role IN (${sqlList({ values: Object.values(EntityRole) })})),
  ${BOX_COLUMNS},
  UNIQUE (entity_id, box_id, normalized_name)
);
CREATE UNIQUE INDEX entity_names_one_owner_per_box ON entity_names (box_id) WHERE role = '${EntityRole.Owner}';

CREATE TABLE entity_redirects (
  from_entity_id INTEGER PRIMARY KEY,
  to_entity_id INTEGER NOT NULL,
  merge_origin TEXT NOT NULL CHECK (merge_origin IN (${sqlList({ values: Object.values(MergeOrigin) })})),
  review_state TEXT NOT NULL CHECK (review_state IN (${sqlList({ values: Object.values(ReviewState) })})),
  migration_run INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE entity_merge_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_entity_id INTEGER NOT NULL REFERENCES entity_redirects (from_entity_id),
  moved_table TEXT NOT NULL ${MOVED_TABLE_IN},
  moved_row_id INTEGER NOT NULL,
  moved_column TEXT NOT NULL,
  action TEXT NOT NULL ${MOVE_ACTION_IN},
  before_json TEXT NOT NULL,
  box_id INTEGER NOT NULL
);

CREATE UNIQUE INDEX entity_merge_moves_repointed ON entity_merge_moves (moved_table, moved_row_id, moved_column) WHERE action = '${MoveAction.Repointed}';

CREATE TABLE IF NOT EXISTS legacy_entity_map (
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  normalized_alias TEXT NOT NULL,
  alias TEXT NOT NULL,
  entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  origin_source_id TEXT NOT NULL,
  ${BOX_COLUMNS},
  UNIQUE (normalized_alias, entity_id, box_id)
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

CREATE INDEX IF NOT EXISTS facts_unified_by_subject_time ON facts_unified (subject_entity_id, valid_from);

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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  to_entity_id INTEGER NOT NULL REFERENCES entities_unified (id),
  relation TEXT NOT NULL CHECK (relation IN (${sqlList({ values: Object.values(RelationKind) })})),
  label TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  origin_model TEXT NOT NULL,
  status TEXT NOT NULL ${FACT_STATUS_IN},
  evidence TEXT,
  source_id TEXT NOT NULL REFERENCES sources (id),
  review_origin TEXT NOT NULL CHECK (review_origin IN (${sqlList({ values: Object.values(ReviewOrigin) })})),
  ${BOX_COLUMNS},
  CHECK (from_entity_id <> to_entity_id),
  UNIQUE (from_entity_id, to_entity_id, relation, valid_from, box_id)
);

CREATE INDEX IF NOT EXISTS edges_unified_by_from ON edges_unified (box_id, from_entity_id);
CREATE INDEX IF NOT EXISTS edges_unified_by_to ON edges_unified (box_id, to_entity_id);

CREATE TABLE IF NOT EXISTS edge_origins_unified (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  edge_id INTEGER NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources (id),
  window_index INTEGER CHECK (window_index >= 0),
  window_sha256 TEXT
);
DROP VIEW edge_origin_kinds;
${edgeOriginKindsViewSql({ origins: 'edge_origins_unified' })}
`;
}

function dataSql({ legacy }: { legacy: LegacyTableNames }): string {
  const identityNodes = `SELECT entity_a_id AS id FROM ${legacy.identityLinks} UNION SELECT entity_b_id FROM ${legacy.identityLinks}`;
  const openEntities = `DELETE FROM unified_open_entities;
INSERT INTO unified_open_entities (id, box_id, kind, folded, tokens)
SELECT e.id, e.box_id, e.kind, ${folded('e.canonical_name')}, ${tokenCountOf(folded('e.canonical_name'))}
FROM ${legacy.entities} e
WHERE e.id NOT IN (SELECT from_entity_id FROM entity_redirects);`;
  const redirectCreatedAt = `(SELECT src.ingested_at FROM ${legacy.sources} src WHERE src.id = e.origin_source_id)`;
  const identityMerge = `WITH RECURSIVE nodes(node) AS (${identityNodes}),
reach(node, root) AS (
  SELECT node, node FROM nodes
  UNION
  SELECT CASE WHEN l.entity_a_id = r.node THEN l.entity_b_id ELSE l.entity_a_id END, r.root
  FROM reach r JOIN ${legacy.identityLinks} l ON l.entity_a_id = r.node OR l.entity_b_id = r.node
),
survivors(node, survivor) AS (SELECT node, MIN(root) FROM reach GROUP BY node)
INSERT OR IGNORE INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at)
SELECT s.node, s.survivor, '${MergeOrigin.IdentityConfirmed}', '${ReviewState.NotApplicable}', ${MIGRATION_RUN}, ${redirectCreatedAt}
FROM survivors s JOIN ${legacy.entities} e ON e.id = s.node
WHERE s.node <> s.survivor;`;
  const exactNameMerge = `INSERT OR IGNORE INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at)
SELECT o.id, g.survivor, '${MergeOrigin.ExactFullName}', '${ReviewState.MergedAutomaticallyNotReviewed}', ${MIGRATION_RUN}, ${redirectCreatedAt}
FROM unified_open_entities o
JOIN ${legacy.entities} e ON e.id = o.id
JOIN (
  SELECT folded, MIN(id) AS survivor FROM unified_open_entities
  WHERE kind = '${EntityKind.Person}' AND tokens >= ${EXACT_NAME_MIN_TOKENS} AND id NOT IN (${identityNodes})
  GROUP BY folded
  HAVING COUNT(DISTINCT box_id) >= 2 AND COUNT(*) = COUNT(DISTINCT box_id)
) g ON g.folded = o.folded
WHERE o.id <> g.survivor AND o.id NOT IN (${identityNodes});`;
  const legacyMap = `INSERT OR IGNORE INTO legacy_entity_map (legacy_entity_id, entity_id, box_id)
SELECT e.id, CASE WHEN r.from_entity_id IS NULL THEN e.id ELSE r.to_entity_id END, e.box_id
FROM ${legacy.entities} e LEFT JOIN entity_redirects r ON r.from_entity_id = e.id;`;
  const candidateNames = `INSERT OR IGNORE INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
SELECT a.id, a.box_id, b.id, b.box_id,
  CASE
    WHEN a.kind = '${EntityKind.Person}' AND a.tokens = ${SINGLE_TOKEN_COUNT} THEN '${CandidateReason.SingleTokenName}'
    WHEN a.kind = '${EntityKind.Person}' THEN '${CandidateReason.Ambiguous}'
    ELSE '${CandidateReason.Organization}'
  END,
  '${CandidateStatus.Pending}'
FROM unified_open_entities a
JOIN unified_open_entities b ON b.folded = a.folded AND b.kind = a.kind AND a.id < b.id AND b.box_id <> a.box_id;`;
  const candidateAliases = `INSERT OR IGNORE INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
SELECT MIN(o.id, n.id),
  CASE WHEN o.id < n.id THEN o.box_id ELSE n.box_id END,
  MAX(o.id, n.id),
  CASE WHEN o.id < n.id THEN n.box_id ELSE o.box_id END,
  '${CandidateReason.AliasOnly}', '${CandidateStatus.Pending}'
FROM ${legacy.entityAliases} al
JOIN unified_open_entities o ON o.id = al.entity_id
JOIN unified_open_entities n ON n.folded = al.normalized_alias AND n.id <> o.id AND n.box_id <> al.box_id
WHERE o.folded <> n.folded;`;
  const nameRanking = `WITH ranked_names AS (
  SELECT e.id, m.entity_id, e.box_id, e.canonical_name, ${folded('e.canonical_name')} AS normalized_name, e.kind, e.origin_source_id,
    e.domain, e.sensitivity, e.role, src.ingested_at AS created_at,
    ROW_NUMBER() OVER (PARTITION BY m.entity_id, e.box_id, ${folded('e.canonical_name')} ORDER BY (e.id = m.entity_id) DESC, e.id) AS rank_in_key
  FROM ${legacy.entities} e
  JOIN legacy_entity_map m ON m.legacy_entity_id = e.id
  JOIN ${legacy.sources} src ON src.id = e.origin_source_id
)`;
  const aliasRanking = `WITH ranked_aliases AS (
  SELECT a.${legacy.entityAliasId} AS id, a.entity_id AS legacy_entity_id, m.entity_id, a.normalized_alias, a.alias, a.origin_source_id, a.domain, a.sensitivity, a.box_id,
    ROW_NUMBER() OVER (PARTITION BY a.normalized_alias, m.entity_id, a.box_id ORDER BY (a.entity_id = m.entity_id) DESC, a.${legacy.entityAliasId}) AS rank_in_key
  FROM ${legacy.entityAliases} a
  JOIN legacy_entity_map m ON m.legacy_entity_id = a.entity_id
)`;
  const edgeRanking = `WITH mapped AS (
  SELECT e.*, mf.entity_id AS new_from, mt.entity_id AS new_to
  FROM ${legacy.edges} e
  JOIN legacy_entity_map mf ON mf.legacy_entity_id = e.from_entity_id
  JOIN legacy_entity_map mt ON mt.legacy_entity_id = e.to_entity_id
),
ranked AS (
  SELECT mapped.*, ROW_NUMBER() OVER (
    PARTITION BY new_from, new_to, relation, valid_from, box_id
    ORDER BY (new_from = from_entity_id AND new_to = to_entity_id) DESC, id
  ) AS rank_in_key
  FROM mapped
)`;
  const mergedFrom = (alias: string): string => `${alias} IN (SELECT from_entity_id FROM entity_redirects)`;
  const ledgerRows = (select: string): string =>
    `INSERT INTO entity_merge_moves (from_entity_id, moved_table, moved_row_id, moved_column, action, before_json, box_id)\n${select};`;
  return `${identityMerge}
${openEntities}
${exactNameMerge}
${legacyMap}
${openEntities}
${candidateNames}
${candidateAliases}
INSERT OR IGNORE INTO entities_unified (id, created_at)
SELECT m.entity_id, MIN(src.ingested_at)
FROM legacy_entity_map m JOIN ${legacy.entities} e ON e.id = m.legacy_entity_id JOIN ${legacy.sources} src ON src.id = e.origin_source_id
GROUP BY m.entity_id;
${ledgerRows(`SELECT r.from_entity_id, '${MovedTable.Entities}', e.id, 'id', '${MoveAction.Removed}', ${jsonOf({ alias: 'e', columns: ['id', 'canonical_name', 'kind', 'origin_source_id', 'domain', 'sensitivity', 'box_id'] })}, e.box_id
FROM ${legacy.entities} e JOIN entity_redirects r ON r.from_entity_id = e.id`)}
INSERT OR IGNORE INTO entity_names (id, entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id, role)
${nameRanking}
SELECT id, entity_id, canonical_name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id, role
FROM ranked_names WHERE rank_in_key = 1;
${ledgerRows(`${nameRanking}
SELECT rn.id, '${MovedTable.EntityNames}', rn.id, 'entity_id', CASE WHEN rn.rank_in_key = 1 THEN '${MoveAction.Repointed}' ELSE '${MoveAction.Removed}' END,
  json_object('entity_id', rn.id, 'name', rn.canonical_name, 'box_id', rn.box_id), rn.box_id
FROM ranked_names rn WHERE rn.id <> rn.entity_id`)}
INSERT OR IGNORE INTO entity_aliases_unified (id, normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id)
${aliasRanking}
SELECT id, normalized_alias, alias, entity_id, origin_source_id, domain, sensitivity, box_id FROM ranked_aliases WHERE rank_in_key = 1;
${ledgerRows(`${aliasRanking}
SELECT ra.legacy_entity_id, '${MovedTable.EntityAliases}', ra.id, 'entity_id', CASE WHEN ra.rank_in_key = 1 THEN '${MoveAction.Repointed}' ELSE '${MoveAction.Removed}' END,
  json_object('id', ra.id, 'entity_id', ra.legacy_entity_id, 'normalized_alias', ra.normalized_alias, 'alias', ra.alias, 'origin_source_id', ra.origin_source_id, 'domain', ra.domain, 'sensitivity', ra.sensitivity, 'box_id', ra.box_id),
  ra.box_id
FROM ranked_aliases ra WHERE ra.legacy_entity_id <> ra.entity_id`)}
INSERT OR IGNORE INTO evidence_unified (id, source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id)
SELECT ev.id, ev.source_id, ev.kind, ev.quote, ev.span_start, ev.span_end, m.entity_id, ev.iso_date, ev.domain, ev.sensitivity, ev.box_id
FROM ${legacy.evidence} ev LEFT JOIN legacy_entity_map m ON m.legacy_entity_id = ev.entity_id;
${ledgerRows(`SELECT r.from_entity_id, '${MovedTable.Evidence}', ev.id, 'entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'ev', columns: EVIDENCE_COLUMNS })}, ev.box_id
FROM ${legacy.evidence} ev JOIN entity_redirects r ON r.from_entity_id = ev.entity_id`)}
INSERT OR IGNORE INTO facts_unified (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id)
SELECT f.id, ms.entity_id, f.predicate, f.object_text, mo.entity_id, f.valid_from, f.valid_to, f.superseded_by, f.confidence, f.origin_model, f.status, f.source_id, f.evidence_id, f.domain, f.sensitivity, f.box_id
FROM ${legacy.facts} f
JOIN legacy_entity_map ms ON ms.legacy_entity_id = f.subject_entity_id
LEFT JOIN legacy_entity_map mo ON mo.legacy_entity_id = f.object_entity_id;
${ledgerRows(`SELECT f.subject_entity_id, '${MovedTable.Facts}', f.id, 'subject_entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'f', columns: FACT_COLUMNS })}, f.box_id
FROM ${legacy.facts} f WHERE ${mergedFrom('f.subject_entity_id')}`)}
${ledgerRows(`SELECT f.object_entity_id, '${MovedTable.Facts}', f.id, 'object_entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'f', columns: FACT_COLUMNS })}, f.box_id
FROM ${legacy.facts} f WHERE ${mergedFrom('f.object_entity_id')}`)}
INSERT OR IGNORE INTO commitments_unified (id, owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id)
SELECT c.id, m.entity_id, c.description, c.due_date, c.status, c.source_id, c.evidence_id, c.domain, c.sensitivity, c.box_id
FROM ${legacy.commitments} c JOIN legacy_entity_map m ON m.legacy_entity_id = c.owner_entity_id;
${ledgerRows(`SELECT c.owner_entity_id, '${MovedTable.Commitments}', c.id, 'owner_entity_id', '${MoveAction.Repointed}', ${jsonOf({ alias: 'c', columns: COMMITMENT_COLUMNS })}, c.box_id
FROM ${legacy.commitments} c JOIN entity_redirects r ON r.from_entity_id = c.owner_entity_id`)}
INSERT OR IGNORE INTO edges_unified (id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin)
${edgeRanking}
SELECT id, new_from, new_to, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin
FROM ranked WHERE new_from <> new_to AND rank_in_key = 1;
${ledgerRows(`${edgeRanking}
SELECT CASE WHEN new_from <> from_entity_id THEN from_entity_id ELSE to_entity_id END, '${MovedTable.Edges}', id,
  CASE WHEN new_from <> from_entity_id THEN 'from_entity_id' ELSE 'to_entity_id' END, '${MoveAction.Removed}',
  ${jsonOf({ alias: 'ranked', columns: EDGE_COLUMNS })}, box_id
FROM ranked WHERE (new_from <> from_entity_id OR new_to <> to_entity_id) AND (new_from = new_to OR rank_in_key > 1)`)}
${ledgerRows(`${edgeRanking}
SELECT from_entity_id, '${MovedTable.Edges}', id, 'from_entity_id', '${MoveAction.Repointed}',
  ${jsonOf({ alias: 'ranked', columns: EDGE_COLUMNS })}, box_id
FROM ranked WHERE new_from <> from_entity_id AND new_from <> new_to AND rank_in_key = 1`)}
${ledgerRows(`${edgeRanking}
SELECT to_entity_id, '${MovedTable.Edges}', id, 'to_entity_id', '${MoveAction.Repointed}',
  ${jsonOf({ alias: 'ranked', columns: EDGE_COLUMNS })}, box_id
FROM ranked WHERE new_to <> to_entity_id AND new_from <> new_to AND rank_in_key = 1`)}
INSERT OR IGNORE INTO merged_edge_archive (id, merge_id, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin)
${edgeRanking}
SELECT id, CASE WHEN new_from <> from_entity_id THEN from_entity_id ELSE to_entity_id END, from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin
FROM ranked WHERE new_from = new_to OR rank_in_key > 1;
INSERT OR IGNORE INTO edge_origins_unified (id, edge_id, source_id, window_index, window_sha256)
SELECT id, edge_id, source_id, window_index, window_sha256 FROM ${legacy.edgeOrigins};
UPDATE sqlite_sequence SET seq = (SELECT MAX(id) FROM ${legacy.entities}) WHERE name = 'entities_unified' AND seq < (SELECT MAX(id) FROM ${legacy.entities});
DROP TABLE unified_open_entities;
DROP TABLE legacy_entity_map;
`;
}

export function unifiedEntitiesMigrationSql({ legacy = LIVE_LEGACY_TABLE_NAMES }: { legacy?: LegacyTableNames } = {}): string {
  return `${tablesSql()}\n${dataSql({ legacy })}`;
}

export const UNIFIED_ENTITIES_MIGRATION_SQL = unifiedEntitiesMigrationSql();

export const UNIFIED_EDGE_VALID_FROM_ORIGIN_SQL = `ALTER TABLE edges_unified ADD COLUMN valid_from_origin TEXT NOT NULL DEFAULT '${ValidFromOrigin.Ingestion}'
  CHECK (valid_from_origin IN (${sqlList({ values: Object.values(ValidFromOrigin) })}));
UPDATE edges_unified SET valid_from_origin = (SELECT e.valid_from_origin FROM edges e WHERE e.id = edges_unified.id)
WHERE EXISTS (SELECT 1 FROM edges e WHERE e.id = edges_unified.id);`;
