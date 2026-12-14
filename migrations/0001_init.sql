-- SHOYO schema. Discipline rules are enforced HERE as well as in the Worker:
-- even a bug or a direct SQL call cannot edit habits, back-date check-ins,
-- or delete history.

-- ── Habits: permanent and immutable once created ─────────────────────────
CREATE TABLE habits (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  icon       TEXT    NOT NULL CHECK (length(icon) BETWEEN 1 AND 16),
  target     TEXT    NOT NULL DEFAULT '' CHECK (length(target) <= 80),
  start_day  TEXT    NOT NULL,                       -- YYYY-MM-DD (IST)
  weekdays   INTEGER NOT NULL CHECK (weekdays BETWEEN 1 AND 127), -- bit0=Mon … bit6=Sun
  created_at TEXT    NOT NULL
);
CREATE TRIGGER habits_start_not_past BEFORE INSERT ON habits
WHEN NEW.start_day < date('now', '+330 minutes')
BEGIN SELECT RAISE(ABORT, 'start date cannot be in the past'); END;
CREATE TRIGGER habits_immutable BEFORE UPDATE ON habits
BEGIN SELECT RAISE(ABORT, 'habits cannot be edited'); END;
CREATE TRIGGER habits_permanent BEFORE DELETE ON habits
BEGIN SELECT RAISE(ABORT, 'habits cannot be deleted'); END;

-- ── Check-ins: one per habit per day, only for "today" in IST ────────────
CREATE TABLE checkins (
  habit_id   INTEGER NOT NULL REFERENCES habits(id),
  day        TEXT    NOT NULL,                       -- YYYY-MM-DD (IST)
  created_at TEXT    NOT NULL,
  PRIMARY KEY (habit_id, day)
) WITHOUT ROWID;
CREATE TRIGGER checkins_today_only BEFORE INSERT ON checkins
WHEN NEW.day <> date('now', '+330 minutes')
BEGIN SELECT RAISE(ABORT, 'check-ins are only allowed for today (IST)'); END;
CREATE TRIGGER checkins_started BEFORE INSERT ON checkins
WHEN NEW.day < (SELECT start_day FROM habits WHERE id = NEW.habit_id)
  OR (SELECT id FROM habits WHERE id = NEW.habit_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'habit has not started'); END;
CREATE TRIGGER checkins_required_day BEFORE INSERT ON checkins
WHEN (((SELECT weekdays FROM habits WHERE id = NEW.habit_id)
       >> ((CAST(strftime('%w', NEW.day) AS INTEGER) + 6) % 7)) & 1) = 0
BEGIN SELECT RAISE(ABORT, 'today is a rest day for this habit'); END;
CREATE TRIGGER checkins_immutable BEFORE UPDATE ON checkins
BEGIN SELECT RAISE(ABORT, 'check-ins cannot be edited'); END;
CREATE TRIGGER checkins_permanent BEFORE DELETE ON checkins
BEGIN SELECT RAISE(ABORT, 'check-ins cannot be deleted'); END;

-- ── Reward milestones: append-only ───────────────────────────────────────
CREATE TABLE milestones (
  id         INTEGER PRIMARY KEY,
  habit_id   INTEGER NOT NULL REFERENCES habits(id),
  days       INTEGER NOT NULL CHECK (days BETWEEN 1 AND 3650),
  reward     TEXT    NOT NULL CHECK (length(reward) BETWEEN 1 AND 80),
  created_at TEXT    NOT NULL,
  UNIQUE (habit_id, days)
);
CREATE TRIGGER milestones_immutable BEFORE UPDATE ON milestones
BEGIN SELECT RAISE(ABORT, 'milestones cannot be edited'); END;
CREATE TRIGGER milestones_permanent BEFORE DELETE ON milestones
BEGIN SELECT RAISE(ABORT, 'milestones cannot be deleted'); END;

-- ── Unlocks: each milestone unlocks at most once, forever ────────────────
CREATE TABLE unlocks (
  milestone_id INTEGER PRIMARY KEY REFERENCES milestones(id),
  habit_id     INTEGER NOT NULL REFERENCES habits(id),
  day          TEXT    NOT NULL,
  streak       INTEGER NOT NULL,
  created_at   TEXT    NOT NULL
);
CREATE TRIGGER unlocks_immutable BEFORE UPDATE ON unlocks
BEGIN SELECT RAISE(ABORT, 'unlocks cannot be edited'); END;
CREATE TRIGGER unlocks_permanent BEFORE DELETE ON unlocks
BEGIN SELECT RAISE(ABORT, 'unlocks cannot be deleted'); END;

-- ── Wallpapers / themes ──────────────────────────────────────────────────
CREATE TABLE media (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  title      TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('processing', 'built', 'live', 'failed', 'removed')),
  meta       TEXT NOT NULL DEFAULT '{}',              -- JSON: lqip, palette, files, w, h, dur
  fx         REAL NOT NULL DEFAULT 0.5,
  fy         REAL NOT NULL DEFAULT 0.5,
  error      TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES ('theme_mode', 'random'), ('theme_id', '');

-- ── Passwordless device trust (WebAuthn passkeys) ────────────────────────
CREATE TABLE passkeys (
  id         TEXT PRIMARY KEY,                        -- base64url credential id
  jwk        TEXT NOT NULL,
  alg        INTEGER NOT NULL,
  counter    INTEGER NOT NULL DEFAULT 0,
  name       TEXT NOT NULL DEFAULT 'Device',
  created_at TEXT NOT NULL,
  last_used  TEXT
);
CREATE TABLE sessions (
  hash       TEXT PRIMARY KEY,                        -- sha-256 of the cookie token
  passkey_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE challenges (
  id         TEXT PRIMARY KEY,
  challenge  TEXT NOT NULL,
  kind       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
