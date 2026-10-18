CREATE TABLE IF NOT EXISTS ai_consents (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0, 1)),
  share_period_history INTEGER NOT NULL DEFAULT 0 CHECK (share_period_history IN (0, 1)),
  consented_at TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS ai_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0 AND request_count <= 10),
  PRIMARY KEY (user_id, usage_date)
);

INSERT INTO d1_migrations (name) VALUES ('0005_ai_consent.sql');
