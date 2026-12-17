// NB ADR 0010: a source carries where and when it came from, at most one current version per external reference in a box, and the media it points to by sha256.
export const PROVENANCE_SCHEMA_SQL = `ALTER TABLE sources ADD COLUMN original_date TEXT;
ALTER TABLE sources ADD COLUMN external_reference TEXT;
ALTER TABLE sources ADD COLUMN superseded_by TEXT;

CREATE UNIQUE INDEX sources_by_external_reference ON sources (box_id, external_reference)
  WHERE external_reference IS NOT NULL AND superseded_by IS NULL;

CREATE TABLE media (
  sha256 TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size >= 0),
  uploaded_at TEXT NOT NULL
) STRICT;

CREATE TABLE source_media (
  source_id TEXT NOT NULL REFERENCES sources (id),
  sha256 TEXT NOT NULL REFERENCES media (sha256),
  PRIMARY KEY (source_id, sha256)
) STRICT;
`;
