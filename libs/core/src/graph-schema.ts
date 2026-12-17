export const GRAPH_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL CHECK (media_type IN ('meet_transcript', 'chat_screenshot', 'pdf_text', 'pdf_scanned', 'audio', 'zip_whatsapp', 'email', 'url', 'note', 'bank_csv', 'calendar_ics')),
  content_hash TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  ingested_at TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret')),
  injection_suspected INTEGER NOT NULL DEFAULT 0 CHECK (injection_suspected IN (0, 1)),
  title TEXT NOT NULL,
  occurred_at TEXT,
  url TEXT,
  intake_model TEXT NOT NULL,
  divergences TEXT NOT NULL,
  UNIQUE (content_hash, domain, sensitivity)
);

CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('person', 'company', 'other')),
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret')),
  origin_source_id TEXT NOT NULL,
  UNIQUE (canonical_name, domain, sensitivity)
);

CREATE TABLE IF NOT EXISTS entity_aliases (
  normalized_alias TEXT NOT NULL,
  alias TEXT NOT NULL,
  entity_id INTEGER NOT NULL REFERENCES entities (id),
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret')),
  origin_source_id TEXT NOT NULL,
  PRIMARY KEY (normalized_alias, entity_id)
);

CREATE TABLE IF NOT EXISTS evidence (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  kind TEXT NOT NULL CHECK (kind IN ('excerpt', 'mention', 'date')),
  quote TEXT NOT NULL,
  span_start INTEGER,
  span_end INTEGER,
  entity_id INTEGER REFERENCES entities (id),
  iso_date TEXT,
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret'))
);

CREATE INDEX IF NOT EXISTS evidence_by_source ON evidence (source_id);
CREATE INDEX IF NOT EXISTS evidence_by_entity ON evidence (entity_id, source_id);
CREATE INDEX IF NOT EXISTS evidence_by_date ON evidence (iso_date, source_id);

CREATE TABLE IF NOT EXISTS facts (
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
  status TEXT NOT NULL CHECK (status IN ('proposed', 'accepted', 'rejected')),
  source_id TEXT NOT NULL REFERENCES sources (id),
  evidence_id INTEGER REFERENCES evidence (id),
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret'))
);

CREATE INDEX IF NOT EXISTS facts_by_predicate ON facts (subject_entity_id, predicate, status, valid_from);
CREATE INDEX IF NOT EXISTS facts_by_time ON facts (subject_entity_id, valid_from);
CREATE INDEX IF NOT EXISTS facts_by_source ON facts (source_id);
CREATE INDEX IF NOT EXISTS facts_by_scope ON facts (domain, sensitivity);

CREATE TABLE IF NOT EXISTS edges (
  id INTEGER PRIMARY KEY,
  from_entity_id INTEGER NOT NULL REFERENCES entities (id),
  to_entity_id INTEGER NOT NULL REFERENCES entities (id),
  relation TEXT NOT NULL,
  weight INTEGER NOT NULL CHECK (weight > 0),
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret')),
  UNIQUE (from_entity_id, to_entity_id, relation, domain, sensitivity)
);

CREATE INDEX IF NOT EXISTS edges_by_scope ON edges (from_entity_id, domain, sensitivity);

CREATE TABLE IF NOT EXISTS commitments (
  id INTEGER PRIMARY KEY,
  owner_entity_id INTEGER NOT NULL REFERENCES entities (id),
  description TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'done')),
  source_id TEXT NOT NULL REFERENCES sources (id),
  evidence_id INTEGER REFERENCES evidence (id),
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret'))
);

CREATE INDEX IF NOT EXISTS commitments_open ON commitments (status, due_date);
CREATE INDEX IF NOT EXISTS commitments_by_owner ON commitments (owner_entity_id, due_date);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  happened_at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT,
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret'))
);

CREATE INDEX IF NOT EXISTS audit_by_target ON audit (target_table, target_id);

CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5 (
  text,
  kind UNINDEXED,
  reference UNINDEXED,
  source_id UNINDEXED,
  domain UNINDEXED,
  sensitivity UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;
