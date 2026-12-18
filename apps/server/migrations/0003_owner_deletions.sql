CREATE TABLE IF NOT EXISTS owner_deletions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  removed TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS owner_deletions_by_owner ON owner_deletions (owner_id);
