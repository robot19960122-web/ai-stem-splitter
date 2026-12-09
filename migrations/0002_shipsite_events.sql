CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL DEFAULT '{}',
  sid TEXT,
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS shipsite_events_occurred_at ON shipsite_events (occurred_at);
