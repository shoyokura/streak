-- Music library: several tracks, each streamed in 10-second pieces from
-- /music/<id>/. Same lifecycle as wallpapers (processing → built → live).
CREATE TABLE tracks (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('processing', 'built', 'live', 'failed', 'removed')),
  meta       TEXT NOT NULL DEFAULT '{}',              -- JSON: dur, count, bytes
  error      TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO tracks (id, title, status, meta, created_at)
VALUES ('acoustic', 'Acoustic Love Songs', 'live', '{"dur":3858.828,"count":386}', '2026-12-15T00:00:00.000Z');

-- random: a random track from a random point each visit, then another random track.
-- fixed:  always music_id, from a random point, looping.
INSERT INTO settings (key, value) VALUES ('music_mode', 'random'), ('music_id', '');
