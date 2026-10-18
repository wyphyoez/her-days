CREATE TABLE IF NOT EXISTS partner_invites (
 id TEXT PRIMARY KEY,
 owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 code_hash TEXT NOT NULL UNIQUE,
 expires_at TEXT NOT NULL,
 used_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
 used_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_partner_invites_owner ON partner_invites(owner_user_id, used_at);
INSERT INTO d1_migrations (name) VALUES ('0003_partner_invites.sql');
