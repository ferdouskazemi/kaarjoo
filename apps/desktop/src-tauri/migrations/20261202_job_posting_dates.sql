-- The date the employer's board gives for a posting, and its closing date (ISO-8601 UTC).
-- Before this, the list showed the day Kaarjoo first saw a job as its "posted" date.
ALTER TABLE jobs ADD COLUMN posted_at TEXT;
ALTER TABLE jobs ADD COLUMN expires_at TEXT;
