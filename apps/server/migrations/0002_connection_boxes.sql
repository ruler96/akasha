CREATE TABLE IF NOT EXISTS connection_boxes (
  grant_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners (id),
  mode TEXT NOT NULL CHECK (mode IN ('all', 'selected')),
  boxes TEXT NOT NULL,
  answered_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS connection_boxes_by_owner ON connection_boxes (owner_id);

CREATE TABLE IF NOT EXISTS box_approvals (
  id TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES owners (id),
  mode TEXT NOT NULL CHECK (mode IN ('all', 'selected')),
  boxes TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK (consumed IN (0, 1))
);

CREATE INDEX IF NOT EXISTS box_approvals_by_grant ON box_approvals (grant_id);
CREATE INDEX IF NOT EXISTS box_approvals_by_expiry ON box_approvals (expires_at);
