export const SOURCE_EMBEDDING_FAILURE_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS source_embedding_failures (
  source_id TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  next_attempt_at INTEGER NOT NULL,
  last_failure TEXT NOT NULL
);
`;
