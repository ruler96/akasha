import { defaultBoxSlug } from '@akasha/core';
import { Domain, MediaType, RelationKind, Sensitivity } from '@akasha/core';
import { EnrichmentStatus, EntityKind, EvidenceKind, FactStatus, CommitmentStatus } from '@akasha/core';
import { SCHEMA_NOW_TOKEN } from './schema-clock';

export function sqlList({ values }: { values: string[] }): string {
  return values.map((value) => `'${value}'`).join(', ');
}

const DOMAIN_COLUMN = `domain TEXT NOT NULL CHECK (domain IN (${sqlList({ values: Object.values(Domain) })}))`;
const SENSITIVITY_COLUMN = `sensitivity TEXT NOT NULL CHECK (sensitivity IN (${sqlList({ values: Object.values(Sensitivity) })}))`;
const BOX_COLUMNS = `${DOMAIN_COLUMN},
  ${SENSITIVITY_COLUMN},
  box_id INTEGER NOT NULL,
  FOREIGN KEY (box_id, domain, sensitivity) REFERENCES boxes (id, domain, sensitivity)`;
const MIGRATED_TABLES = [
  'sources',
  'entities',
  'entity_aliases',
  'evidence',
  'facts',
  'commitments',
  'enrichment_queue',
  'audit',
  'search_index',
];
const DROP_ORDER = [
  'search_index',
  'enrichment_queue',
  'commitments',
  'facts',
  'evidence',
  'edges',
  'entity_aliases',
  'entities',
  'audit',
  'sources',
];
const COPIED_COLUMNS: Record<string, string> = {
  sources: `id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences`,
  entities: 'id, canonical_name, kind, domain, sensitivity, origin_source_id',
  entity_aliases: 'normalized_alias, alias, entity_id, domain, sensitivity, origin_source_id',
  evidence: 'id, source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity',
  facts: `id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status,
    source_id, evidence_id, domain, sensitivity`,
  commitments: 'id, owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity',
  enrichment_queue: 'source_id, text, status, queued_at, domain, sensitivity',
  audit: 'id, happened_at, actor, action, target_table, target_id, detail, domain, sensitivity',
  search_index: 'text, kind, reference, source_id, domain, sensitivity',
};

function backupStatements(): string {
  return MIGRATED_TABLES.map((table) => `CREATE TABLE ${table}_backup AS SELECT * FROM ${table};`).join('\n');
}

function dropStatements(): string {
  return DROP_ORDER.map((table) => `DROP TABLE ${table};`).join('\n');
}

function defaultBoxIdOf({ table }: { table: string }): string {
  return `(SELECT boxes.id FROM boxes WHERE boxes.slug = ${table}_backup.domain || '-' || ${table}_backup.sensitivity)`;
}

function restoreStatements(): string {
  return MIGRATED_TABLES.map(
    (table) =>
      `INSERT INTO ${table} (${COPIED_COLUMNS[table]}, box_id) SELECT ${COPIED_COLUMNS[table]}, ${defaultBoxIdOf({ table })} FROM ${table}_backup;`,
  ).join('\n');
}

function backupDrops(): string {
  return MIGRATED_TABLES.map((table) => `DROP TABLE ${table}_backup;`).join('\n');
}

const SEED_BOXES = `WITH seed (slug, name, domain, sensitivity) AS (VALUES
${Object.values(Domain)
  .flatMap((domain) =>
    Object.values(Sensitivity).map(
      (sensitivity) => `  ('${defaultBoxSlug({ domain, sensitivity })}', '${domain} ${sensitivity}', '${domain}', '${sensitivity}')`,
    ),
  )
  .join(',\n')})
INSERT INTO boxes (slug, name, domain, sensitivity, created_at) SELECT slug, name, domain, sensitivity, '${SCHEMA_NOW_TOKEN}' FROM seed;`;

