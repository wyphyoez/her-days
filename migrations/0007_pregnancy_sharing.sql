-- Pregnancy tracker data, partner sharing and notifications.
ALTER TABLE partner_links ADD COLUMN share_pregnancy_data INTEGER NOT NULL DEFAULT 0;
ALTER TABLE partner_links ADD COLUMN pregnancy_notifications_allowed INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS pregnancy_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  lmp_date TEXT,
  due_date TEXT,
  conception_date TEXT,
  ivf_transfer_date TEXT,
  ivf_embryo_age INTEGER,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (lmp_date IS NULL OR (length(lmp_date) = 10 AND date(lmp_date) = lmp_date)),
  CHECK (due_date IS NULL OR (length(due_date) = 10 AND date(due_date) = due_date)),
  CHECK (conception_date IS NULL OR (length(conception_date) = 10 AND date(conception_date) = conception_date)),
  CHECK (ivf_transfer_date IS NULL OR (length(ivf_transfer_date) = 10 AND date(ivf_transfer_date) = ivf_transfer_date)),
  CHECK (ivf_embryo_age IS NULL OR ivf_embryo_age IN (3,5))
);

CREATE TABLE IF NOT EXISTS prenatal_appointments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  appointment_date TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (length(appointment_date) = 10 AND date(appointment_date) = appointment_date)
);
CREATE INDEX IF NOT EXISTS idx_prenatal_appointments_user_date ON prenatal_appointments(user_id, appointment_date);
