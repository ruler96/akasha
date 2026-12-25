export const VERIFICATION_SCHEMA_SQL = `CREATE TABLE source_verification (
  source_id TEXT PRIMARY KEY,
  requested_at TEXT NOT NULL,
  verified_at TEXT
) STRICT;
`;
