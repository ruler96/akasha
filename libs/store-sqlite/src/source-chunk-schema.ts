export const SOURCE_CHUNK_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS source_chunks (
  source_id TEXT NOT NULL REFERENCES sources (id),
  chunk_index INTEGER NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret')),
  box_id INTEGER NOT NULL,
  model TEXT NOT NULL,
  vector TEXT NOT NULL,
  PRIMARY KEY (source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS source_chunks_by_model ON source_chunks (model);
`;
