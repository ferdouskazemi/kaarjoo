-- The employer's logo when the job board's own feed names one (Himalayas, Remote OK, Remotive).
-- The job list shows it; other logos are looked up from the job's pages and cached by the engine.
ALTER TABLE jobs ADD COLUMN company_logo_url TEXT;
