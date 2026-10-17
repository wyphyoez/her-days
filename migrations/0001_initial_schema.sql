PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY,
 telegram_user_id TEXT UNIQUE,
 display_name TEXT,
 timezone TEXT NOT NULL DEFAULT 'Asia/Yangon',
 mode TEXT NOT NULL DEFAULT 'period' CHECK (mode IN ('period','conception','pregnancy')),
 date_of_birth TEXT,
 cycle_length_days INTEGER NOT NULL DEFAULT 28 CHECK (cycle_length_days BETWEEN 15 AND 60),
 period_length_days INTEGER NOT NULL DEFAULT 5 CHECK (period_length_days BETWEEN 1 AND 15),
 last_period_start TEXT,
 estimated_due_date TEXT,
 ai_consent_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS auth_tokens (
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 expires_at TEXT NOT NULL,
 revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);
CREATE TABLE IF NOT EXISTS period_logs (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 start_date TEXT NOT NULL,
 end_date TEXT,
 flow TEXT CHECK (flow IS NULL OR flow IN ('light','medium','heavy')),
 symptoms_json TEXT NOT NULL DEFAULT '[]',
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(user_id,start_date),
 CHECK(end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_period_logs_user_date ON period_logs(user_id,start_date DESC);
CREATE TABLE IF NOT EXISTS pregnancy_logs (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 due_date TEXT,
 last_period_start TEXT,
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS partner_links (
 id TEXT PRIMARY KEY,
 owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 partner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked')),
 share_period_data INTEGER NOT NULL DEFAULT 0 CHECK (share_period_data IN (0,1)),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 accepted_at TEXT,
 UNIQUE(owner_user_id,partner_user_id),
 CHECK(owner_user_id <> partner_user_id)
);
CREATE INDEX IF NOT EXISTS idx_partner_links_partner ON partner_links(partner_user_id,status);
