// NB ADR 0013: a source is verified once Jev has answered for it, in every box; the mark lives beside the source so no exported column changes.
export const VERIFICATION_SCHEMA_SQL = `CREATE TABLE source_verification (
  source_id TEXT PRIMARY KEY,
  verified_at TEXT NOT NULL
) STRICT;
`;
