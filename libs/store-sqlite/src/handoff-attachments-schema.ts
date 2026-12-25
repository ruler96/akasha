export const HANDOFF_ATTACHMENTS_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS handoff_attachments (
  id INTEGER PRIMARY KEY,
  handoff_id INTEGER NOT NULL REFERENCES handoffs (id),
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (handoff_id, sha256)
);

CREATE INDEX IF NOT EXISTS handoff_attachments_by_handoff ON handoff_attachments (handoff_id, id);

CREATE TABLE IF NOT EXISTS handoff_attachment_reads (
  pickup_id INTEGER NOT NULL,
  attachment_id INTEGER NOT NULL REFERENCES handoff_attachments (id),
  bytes_read INTEGER NOT NULL,
  done INTEGER NOT NULL,
  PRIMARY KEY (pickup_id, attachment_id)
);
`;
