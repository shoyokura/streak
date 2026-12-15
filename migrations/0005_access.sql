-- Private by default: owner devices, a settings password and one-time guest links.

-- One-time guest links. Only a SHA-256 of each link's secret part is stored.
CREATE TABLE shares (
  id           TEXT PRIMARY KEY,               -- short public id, for the list in Settings
  token_hash   TEXT NOT NULL UNIQUE,
  label        TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  opened_at    INTEGER,
  cancelled_at INTEGER
);
-- A link is opened at most once, and an opened link stays opened.
CREATE TRIGGER shares_open_once BEFORE UPDATE OF opened_at ON shares
  WHEN OLD.opened_at IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'link already used'); END;

-- Wrong passwords and wrong owner links, for the lockout (kept one day).
CREATE TABLE auth_failures (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX auth_failures_at ON auth_failures (at);
CREATE INDEX auth_failures_ip ON auth_failures (ip, at);

-- Bumping the epoch signs every device out. The owner link is made in Settings.
INSERT INTO settings (key, value) VALUES ('session_epoch', '1'), ('owner_key_hash', '');

