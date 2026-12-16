export const SERVER_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS enrichment_queue (
  source_id TEXT PRIMARY KEY REFERENCES sources (id),
  text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'done')),
  queued_at TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret'))
);

CREATE INDEX IF NOT EXISTS queue_by_status ON enrichment_queue (status, queued_at);

CREATE TABLE IF NOT EXISTS read_audit (
  id INTEGER PRIMARY KEY,
  happened_at TEXT NOT NULL,
  role TEXT NOT NULL,
  client_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  arguments TEXT NOT NULL,
  count INTEGER NOT NULL
);
`;
