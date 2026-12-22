// NB ADR 0013: a verification is requested at intake and answered once the verifier has answered; the record lives beside the source so no exported column changes.
export const VERIFICATION_SCHEMA_SQL = `CREATE TABLE source_verification (
  source_id TEXT PRIMARY KEY,
  requested_at TEXT NOT NULL,
  verified_at TEXT
) STRICT;
`;
