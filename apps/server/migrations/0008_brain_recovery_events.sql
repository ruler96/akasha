CREATE TABLE IF NOT EXISTS brain_recovery_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL REFERENCES owners (id),
  kind TEXT NOT NULL CHECK (kind IN ('bookmark', 'restore')),
  status TEXT NOT NULL CHECK (status IN ('armed', 'completed', 'failed')),
  failure TEXT CHECK (failure IS NULL OR failure IN ('bookmark', 'store', 'arm', 'restart', 'confirm', 'settle')),
  bookmark TEXT NOT NULL,
  reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS brain_recovery_events_by_owner ON brain_recovery_events (owner_id);
