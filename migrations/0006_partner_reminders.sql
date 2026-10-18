ALTER TABLE partner_links ADD COLUMN remind_upcoming INTEGER NOT NULL DEFAULT 0 CHECK (remind_upcoming IN (0, 1));
ALTER TABLE partner_links ADD COLUMN remind_started INTEGER NOT NULL DEFAULT 0 CHECK (remind_started IN (0, 1));
ALTER TABLE partner_links ADD COLUMN partner_reminders_allowed INTEGER NOT NULL DEFAULT 0 CHECK (partner_reminders_allowed IN (0, 1));
ALTER TABLE partner_links ADD COLUMN reminder_consent_requested_at TEXT;
ALTER TABLE partner_links ADD COLUMN partner_reminders_consented_at TEXT;

CREATE TABLE IF NOT EXISTS partner_reminder_deliveries (
  link_id TEXT NOT NULL REFERENCES partner_links(id) ON DELETE CASCADE,
  reminder_type TEXT NOT NULL CHECK (reminder_type IN ('upcoming', 'started')),
  event_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent')),
  created_at TEXT NOT NULL,
  sent_at TEXT,
  PRIMARY KEY (link_id, reminder_type, event_date)
);
