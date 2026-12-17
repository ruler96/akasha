CREATE TABLE IF NOT EXISTS owners (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  suspended_at TEXT,
  sessions_valid_after TEXT
);

CREATE TABLE IF NOT EXISTS passkeys (
  credential_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners (id),
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS passkeys_by_owner ON passkeys (owner_id);

CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  owner_id TEXT REFERENCES owners (id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS challenges (
  challenge TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  binding TEXT NOT NULL,
  owner_id TEXT,
  display_name TEXT,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS challenges_by_expiry ON challenges (expires_at);

CREATE TABLE IF NOT EXISTS spent_refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  spent_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS spent_refresh_tokens_by_time ON spent_refresh_tokens (spent_at);
