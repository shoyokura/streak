-- 期日 Events: dates you count down to (an exam, placements...). Each one is
-- locked once saved: never edited, never deleted. Past events stay as a record.
CREATE TABLE events (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  at         INTEGER NOT NULL,                 -- epoch ms of the moment counted down to
  created_at INTEGER NOT NULL                  -- epoch ms
);
CREATE INDEX events_at ON events (at);
CREATE TRIGGER events_future BEFORE INSERT ON events
WHEN NEW.at <= CAST(strftime('%s', 'now') AS INTEGER) * 1000
BEGIN SELECT RAISE(ABORT, 'an event must be in the future'); END;
CREATE TRIGGER events_locked BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'events cannot be edited'); END;
CREATE TRIGGER events_kept BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'events cannot be deleted'); END;
