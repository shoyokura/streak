-- DSA tracker: sheets (e.g. "Striver A2Z") with a deadline that can be set only
-- once, and a log of solved questions. As with habits, the rules live HERE as
-- well as in the Worker, so even a bug or a direct SQL call cannot break them.

-- ── Sheets ───────────────────────────────────────────────────────────────
CREATE TABLE dsa_sheets (
  id              INTEGER PRIMARY KEY,
  name            TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  total           INTEGER NOT NULL CHECK (total BETWEEN 1 AND 5000),
  solved          INTEGER NOT NULL DEFAULT 0,  -- kept by the triggers on dsa_solves
  created_at      INTEGER NOT NULL,            -- epoch ms
  deadline_at     INTEGER,                     -- epoch ms; set once, never changed or removed
  deadline_set_at INTEGER,
  done_at         INTEGER                      -- when solved first reached total (kept by triggers)
);
-- A deadline must be in the future when it is set...
CREATE TRIGGER dsa_deadline_future_new BEFORE INSERT ON dsa_sheets
WHEN NEW.deadline_at IS NOT NULL AND NEW.deadline_at <= CAST(strftime('%s', 'now') AS INTEGER) * 1000
BEGIN SELECT RAISE(ABORT, 'the deadline must be in the future'); END;
CREATE TRIGGER dsa_deadline_future BEFORE UPDATE OF deadline_at ON dsa_sheets
WHEN OLD.deadline_at IS NULL AND NEW.deadline_at IS NOT NULL
  AND NEW.deadline_at <= CAST(strftime('%s', 'now') AS INTEGER) * 1000
BEGIN SELECT RAISE(ABORT, 'the deadline must be in the future'); END;
-- ...and once set, it can never be changed or removed.
CREATE TRIGGER dsa_deadline_once BEFORE UPDATE OF deadline_at, deadline_set_at ON dsa_sheets
WHEN OLD.deadline_at IS NOT NULL
  AND (NEW.deadline_at IS NOT OLD.deadline_at OR NEW.deadline_set_at IS NOT OLD.deadline_set_at)
BEGIN SELECT RAISE(ABORT, 'a deadline can never be changed or removed'); END;
-- A sheet's size can only grow (shrinking it would be a way to "finish").
CREATE TRIGGER dsa_total_up BEFORE UPDATE OF total ON dsa_sheets
WHEN NEW.total < OLD.total
BEGIN SELECT RAISE(ABORT, 'a sheet''s total can only go up'); END;
CREATE TRIGGER dsa_sheet_fixed BEFORE UPDATE OF id, name, created_at ON dsa_sheets
WHEN NEW.id IS NOT OLD.id OR NEW.name IS NOT OLD.name OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT, 'sheets cannot be renamed'); END;
-- Only a mistake can be removed: a sheet with no deadline and nothing logged.
CREATE TRIGGER dsa_sheet_keep BEFORE DELETE ON dsa_sheets
WHEN OLD.deadline_at IS NOT NULL OR EXISTS (SELECT 1 FROM dsa_solves WHERE sheet_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'a sheet with a deadline or logged questions cannot be deleted'); END;

-- ── Solved questions: today only, never edited, undo within 2 minutes ────
CREATE TABLE dsa_solves (
  id       INTEGER PRIMARY KEY,
  sheet_id INTEGER NOT NULL REFERENCES dsa_sheets(id),
  day      TEXT    NOT NULL,                        -- YYYY-MM-DD (IST), always today
  at       INTEGER NOT NULL,                        -- epoch ms
  n        INTEGER NOT NULL DEFAULT 1 CHECK (n BETWEEN 1 AND 50),
  title    TEXT    NOT NULL DEFAULT '' CHECK (length(title) <= 120),
  link     TEXT    NOT NULL DEFAULT '' CHECK (length(link) <= 300),
  topic    TEXT    NOT NULL DEFAULT '' CHECK (length(topic) <= 30),
  level    TEXT    NOT NULL DEFAULT '' CHECK (level IN ('', 'easy', 'medium', 'hard')),
  site     TEXT    NOT NULL DEFAULT '' CHECK (length(site) <= 30),
  minutes  INTEGER CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 600)
);
CREATE INDEX dsa_solves_day ON dsa_solves (day);
CREATE INDEX dsa_solves_sheet ON dsa_solves (sheet_id, day);
CREATE TRIGGER dsa_solves_today BEFORE INSERT ON dsa_solves
WHEN NEW.day <> date('now', '+330 minutes')
  OR (SELECT id FROM dsa_sheets WHERE id = NEW.sheet_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'questions can only be logged for today (IST)'); END;
CREATE TRIGGER dsa_solves_fixed BEFORE UPDATE ON dsa_solves
BEGIN SELECT RAISE(ABORT, 'logged questions cannot be edited'); END;
CREATE TRIGGER dsa_solves_undo BEFORE DELETE ON dsa_solves
WHEN OLD.at < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 120000
BEGIN SELECT RAISE(ABORT, 'a logged question can only be undone within 2 minutes'); END;

-- ── Running totals, so a page load reads a few rows instead of every log ──
CREATE TABLE dsa_days (
  day TEXT PRIMARY KEY,
  n   INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE TRIGGER dsa_solves_added AFTER INSERT ON dsa_solves BEGIN
  UPDATE dsa_sheets SET
    solved = solved + NEW.n,
    done_at = CASE WHEN done_at IS NULL AND solved + NEW.n >= total THEN NEW.at ELSE done_at END
  WHERE id = NEW.sheet_id;
  INSERT OR IGNORE INTO dsa_days (day, n) VALUES (NEW.day, 0);
  UPDATE dsa_days SET n = n + NEW.n WHERE day = NEW.day;
END;
CREATE TRIGGER dsa_solves_undone AFTER DELETE ON dsa_solves BEGIN
  UPDATE dsa_sheets SET
    solved = solved - OLD.n,
    done_at = CASE WHEN solved - OLD.n < total THEN NULL ELSE done_at END
  WHERE id = OLD.sheet_id;
  UPDATE dsa_days SET n = n - OLD.n WHERE day = OLD.day;
END;

-- Daily target (0 = none) and the habit that solving ticks ('' = none).
INSERT INTO settings (key, value) VALUES ('dsa_target', '0'), ('dsa_habit', '');
