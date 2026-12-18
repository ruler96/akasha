export const SOURCE_VECTOR_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS source_vectors (
  source_id TEXT PRIMARY KEY REFERENCES sources (id),
  domain TEXT NOT NULL CHECK (domain IN ('mind', 'relationships', 'work', 'money', 'health', 'legal', 'ideas', 'home')),
  sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'personal', 'intimate', 'secret')),
  box_id INTEGER NOT NULL,
  model TEXT NOT NULL,
  vector TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS source_vectors_by_model ON source_vectors (model);
`;
