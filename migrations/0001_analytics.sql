-- Kaleidoscoping usage events. No cookies, IP addresses, drawings or full URLs are stored.
CREATE TABLE IF NOT EXISTS k_events (
  id TEXT PRIMARY KEY,            -- random per event (dedupes retries)
  session_id TEXT NOT NULL,       -- random per browser tab, resets after 30 idle minutes
  event TEXT NOT NULL,
  page TEXT NOT NULL,             -- app | about
  value TEXT,                     -- e.g. pattern id, paint name, size, save method
  grp TEXT,                       -- pattern in use when the event happened
  num INTEGER,                    -- counts, e.g. strokes in an activity summary
  duration_ms INTEGER,            -- visible time on the page in an activity summary
  is_return INTEGER,              -- 1 if this browser has visited before (a flag, not an ID)
  country TEXT,                   -- from Cloudflare
  device TEXT,                    -- mobile | desktop
  platform TEXT,                  -- android | iphone | ipad | windows | macos | linux | other | unknown
  referrer_host TEXT,             -- hostname only
  created_at INTEGER NOT NULL     -- server time, UTC epoch ms
);
CREATE INDEX IF NOT EXISTS k_events_time ON k_events(created_at, event);
CREATE INDEX IF NOT EXISTS k_events_session ON k_events(session_id);
