-- Anonymous browser ID (random, stored only in the browser; hashed before it is saved here),
-- so the stats can count users and returning users without accounts or cookies.
ALTER TABLE k_events ADD COLUMN visitor_id TEXT;
CREATE INDEX IF NOT EXISTS k_events_visitor ON k_events(visitor_id, created_at);
