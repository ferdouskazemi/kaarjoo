-- Documents prepared for each application (tailored résumé PDF, cover letter text and PDF).
-- They were returned by "Prepare" but never stored, so forms always got the original CV and no
-- cover letter file.
ALTER TABLE applications ADD COLUMN tailored_resume_path TEXT;
ALTER TABLE applications ADD COLUMN cover_letter_text TEXT;
ALTER TABLE applications ADD COLUMN cover_letter_path TEXT;

-- Education from the résumé. It was extracted but never stored (no table), so forms asking for
-- school, degree and field of study could not be filled.
CREATE TABLE IF NOT EXISTS education (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    institution TEXT NOT NULL,
    degree TEXT NOT NULL,
    field_of_study TEXT,
    start_date TEXT,
    end_date TEXT,
    grade TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_education_profile ON education(profile_id);
