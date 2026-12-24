export const HANDOFF_ATTACHMENTS_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS handoff_attachments (
  id INTEGER PRIMARY KEY,
  handoff_id INTEGER NOT NULL REFERENCES handoffs (id),
  source_id TEXT NOT NULL REFERENCES sources (id),
  UNIQUE (handoff_id, source_id)
);

CREATE INDEX IF NOT EXISTS handoff_attachments_by_handoff ON handoff_attachments (handoff_id, id);
`;
