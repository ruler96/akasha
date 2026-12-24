// NB ADR 0010: a restore keeps its session, the map from exported ids to new ids and the supersession links not yet resolvable only until the last batch.
export const RESTORE_SCHEMA_SQL = `CREATE TABLE restore_session (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at TEXT NOT NULL
) STRICT;

CREATE TABLE restore_map (
  kind TEXT NOT NULL,
  old_id INTEGER NOT NULL,
  new_id INTEGER NOT NULL,
  PRIMARY KEY (kind, old_id)
) STRICT;

CREATE TABLE restore_pending (
  fact_old_id INTEGER PRIMARY KEY,
  target_old_id INTEGER NOT NULL
) STRICT;
`;

// NB a restore stages its records here until its last batch commits them in one transaction; an abandoned restore drops them.
export const RESTORE_BUFFER_SCHEMA_SQL = `ALTER TABLE restore_session ADD COLUMN format_version INTEGER;

CREATE TABLE restore_buffer (
  position INTEGER PRIMARY KEY,
  record_json TEXT NOT NULL,
  kind TEXT NOT NULL,
  old_id INTEGER,
  source_id TEXT
) STRICT;

CREATE INDEX restore_buffer_identity ON restore_buffer (kind, old_id);
`;

export const RESTORE_SESSION_REFUSED_SQL = `ALTER TABLE restore_session ADD COLUMN refused INTEGER NOT NULL DEFAULT 0;
`;

export const RESTORE_BUFFER_IDENTITY_SQL = `DROP INDEX restore_buffer_identity;

CREATE UNIQUE INDEX restore_buffer_identity ON restore_buffer (kind, old_id, json_extract(record_json, '$.record'));
`;

export const RESTORE_BUFFER_RECORD_IDENTITY_SQL = `DROP INDEX restore_buffer_identity;

ALTER TABLE restore_buffer ADD COLUMN identity TEXT;

CREATE UNIQUE INDEX restore_buffer_identity ON restore_buffer (identity) WHERE identity IS NOT NULL;
`;