// NB ADR 0008: every existing row moves into the default box of its domain and sensitivity, so no row changes visibility.
export const BOXES_SCHEMA_SQL = `CREATE TABLE boxes (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  ${DOMAIN_COLUMN},
  ${SENSITIVITY_COLUMN},
  restricted INTEGER NOT NULL DEFAULT 0 CHECK (restricted IN (0, 1)),
  created_at TEXT NOT NULL,
  archived_at TEXT,
  UNIQUE (id, domain, sensitivity)
);

${SEED_BOXES}

${backupStatements()}

${dropStatements()}

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL CHECK (media_type IN (${sqlList({ values: Object.values(MediaType) })})),
  content_hash TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  ingested_at TEXT NOT NULL,
  injection_suspected INTEGER NOT NULL DEFAULT 0 CHECK (injection_suspected IN (0, 1)),
  title TEXT NOT NULL,
  occurred_at TEXT,
  url TEXT,
  intake_model TEXT NOT NULL,
  divergences TEXT NOT NULL,
  ${BOX_COLUMNS},
  UNIQUE (content_hash, box_id)
);

CREATE TABLE entities (
  id INTEGER PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (${sqlList({ values: Object.values(EntityKind) })})),
  origin_source_id TEXT NOT NULL,
  ${BOX_COLUMNS},
  UNIQUE (canonical_name, box_id)
);

CREATE TABLE entity_aliases (
  normalized_alias TEXT NOT NULL,
  alias TEXT NOT NULL,
  entity_id INTEGER NOT NULL REFERENCES entities (id),
  origin_source_id TEXT NOT NULL,
  ${BOX_COLUMNS},
  PRIMARY KEY (normalized_alias, entity_id)
);

CREATE TABLE evidence (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  kind TEXT NOT NULL CHECK (kind IN (${sqlList({ values: Object.values(EvidenceKind) })})),
  quote TEXT NOT NULL,
  span_start INTEGER,
  span_end INTEGER,
  entity_id INTEGER REFERENCES entities (id),
  iso_date TEXT,
  ${BOX_COLUMNS}
);

CREATE INDEX evidence_by_source ON evidence (source_id);
CREATE INDEX evidence_by_entity ON evidence (entity_id, source_id);
CREATE INDEX evidence_by_date ON evidence (iso_date, source_id);

CREATE TABLE facts (
  id INTEGER PRIMARY KEY,
  subject_entity_id INTEGER NOT NULL REFERENCES entities (id),
  predicate TEXT NOT NULL,
  object_text TEXT NOT NULL,
  object_entity_id INTEGER REFERENCES entities (id),
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  superseded_by INTEGER REFERENCES facts (id),
  confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  origin_model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${sqlList({ values: Object.values(FactStatus) })})),
  source_id TEXT NOT NULL REFERENCES sources (id),
  evidence_id INTEGER REFERENCES evidence (id),
  ${BOX_COLUMNS}
);

CREATE INDEX facts_by_predicate ON facts (subject_entity_id, predicate, status, valid_from);
CREATE INDEX facts_by_time ON facts (subject_entity_id, valid_from);
CREATE INDEX facts_by_source ON facts (source_id);
CREATE INDEX facts_by_box ON facts (box_id);

CREATE TABLE edges (
  id INTEGER PRIMARY KEY,
  from_entity_id INTEGER NOT NULL REFERENCES entities (id),
  to_entity_id INTEGER NOT NULL REFERENCES entities (id),
  relation TEXT NOT NULL CHECK (relation IN (${sqlList({ values: Object.values(RelationKind) })})),
  label TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  origin_model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${sqlList({ values: Object.values(FactStatus) })})),
  evidence TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources (id),
  ${BOX_COLUMNS},
  CHECK (from_entity_id <> to_entity_id),
  UNIQUE (from_entity_id, to_entity_id, relation, valid_from)
);

CREATE INDEX edges_by_from ON edges (box_id, from_entity_id);
CREATE INDEX edges_by_to ON edges (box_id, to_entity_id);
CREATE INDEX edges_by_source ON edges (source_id);

CREATE TABLE commitments (
  id INTEGER PRIMARY KEY,
  owner_entity_id INTEGER NOT NULL REFERENCES entities (id),
  description TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${sqlList({ values: Object.values(CommitmentStatus) })})),
  source_id TEXT NOT NULL REFERENCES sources (id),
  evidence_id INTEGER REFERENCES evidence (id),
  ${BOX_COLUMNS}
);

CREATE INDEX commitments_open ON commitments (status, due_date);
CREATE INDEX commitments_by_owner ON commitments (owner_entity_id, due_date);

CREATE TABLE enrichment_queue (
  source_id TEXT PRIMARY KEY REFERENCES sources (id),
  text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${sqlList({ values: Object.values(EnrichmentStatus) })})),
  queued_at TEXT NOT NULL,
  ${BOX_COLUMNS}
);

CREATE INDEX queue_by_status ON enrichment_queue (status, queued_at);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY,
  happened_at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT,
  ${BOX_COLUMNS}
);

CREATE INDEX audit_by_target ON audit (target_table, target_id);

CREATE TABLE identity_links (
  entity_a_id INTEGER NOT NULL REFERENCES entities (id),
  entity_b_id INTEGER NOT NULL REFERENCES entities (id),
  confirmed_at TEXT NOT NULL,
  PRIMARY KEY (entity_a_id, entity_b_id),
  CHECK (entity_a_id < entity_b_id)
);

CREATE VIRTUAL TABLE search_index USING fts5 (
  text,
  kind UNINDEXED,
  reference UNINDEXED,
  source_id UNINDEXED,
  domain UNINDEXED,
  sensitivity UNINDEXED,
  box_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);

${restoreStatements()}

${backupDrops()}
`;
