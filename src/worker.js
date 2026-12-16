// SHOYO — Cloudflare Worker: pages (with server state inlined), API and the
// media pipeline. Static files (JS/CSS/fonts/wallpapers/music) are served by
// Workers Static Assets before this code ever runs.
import {
  dayNum, dayStr, parseDay, nextResetMs, isRequired, computeStreak, history, newlyReached, weekdayIdx, DAY_MS,
} from './streak.js';
import {
  readCookie, makeCookie, clearCookie, levelOf, epochOf, checkPassword, lockedOut, recordFailure,
  randomToken, sha256, days, OWNER_DAYS, ADMIN_DAYS, SHARE_DAYS,
} from './auth.js';
import { closedPage, loginPage, tapPage, usedPage, ownerLinkBad, tooMany, SECURITY_HEADERS } from './gate.js';

const MAX_UPLOAD = 80 * 1024 * 1024;
const STALE_MS = 60 * 60 * 1000; // the media workflow times out after 40 minutes

// ─── helpers ───────────────────────────────────────────────────────────────
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
const fail = (status, error, extra = {}) => json({ error, ...extra }, status);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const nowIso = () => new Date().toISOString();
const graphemes = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;
// Habit icon names (line drawings in public/assets/hicons.js; a unit test keeps
// the two lists the same).
const HABIT_ICONS = ['code', 'laptop', 'keyboard', 'book', 'study', 'pen', 'brain', 'lotus', 'mic', 'speech', 'languages',
  'dumbbell', 'run', 'walk', 'bike', 'swim', 'heart', 'water', 'salad', 'apple', 'coffee', 'pill', 'sunrise', 'moon', 'alarm',
  'phone', 'music', 'guitar', 'piano', 'palette', 'camera', 'wallet', 'target', 'tasks', 'clean', 'sprout', 'pray'];
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

async function body(req) {
  try { return await req.json(); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

// ─── helpers: signatures ─────────────────────────────────────────────────
function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
// ─── state ─────────────────────────────────────────────────────────────────
function palette(meta) {
  const p = meta.palette || {};
  return {
    mode: p.mode === 'light' ? 'light' : 'dark',
    accent: p.accent || '#ffb38a',
    accent2: p.accent2 || p.accent || '#ffd9b8',
    tint: p.tint || p.ink || '#0b0c12',
  };
}

async function promoteBuilt(env, rows, table) {
  // An upload is live as soon as the deploy that follows the media workflow's
  // commit serves its files: the Worker sees meta.json and takes its details from
  // it (the workflow's signed hook, when configured, only marks it earlier).
  const dir = table === 'tracks' ? 'music' : 'wallpapers';
  for (const m of rows) {
    if (m.status !== 'built' && m.status !== 'processing') continue;
    const r = await env.ASSETS.fetch(new Request(`https://assets.local/${dir}/${m.id}/meta.json`));
    if (r.ok) {
      const meta = await r.text();
      await env.DB.prepare(`UPDATE ${table} SET status = 'live', meta = ?, error = NULL WHERE id = ? AND status IN ('processing', 'built')`).bind(meta, m.id).run();
      Object.assign(m, { status: 'live', meta, error: null });
    } else if (m.status === 'processing' && Date.now() - Date.parse(m.created_at) > STALE_MS) {
      const error = 'Processing did not finish. Check the media workflow on GitHub, then remove and upload again.';
      await env.DB.prepare(`UPDATE ${table} SET status = 'failed', error = ? WHERE id = ? AND status = 'processing'`).bind(error, m.id).run();
      Object.assign(m, { status: 'failed', error });
    }
  }
}

async function loadState(env) {
  const now = Date.now();
  const today = dayNum(now);
  // DSA: days back for the heatmap, the last 7 days for pace, and this week + month for reports.
  const todayS = dayStr(today), monthFrom = parseDay(todayS.slice(0, 8) + '01');
  const periodFrom = dayStr(Math.min(monthFrom, today - weekdayIdx(today)));
  const [habits, checkins, milestones, unlocks, media, tracks, settings, shares, dSheets, dDays, dWeek, dLog, dRows, events] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM habits ORDER BY id'),
    env.DB.prepare('SELECT habit_id, day FROM checkins'),
    env.DB.prepare('SELECT id, habit_id, days, reward FROM milestones ORDER BY habit_id, days'),
    env.DB.prepare('SELECT milestone_id, habit_id, day, streak FROM unlocks'),
    env.DB.prepare("SELECT id, kind, title, status, meta, fx, fy, error, created_at FROM media WHERE status <> 'removed' ORDER BY created_at, id"),
    env.DB.prepare("SELECT id, title, status, meta, error, created_at FROM tracks WHERE status <> 'removed' ORDER BY created_at, id"),
    env.DB.prepare('SELECT key, value FROM settings'),
    env.DB.prepare('SELECT id, label, created_at, expires_at, opened_at, cancelled_at FROM shares ORDER BY created_at DESC LIMIT 60'),
    env.DB.prepare('SELECT * FROM dsa_sheets ORDER BY id'),
    env.DB.prepare('SELECT day, n FROM dsa_days WHERE day >= ? AND n > 0').bind(dayStr(today - 400)),
    env.DB.prepare('SELECT sheet_id, SUM(n) AS n FROM dsa_solves WHERE day >= ? GROUP BY sheet_id').bind(dayStr(today - 6)),
    env.DB.prepare('SELECT id, sheet_id, n, title, link, topic, level, site, minutes, at FROM dsa_solves WHERE day = ? ORDER BY id DESC LIMIT 100').bind(todayS),
    env.DB.prepare('SELECT day, sheet_id, topic, level, SUM(n) AS n, SUM(minutes) AS m FROM dsa_solves WHERE day >= ? GROUP BY day, sheet_id, topic, level').bind(periodFrom),
    // 期日: upcoming events, and those of the last 120 days as a record.
    env.DB.prepare('SELECT id, name, at, created_at FROM events WHERE at > ? ORDER BY at').bind(now - 120 * DAY_MS),
  ]);
  const byHabit = new Map();
  for (const c of checkins.results) {
    if (!byHabit.has(c.habit_id)) byHabit.set(c.habit_id, new Set());
    byHabit.get(c.habit_id).add(parseDay(c.day));
  }
  const unlockBy = new Map(unlocks.results.map((u) => [u.milestone_id, u]));
  await promoteBuilt(env, media.results, 'media');
  await promoteBuilt(env, tracks.results, 'tracks');
  const set = Object.fromEntries(settings.results.map((s) => [s.key, s.value]));
  let looks = {};
  try { looks = JSON.parse(set.habit_icons || '{}'); } catch {}

  const state = {
    now, today: dayStr(today), nextReset: nextResetMs(now),
    habits: habits.results.map((h) => {
      const input = { startDay: parseDay(h.start_day), mask: h.weekdays, days: byHabit.get(h.id) || new Set(), today };
      const st = computeStreak(input);
      return {
        id: h.id, name: h.name, icon: h.icon, look: looks[h.id] || '', target: h.target, startDay: h.start_day, weekdays: h.weekdays,
        ...st, total: input.days.size, history: history(input, 42),
        milestones: milestones.results.filter((m) => m.habit_id === h.id).map((m) => ({
          id: m.id, days: m.days, reward: m.reward,
          unlocked: unlockBy.get(m.id)?.day || null,
        })),
      };
    }),
    media: media.results.map((m) => {
      const meta = JSON.parse(m.meta || '{}');
      return {
        id: m.id, kind: m.kind, title: m.title, status: m.status, fx: m.fx, fy: m.fy, error: m.error,
        lqip: meta.lqip || null, palette: palette(meta), dur: meta.dur || 0, kanji: meta.kanji || '', particles: meta.particles || 'motes',
        base: `/wallpapers/${m.id}/`,
      };
    }),
    tracks: tracks.results.map((t) => {
      const meta = JSON.parse(t.meta || '{}');
      return { id: t.id, title: t.title, status: t.status, error: t.error, dur: meta.dur || 0, base: `/music/${t.id}/` };
    }),
    settings: {
      themeMode: set.theme_mode || 'random', themeId: set.theme_id || '',
      musicMode: set.music_mode || 'random', musicId: set.music_id || '',
    },
    dsa: dsaView(set, dSheets.results, dDays.results, dWeek.results, dLog.results, dRows.results, periodFrom),
    events: events.results.map((e) => ({ id: e.id, name: e.name, at: e.at, created: e.created_at })),
  };
  const where = settings.meta || {};
  const shareList = shares.results.map((x) => ({
    id: x.id, label: x.label, created: x.created_at, expires: x.expires_at,
    status: x.opened_at ? 'opened' : x.cancelled_at ? 'cancelled' : x.expires_at <= now ? 'expired' : 'waiting',
    opened: x.opened_at || null,
  }));
  // Which copy of the database answered, e.g. "WEUR replica" (shown in a response header).
  const db = `${where.served_by_region || 'unknown'} ${where.served_by_primary ? 'primary' : 'replica'}`;
  return { state, set, shareList, ownerLink: !!set.owner_key_hash, db };
}

// The DSA tracker's part of the page state (rows: [day, sheet, topic, level, solved, minutes]).
const solveOut = (r) => ({ id: r.id, sheetId: r.sheet_id, n: r.n, title: r.title, link: r.link, topic: r.topic, level: r.level, site: r.site, minutes: r.minutes, at: r.at });
function dsaView(set, sheets, days, week, log, rows, from) {
  const wk = new Map(week.map((w) => [w.sheet_id, w.n]));
  return {
    target: Math.max(0, Number(set.dsa_target) || 0),
    habitId: set.dsa_habit ? Number(set.dsa_habit) : null,
    sheets: sheets.map((x) => ({
      id: x.id, name: x.name, total: x.total, solved: x.solved, createdAt: x.created_at,
      deadlineAt: x.deadline_at, doneAt: x.done_at, week: wk.get(x.id) || 0,
    })),
    days: Object.fromEntries(days.map((d) => [d.day, d.n])),
    log: log.map(solveOut),
    rows: rows.map((r) => [r.day, r.sheet_id, r.topic, r.level, r.n, r.m || 0]),
    from,
  };
}

// What each kind of visitor gets to see.
function viewFor(level, loaded) {
  const s = { ...loaded.state, access: level };
  if (level === 'admin') return { ...s, shares: loaded.shareList, ownerLink: loaded.ownerLink };
  if (level === 'guest') {
    delete s.dsa; // the DSA tracker is yours alone
    delete s.events; // and so are your dates
    s.media = s.media.filter((m) => m.status === 'live').map(({ error, ...m }) => m);
    s.tracks = s.tracks.filter((t) => t.status === 'live').map(({ error, ...t }) => t);
  }
  return s;
}

// The device's access level, checked against the current sign-out epoch.
async function access(req, env, url) {
  const c = await readCookie(req, env, url);
  if (!c) return { c: null, level: null };
  return { c, level: levelOf(c, await epochOf(env)) };
}
async function need(req, env, url, want) {
  const { level } = await access(req, env, url);
  if (!level) throw new HttpError(401, 'Sign in first.');
  if (want === 'admin' && level !== 'admin') throw new HttpError(401, 'Settings are locked. Enter your password.');
  return level;
}

// ─── habits / check-ins / milestones ───────────────────────────────────────
async function checkin(req, env, allowed) {
  allowed.catch(() => {}); // handled below; this only stops an "unhandled rejection" warning
  let habitId;
  try { ({ habitId } = await body(req)); } catch (e) { await allowed; throw e; } // strangers get 401 first
  // The access check and the habit lookup run together; nothing is written until both pass.
  const [, h] = await Promise.all([allowed, env.DB.prepare('SELECT * FROM habits WHERE id = ?').bind(Number(habitId)).first()]);
  return json(await tick(env, h));
}

// Records today's check-in for habit row `h` (also used when solving DSA
// questions ticks the linked habit) and returns its fresh streak.
async function tick(env, h) {
  const now = Date.now(), today = dayNum(now), todayStr = dayStr(today);
  if (!h) throw new HttpError(404, 'No such habit');
  if (today < parseDay(h.start_day)) throw new HttpError(409, `This habit starts on ${h.start_day}.`);
  if (!isRequired(h.weekdays, today)) throw new HttpError(409, 'Today is a rest day for this habit.');

  let inserted;
  try {
    // The primary key (habit_id, day) makes duplicates impossible, even when two
    // devices tap at the same instant: exactly one insert changes a row.
    inserted = await env.DB.prepare(
      'INSERT INTO checkins (habit_id, day, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    ).bind(h.id, todayStr, nowIso()).run();
  } catch (e) {
    throw new HttpError(409, String(e.message || e).includes('today') ? 'The day just changed. Refreshing…' : 'Check-in refused.');
  }
  const fresh = inserted.meta.changes === 1;

  const [cs, ms, us] = await env.DB.batch([
    env.DB.prepare('SELECT day FROM checkins WHERE habit_id = ?').bind(h.id),
    env.DB.prepare('SELECT id, days, reward FROM milestones WHERE habit_id = ? ORDER BY days').bind(h.id),
    env.DB.prepare('SELECT milestone_id FROM unlocks WHERE habit_id = ?').bind(h.id),
  ]);
  const st = computeStreak({
    startDay: parseDay(h.start_day), mask: h.weekdays, days: new Set(cs.results.map((c) => parseDay(c.day))), today,
  });
  const unlocked = [];
  for (const m of newlyReached(ms.results, new Set(us.results.map((u) => u.milestone_id)), st.current)) {
    // INSERT OR IGNORE on the milestone primary key: a reward unlocks once, ever.
    const r = await env.DB.prepare(
      'INSERT OR IGNORE INTO unlocks (milestone_id, habit_id, day, streak, created_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(m.id, h.id, todayStr, st.current, nowIso()).run();
    if (r.meta.changes === 1) unlocked.push({ ...m, level: ms.results.findIndex((x) => x.id === m.id) + 1 });
  }
  return { ok: true, fresh, habitId: h.id, streak: st, unlocked };
}

function parseMilestones(list, floor = 0) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const m of list.slice(0, 20)) {
    const days = Math.floor(Number(m.days));
    const reward = clean(m.reward, 80);
    if (!reward && !m.days) continue;
    if (!Number.isFinite(days) || days < 1 || days > 3650) throw new HttpError(400, 'Milestone days must be 1–3650.');
    if (!reward) throw new HttpError(400, 'Each milestone needs a reward.');
    if (days <= floor) throw new HttpError(400, `New milestones must be above the current streak (${floor}).`);
    if (seen.has(days)) throw new HttpError(400, `Two milestones use ${days} days.`);
    seen.add(days); out.push({ days, reward });
  }
  return out.sort((a, b) => a.days - b.days);
}

// A habit's icon is a display choice kept in settings: the habit itself stays
// exactly as it was created (habits can never be edited).
async function habitIcon(req, env, id) {
  const b = await body(req);
  const icon = String(b.icon || '');
  if (!HABIT_ICONS.includes(icon)) throw new HttpError(400, 'Pick an icon.');
  if (!(await env.DB.prepare('SELECT id FROM habits WHERE id = ?').bind(id).first())) throw new HttpError(404, 'No such habit');
  await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('habit_icons', json_object(?, ?))
    ON CONFLICT(key) DO UPDATE SET value = json_set(CASE WHEN json_valid(value) THEN value ELSE '{}' END, '$."' || ? || '"', ?)`)
    .bind(String(id), icon, String(id), icon).run();
  return json({ ok: true });
}

async function createHabit(req, env) {
  const b = await body(req);
  if (b.confirm !== 'PERMANENT') throw new HttpError(400, 'Habit creation must be confirmed.');
  const name = clean(b.name, 40), icon = clean(b.icon, 16), target = clean(b.target, 80);
  if (!name) throw new HttpError(400, 'Give the habit a name.');
  if (!icon || (!HABIT_ICONS.includes(icon) && graphemes(icon) > 2)) throw new HttpError(400, 'Pick an icon.');
  const today = dayNum(Date.now());
  const start = parseDay(String(b.startDay || ''));
  if (Number.isNaN(start)) throw new HttpError(400, 'Choose a valid start date.');
  if (start < today) throw new HttpError(400, 'The start date cannot be in the past.');
  if (start > today + 365) throw new HttpError(400, 'Start within the next year.');
  const weekdays = Number(b.weekdays) | 0;
  if (weekdays < 1 || weekdays > 127) throw new HttpError(400, 'Select at least one weekday.');
  const milestones = parseMilestones(b.milestones);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM habits').first('n');
  if (n >= 60) throw new HttpError(400, 'Habit limit reached.');
  const created = nowIso();
  const row = await env.DB.prepare(
    'INSERT INTO habits (name, icon, target, start_day, weekdays, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
  ).bind(name, icon, target, dayStr(start), weekdays, created).first();
  if (milestones.length) {
    await env.DB.batch(milestones.map((m) => env.DB.prepare(
      'INSERT INTO milestones (habit_id, days, reward, created_at) VALUES (?, ?, ?, ?)',
    ).bind(row.id, m.days, m.reward, created)));
  }
  return json({ ok: true, id: row.id }, 201);
}

async function addMilestone(req, env) {
  const b = await body(req);
  const h = await env.DB.prepare('SELECT * FROM habits WHERE id = ?').bind(Number(b.habitId)).first();
  if (!h) throw new HttpError(404, 'No such habit');
  const today = dayNum(Date.now());
  const cs = await env.DB.prepare('SELECT day FROM checkins WHERE habit_id = ?').bind(h.id).all();
  const st = computeStreak({ startDay: parseDay(h.start_day), mask: h.weekdays, days: new Set(cs.results.map((c) => parseDay(c.day))), today });
  const [m] = parseMilestones([{ days: b.days, reward: b.reward }], st.current);
  if (!m) throw new HttpError(400, 'Add a number of days and a reward.');
  try {
    await env.DB.prepare('INSERT INTO milestones (habit_id, days, reward, created_at) VALUES (?, ?, ?, ?)')
      .bind(h.id, m.days, m.reward, nowIso()).run();
  } catch {
    throw new HttpError(409, `This habit already has a ${m.days}-day milestone.`);
  }
  return json({ ok: true }, 201);
}

// ─── wallpapers / themes ───────────────────────────────────────────────────
function sniff(u8) {
  const s = (a, b) => String.fromCharCode(...u8.slice(a, b));
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return { kind: 'image', ext: '.jpg' };
  if (u8[0] === 0x89 && s(1, 4) === 'PNG') return { kind: 'image', ext: '.png' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return { kind: 'image', ext: '.webp' };
  if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return { kind: 'video', ext: '.webm' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return { kind: 'audio', ext: '.wav' };
  if (s(0, 4) === 'OggS') return { kind: 'audio', ext: '.ogg' };
  if (s(0, 4) === 'fLaC') return { kind: 'audio', ext: '.flac' };
  if (s(0, 3) === 'ID3') return { kind: 'audio', ext: '.mp3' };
  if (u8[0] === 0xff && (u8[1] & 0xf6) === 0xf0) return { kind: 'audio', ext: '.aac' };   // ADTS
  if (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0) return { kind: 'audio', ext: '.mp3' };   // MPEG frame sync
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    if (brand === 'avif' || brand === 'avis') return { kind: 'image', ext: '.avif' };
    if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') return { kind: 'audio', ext: '.m4a' };
    if (brand === 'qt  ') return { kind: 'video', ext: '.mov' };
    return { kind: 'video', ext: '.mp4' };
  }
  return null;
}

function gh(env) {
  if (!env.GITHUB_TOKEN) throw new HttpError(503, 'Wallpaper uploads need the GITHUB_TOKEN secret on the Worker.');
  const api = env.GITHUB_API || 'https://api.github.com';
  const headers = {
    authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json',
    'user-agent': 'shoyo-worker', 'x-github-api-version': '2022-11-28',
  };
  const call = async (method, path, data) => {
    const r = await fetch(api + path, { method, headers: { ...headers, ...(data ? { 'content-type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined });
    if (!r.ok && r.status !== 404) throw new HttpError(502, `GitHub ${method} ${path} → ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return r;
  };
  return { api, headers, call };
}
async function dispatch(env, inputs) {
  const { call } = gh(env);
  const r = await call('POST', `/repos/${env.GITHUB_REPO}/actions/workflows/media.yml/dispatches`, { ref: env.GITHUB_BRANCH || 'main', inputs });
  if (r.status === 404) throw new HttpError(502, 'The media workflow was not found on GitHub.');
}

async function uploadMedia(req, env) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_UPLOAD) throw new HttpError(413, 'Files up to 80 MB, please.');
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length || buf.length > MAX_UPLOAD) throw new HttpError(413, 'Files up to 80 MB, please.');
  const forMusic = req.headers.get('x-kind') === 'audio';
  let type = sniff(buf.slice(0, 16));
  // An audio-only MP4 (AAC in an "isom" box) looks like video from its header.
  if (forMusic && type && type.ext === '.mp4') type = { kind: 'audio', ext: '.m4a' };
  if (forMusic && type?.kind !== 'audio') throw new HttpError(415, 'Use MP3, M4A, AAC, WAV, OGG, Opus or FLAC.');
  if (!forMusic && (!type || type.kind === 'audio')) throw new HttpError(415, 'Use JPG, PNG, WebP, AVIF, MP4, MOV or WebM.');
  const title = clean(decodeURIComponent(req.headers.get('x-title') || ''), 40) || 'Untitled';
  const fx = Math.min(1, Math.max(0, Number(req.headers.get('x-fx') ?? 0.5) || 0.5));
  const fy = Math.min(1, Math.max(0, Number(req.headers.get('x-fy') ?? 0.5) || 0.5));
  const id = (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || (forMusic ? 'track' : 'wall')) + '-' + [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, '0')).join('');

  const { api, headers, call } = gh(env);
  const repo = env.GITHUB_REPO;
  let rel = await call('GET', `/repos/${repo}/releases/tags/media-inbox`);
  if (rel.status === 404) {
    rel = await call('POST', `/repos/${repo}/releases`, {
      tag_name: 'media-inbox', name: 'Media inbox', prerelease: true,
      body: 'Temporary holding area for wallpaper uploads. The media workflow processes each file and deletes it.',
    });
  }
  const release = await rel.json();
  const uploadBase = env.GITHUB_UPLOADS || 'https://uploads.github.com';
  const up = await fetch(`${uploadBase}/repos/${repo}/releases/${release.id}/assets?name=${id}${type.ext}`, {
    method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream' }, body: buf,
  });
  if (!up.ok) throw new HttpError(502, `GitHub upload failed (${up.status}).`);
  const asset = await up.json();
  const table = forMusic ? 'tracks' : 'media';
  if (forMusic) {
    await env.DB.prepare("INSERT INTO tracks (id, title, status, created_at) VALUES (?, ?, 'processing', ?)").bind(id, title, nowIso()).run();
  } else {
    await env.DB.prepare("INSERT INTO media (id, kind, title, status, fx, fy, created_at) VALUES (?, ?, ?, 'processing', ?, ?, ?)")
      .bind(id, type.kind, title, fx, fy, nowIso()).run();
  }
  try {
    await dispatch(env, { op: 'add', kind: type.kind, id, asset: String(asset.id), ext: type.ext, fx: String(fx), fy: String(fy), title });
  } catch (e) {
    await env.DB.prepare(`UPDATE ${table} SET status = 'failed', error = ? WHERE id = ?`).bind(String(e.message).slice(0, 200), id).run();
    throw e;
  }
  return json({ ok: true, id, kind: type.kind }, 202);
}

async function updateMedia(req, env, id) {
  const b = await body(req);
  const fx = Math.min(1, Math.max(0, Number(b.fx))), fy = Math.min(1, Math.max(0, Number(b.fy)));
  if (Number.isNaN(fx) || Number.isNaN(fy)) throw new HttpError(400, 'Bad focal point.');
  const r = await env.DB.prepare("UPDATE media SET fx = ?, fy = ? WHERE id = ? AND status <> 'removed'").bind(fx, fy, id).run();
  if (!r.meta.changes) throw new HttpError(404, 'No such wallpaper');
  return json({ ok: true });
}

async function removeMedia(req, env, id) {
  const live = await env.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE status = 'live' AND id <> ?").bind(id).first('n');
  const m = await env.DB.prepare("SELECT status FROM media WHERE id = ? AND status <> 'removed'").bind(id).first();
  if (!m) throw new HttpError(404, 'No such wallpaper');
  if (m.status === 'live' && live < 1) throw new HttpError(400, 'Keep at least one wallpaper.');
  await env.DB.batch([
    env.DB.prepare("UPDATE media SET status = 'removed' WHERE id = ?").bind(id),
    env.DB.prepare("UPDATE settings SET value = 'random' WHERE key = 'theme_mode' AND (SELECT value FROM settings WHERE key = 'theme_id') = ?").bind(id),
  ]);
  if (env.GITHUB_TOKEN && m.status !== 'processing' && m.status !== 'failed') {
    try { await dispatch(env, { op: 'remove', kind: 'image', id, asset: '', ext: '', fx: '', fy: '', title: '' }); } catch { /* files stay; harmless */ }
  }
  return json({ ok: true });
}

async function removeTrack(req, env, id) {
  const t = await env.DB.prepare("SELECT status FROM tracks WHERE id = ? AND status <> 'removed'").bind(id).first();
  if (!t) throw new HttpError(404, 'No such track');
  await env.DB.batch([
    env.DB.prepare("UPDATE tracks SET status = 'removed' WHERE id = ?").bind(id),
    env.DB.prepare("UPDATE settings SET value = 'random' WHERE key = 'music_mode' AND (SELECT value FROM settings WHERE key = 'music_id') = ?").bind(id),
  ]);
  if (env.GITHUB_TOKEN && t.status !== 'processing' && t.status !== 'failed') {
    try { await dispatch(env, { op: 'remove', kind: 'audio', id, asset: '', ext: '', fx: '', fy: '', title: '' }); } catch { /* files stay; harmless */ }
  }
  return json({ ok: true });
}

async function saveSettings(req, env) {
  const b = await body(req);
  const writes = [];
  const pick = async (modeKey, idKey, table, what, modeIn, idIn) => {
    const mode = modeIn === 'fixed' ? 'fixed' : 'random';
    let id = '';
    if (mode === 'fixed') {
      const m = await env.DB.prepare(`SELECT id FROM ${table} WHERE id = ? AND status = 'live'`).bind(String(idIn || '')).first();
      if (!m) throw new HttpError(400, `Pick a live ${what}.`);
      id = m.id;
    }
    writes.push(env.DB.prepare('UPDATE settings SET value = ? WHERE key = ?').bind(mode, modeKey));
    writes.push(env.DB.prepare('UPDATE settings SET value = ? WHERE key = ?').bind(id, idKey));
  };
  if ('themeMode' in b) await pick('theme_mode', 'theme_id', 'media', 'wallpaper', b.themeMode, b.themeId);
  if ('musicMode' in b) await pick('music_mode', 'music_id', 'tracks', 'track', b.musicMode, b.musicId);
  if (!writes.length) throw new HttpError(400, 'Nothing to change.');
  await env.DB.batch(writes);
  return json({ ok: true });
}

async function mediaHook(req, env) {
  if (!env.MEDIA_HOOK_SECRET) throw new HttpError(503, 'Hook not configured');
  const raw = await req.text();
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MEDIA_HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (!safeEqual(sig, req.headers.get('x-shoyo-signature') || '')) throw new HttpError(401, 'Bad signature');
  const b = JSON.parse(raw);
  const table = b.kind === 'audio' ? 'tracks' : 'media';
  if (b.status === 'built' && b.meta) {
    await env.DB.prepare(`UPDATE ${table} SET status = 'built', meta = ?, error = NULL WHERE id = ? AND status = 'processing'`)
      .bind(JSON.stringify(b.meta), String(b.id)).run();
  } else if (b.status === 'failed') {
    await env.DB.prepare(`UPDATE ${table} SET status = 'failed', error = ? WHERE id = ? AND status = 'processing'`)
      .bind(clean(b.error, 200) || 'Processing failed', String(b.id)).run();
  }
  return json({ ok: true });
}

// ─── DSA tracker ───────────────────────────────────────────────────────────
// Logging is for your signed-in devices; sheets, deadlines and settings need the
// Settings password. The database enforces the rules too (migrations/0007_dsa.sql).
const LEVELS = new Set(['', 'easy', 'medium', 'hard']);
const UNDO_MS = 120000;
const dsaSheet = (env, id) => env.DB.prepare('SELECT * FROM dsa_sheets WHERE id = ?').bind(id).first();

async function dsaLog(req, env, allowed) {
  allowed.catch(() => {});
  let b;
  try { b = await body(req); } catch (e) { await allowed; throw e; }
  await allowed;
  const sheetId = Number(b.sheetId) | 0;
  const title = clean(b.title, 120), topic = clean(b.topic, 30), site = clean(b.site, 30), link = clean(b.link, 300);
  if (link && !/^https?:\/\/\S+$/i.test(link)) throw new HttpError(400, 'The link must start with https://');
  const level = String(b.level ?? '');
  if (!LEVELS.has(level)) throw new HttpError(400, 'Difficulty must be easy, medium or hard.');
  const n = title || link ? 1 : Math.floor(Number(b.n ?? 1)); // a named question is one question
  if (!(n >= 1 && n <= 50)) throw new HttpError(400, 'Log 1–50 questions at a time.');
  const minutes = b.minutes == null || b.minutes === '' ? null : Math.round(Number(b.minutes));
  if (minutes !== null && !(minutes >= 1 && minutes <= 600)) throw new HttpError(400, 'Minutes must be 1–600.');
  const now = Date.now(), day = dayStr(dayNum(now));
  let res;
  try {
    // One round trip: the insert, then what the page needs to show for it.
    res = await env.DB.batch([
      env.DB.prepare('INSERT INTO dsa_solves (sheet_id, day, at, n, title, link, topic, level, site, minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
        .bind(sheetId, day, now, n, title, link, topic, level, site, minutes),
      env.DB.prepare('SELECT id, solved, total, done_at FROM dsa_sheets WHERE id = ?').bind(sheetId),
      env.DB.prepare('SELECT n FROM dsa_days WHERE day = ?').bind(day),
      env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('dsa_target', 'dsa_habit')"),
      env.DB.prepare("SELECT COUNT(*) AS c FROM checkins WHERE day = ? AND habit_id = (SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'dsa_habit')").bind(day),
    ]);
  } catch (e) {
    if (!(await dsaSheet(env, sheetId))) throw new HttpError(404, 'No such sheet.');
    throw new HttpError(409, String(e.message || e).includes('today') ? 'The day just changed. Refreshing…' : 'Could not log that.');
  }
  const id = res[0].results[0].id, sh = res[1].results[0], today = res[2].results[0]?.n || 0;
  const set = Object.fromEntries(res[3].results.map((x) => [x.key, x.value]));
  const target = Math.max(1, Number(set.dsa_target) || 0);
  // Solving ticks the linked habit once today's target is reached (a tick is permanent).
  let habit = null;
  if (set.dsa_habit && today >= target && !res[4].results[0].c) {
    const h = await env.DB.prepare('SELECT * FROM habits WHERE id = ?').bind(Number(set.dsa_habit)).first();
    habit = await tick(env, h).catch(() => null); // a rest day or a habit not yet started: no tick
  }
  return json({
    ok: true, id, at: now, today,
    sheet: { id: sh.id, solved: sh.solved, total: sh.total, doneAt: sh.done_at },
    finished: sh.done_at === now, // this log completed the sheet
    habit,
  }, 201);
}

async function dsaUndo(req, env, allowed) {
  allowed.catch(() => {});
  let b;
  try { b = await body(req); } catch (e) { await allowed; throw e; }
  await allowed;
  let r;
  try {
    r = await env.DB.prepare('DELETE FROM dsa_solves WHERE id = ?').bind(Number(b.id) | 0).run();
  } catch (e) {
    if (String(e.message || e).includes('2 minutes')) throw new HttpError(409, 'Too late to undo: a log locks after 2 minutes.');
    throw e;
  }
  if (!r.meta.changes) throw new HttpError(404, 'That log is already gone.');
  return json({ ok: true });
}

// Breakdowns for an older week or month (this week and month come with the page).
async function dsaReport(env, url) {
  const from = parseDay(url.searchParams.get('from') || ''), to = parseDay(url.searchParams.get('to') || '');
  if (Number.isNaN(from) || Number.isNaN(to) || to < from || to - from > 62) throw new HttpError(400, 'Ask for up to 62 days.');
  const rows = await env.DB.prepare('SELECT day, sheet_id, topic, level, SUM(n) AS n, SUM(minutes) AS m FROM dsa_solves WHERE day BETWEEN ? AND ? GROUP BY day, sheet_id, topic, level')
    .bind(dayStr(from), dayStr(to)).all();
  return json({ rows: rows.results.map((x) => [x.day, x.sheet_id, x.topic, x.level, x.n, x.m || 0]) });
}

function dsaDeadline(v) {
  const t = Math.floor(Number(v)), now = Date.now();
  if (!Number.isFinite(t) || t <= now + 60000) throw new HttpError(400, 'Pick a deadline in the future.');
  if (t > now + 3 * 365 * DAY_MS) throw new HttpError(400, 'Pick a deadline within 3 years.');
  return t;
}
// 期日 Events: a date to count down to, locked once saved (the database refuses
// edits and deletes). At most 12 upcoming at a time.
const EVENTS_MAX = 12;
async function createEvent(req, env) {
  const b = await body(req);
  if (b.confirm !== 'PERMANENT') throw new HttpError(400, 'An event must be confirmed.');
  const name = clean(b.name, 40);
  if (!name) throw new HttpError(400, 'Give the event a name.');
  const at = Math.floor(Number(b.at)), now = Date.now();
  if (!Number.isFinite(at) || at <= now + 60000) throw new HttpError(400, 'Pick a date and time in the future.');
  if (at > now + 10 * 365 * DAY_MS) throw new HttpError(400, 'Pick a date within 10 years.');
  const n = await env.DB.prepare('SELECT COUNT(*) AS c FROM events WHERE at > ?').bind(now).first('c');
  if (n >= EVENTS_MAX) throw new HttpError(400, `You can count down to ${EVENTS_MAX} events at a time.`);
  const r = await env.DB.prepare('INSERT INTO events (name, at, created_at) VALUES (?, ?, ?) RETURNING id').bind(name, at, now).first();
  return json({ ok: true, id: r.id }, 201);
}

async function dsaCreateSheet(req, env) {
  const b = await body(req);
  const name = clean(b.name, 40), total = Math.floor(Number(b.total));
  if (!name) throw new HttpError(400, 'Give the sheet a name.');
  if (!(total >= 1 && total <= 5000)) throw new HttpError(400, 'A sheet has 1–5000 questions.');
  let deadline = null;
  if (b.deadlineAt != null && b.deadlineAt !== '') {
    if (b.confirm !== 'PERMANENT') throw new HttpError(400, 'A deadline must be confirmed.');
    deadline = dsaDeadline(b.deadlineAt);
  }
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM dsa_sheets').first('n');
  if (count >= 30) throw new HttpError(400, 'Sheet limit reached (30).');
  const now = Date.now();
  const row = await env.DB.prepare('INSERT INTO dsa_sheets (name, total, created_at, deadline_at, deadline_set_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(name, total, now, deadline, deadline ? now : null).first();
  return json({ ok: true, id: row.id }, 201);
}
async function dsaSetDeadline(req, env, id) {
  const b = await body(req);
  if (b.confirm !== 'PERMANENT') throw new HttpError(400, 'A deadline must be confirmed.');
  const t = dsaDeadline(b.deadlineAt);
  const r = await env.DB.prepare('UPDATE dsa_sheets SET deadline_at = ?, deadline_set_at = ? WHERE id = ? AND deadline_at IS NULL').bind(t, Date.now(), id).run();
  if (!r.meta.changes) {
    if (!(await dsaSheet(env, id))) throw new HttpError(404, 'No such sheet.');
    throw new HttpError(409, 'This sheet already has a deadline. It can never be changed.');
  }
  return json({ ok: true });
}
async function dsaRaiseTotal(req, env, id) {
  const b = await body(req);
  const total = Math.floor(Number(b.total));
  const sh = await dsaSheet(env, id);
  if (!sh) throw new HttpError(404, 'No such sheet.');
  if (!(total > sh.total && total <= 5000)) throw new HttpError(400, `The new total must be more than ${sh.total} (up to 5000).`);
  // Raising it past what you've solved re-opens a finished sheet.
  await env.DB.prepare('UPDATE dsa_sheets SET total = ?, done_at = CASE WHEN solved >= ? THEN done_at ELSE NULL END WHERE id = ? AND total < ?')
    .bind(total, total, id, total).run();
  return json({ ok: true });
}
async function dsaDeleteSheet(env, id) {
  let r;
  try { r = await env.DB.prepare('DELETE FROM dsa_sheets WHERE id = ?').bind(id).run(); } catch {
    throw new HttpError(409, 'Only a sheet with no deadline and nothing logged can be deleted.');
  }
  if (!r.meta.changes) throw new HttpError(404, 'No such sheet.');
  return json({ ok: true });
}
async function dsaSettings(req, env) {
  const b = await body(req);
  const target = Math.floor(Number(b.target ?? 0));
  if (!(target >= 0 && target <= 100)) throw new HttpError(400, 'The daily target must be 0–100.');
  let habit = '';
  if (b.habitId != null && b.habitId !== '') {
    const h = await env.DB.prepare('SELECT id FROM habits WHERE id = ?').bind(Number(b.habitId) | 0).first();
    if (!h) throw new HttpError(400, 'Pick one of your habits.');
    habit = String(h.id);
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'dsa_target'").bind(String(target)),
    env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'dsa_habit'").bind(habit),
  ]);
  return json({ ok: true });
}

// ─── pages ─────────────────────────────────────────────────────────────────
const shellOf = (env, url) => env.ASSETS.fetch(new Request(new URL('/', url)));
async function render(env, url, view, extraHeaders = {}, shellP = shellOf(env, url)) {
  const shell = await shellP;
  const data = JSON.stringify(view).replace(/</g, '\\u003c');
  return new HTMLRewriter()
    .on('script#boot', { element(el) { el.setInnerContent(data, { html: true }); } })
    .transform(new Response(shell.body, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex',
        ...SECURITY_HEADERS,
        ...extraHeaders,
      },
    }));
}

// Where to go after signing in: Settings, or back to the DSA page (nothing else).
const nextOf = (url) => (url.searchParams.get('next') === '/dsa' ? '/dsa' : '');
async function page(req, env, url, wantAdmin) {
  const c = await readCookie(req, env, url);
  // No signed cookie: answer without touching the database.
  if (!c) return wantAdmin ? loginPage({ next: nextOf(url) }) : closedPage();
  const shellP = shellOf(env, url); // in parallel with the database
  const loaded = await loadState(env);
  const epoch = loaded.set.session_epoch ?? '0';
  const level = levelOf(c, epoch);
  if (!level || (wantAdmin && level !== 'admin')) return wantAdmin ? loginPage({ next: nextOf(url) }) : closedPage();
  const headers = { 'x-shoyo-cache': 'app' };
  // Keep owner devices signed in: renew the year whenever a month of it has passed.
  if (c.o < days(OWNER_DAYS - 30)) headers['set-cookie'] = await makeCookie(env, url, { ...c, o: days(OWNER_DAYS) });
  return render(env, url, viewFor(level, loaded), headers, shellP);
}

// Load timings from your own devices, written to the Worker logs (Cloudflare →
// shoyo → Logs) to find what makes a visit slow. Nothing is stored in the database.
async function rum(req, env, url) {
  if (!(await readCookie(req, env, url))) return fail(401, 'Sign in first.');
  const raw = (await req.text()).slice(0, 8000);
  let data; try { data = JSON.parse(raw); } catch { return fail(400, 'Bad report'); }
  console.log(JSON.stringify({ rum: data, colo: req.cf?.colo, country: req.cf?.country, proto: req.cf?.httpProtocol }));
  return new Response(null, { status: 204 });
}

// ─── sign in, owner link, guest links ─────────────────────────────────────
const redirect = (to, cookie) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) } });

async function login(req, env, url) {
  const next = nextOf(url);
  if (await lockedOut(env, req)) return loginPage({ error: 'Too many tries. Wait 15 minutes.', locked: true, status: 429, next });
  const form = await req.formData().catch(() => null);
  const password = form?.get('password');
  if (!password || !(await checkPassword(env, password))) {
    await recordFailure(env, req);
    return loginPage({ error: 'Wrong password.', status: 401, next });
  }
  const epoch = await epochOf(env);
  const c = await readCookie(req, env, url);
  const o = levelOf(c, epoch) ? Math.max(c.o, days(OWNER_DAYS)) : days(OWNER_DAYS);
  return redirect(next || '/admin', await makeCookie(env, url, { o, a: days(ADMIN_DAYS), e: epoch }));
}

async function ownerLink(req, env, url, key) {
  if (await lockedOut(env, req)) return tooMany();
  const want = await env.DB.prepare("SELECT value FROM settings WHERE key = 'owner_key_hash'").first('value');
  if (!want || want !== await sha256(key)) {
    await recordFailure(env, req);
    return ownerLinkBad();
  }
  const epoch = await epochOf(env);
  const c = await readCookie(req, env, url);
  const a = levelOf(c, epoch) ? c.a : 0;
  return redirect('/', await makeCookie(env, url, { o: days(OWNER_DAYS), a, e: epoch }));
}

const findShare = async (env, token) =>
  env.DB.prepare('SELECT * FROM shares WHERE token_hash = ?').bind(await sha256(token)).first();
const whyNot = (sh) => (!sh ? 'missing' : sh.opened_at ? 'used' : sh.cancelled_at ? 'cancelled' : sh.expires_at <= Date.now() ? 'expired' : '');

// GET only shows a button: chat apps fetch links to build previews, and that
// must not use up the one view. Opening is the POST that the button sends.
async function shareTap(env, token) {
  const sh = await findShare(env, token);
  const why = whyNot(sh);
  // Each shown button carries its own random code, so a second tap on that same
  // button (or a retry after a lost reply) can be recognised as the same open.
  return why ? usedPage(why) : tapPage(token, sh.label, randomToken(16));
}
const SAME_OPEN_MS = 15000;
async function shareOpen(req, env, url, token) {
  const hash = await sha256(token);
  const n = String((await req.formData().catch(() => null))?.get('n') || '').slice(0, 64);
  const nonce = n ? await sha256(n) : null;
  const now = Date.now();
  // One UPDATE decides: of any number of simultaneous opens, exactly one changes the row.
  const r = await env.DB.prepare(
    'UPDATE shares SET opened_at = ?, open_nonce = ? WHERE token_hash = ? AND opened_at IS NULL AND cancelled_at IS NULL AND expires_at > ?',
  ).bind(now, nonce, hash, now).run().catch(() => ({ meta: { changes: 0 } }));
  if (r.meta.changes !== 1) {
    // Only the very button that opened it, within 15 s, gets the view again.
    const sh = await findShare(env, token);
    const sameOpen = nonce && sh?.open_nonce === nonce && sh.opened_at && now - sh.opened_at < SAME_OPEN_MS;
    if (!sameOpen) return usedPage(whyNot(sh) || 'used');
  }
  const shellP = shellOf(env, url);
  return render(env, url, viewFor('guest', await loadState(env)), {}, shellP);
}

async function createShare(req, env, url) {
  const b = await body(req);
  const label = clean(b.label, 30);
  const now = Date.now();
  const open = await env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE opened_at IS NULL AND cancelled_at IS NULL AND expires_at > ?').bind(now).first('n');
  if (open >= 20) throw new HttpError(400, 'You have 20 unused links. Cancel some first.');
  const token = randomToken(24);
  const id = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => x.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare('INSERT INTO shares (id, token_hash, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, await sha256(token), label, now, now + SHARE_DAYS * 86400000).run();
  return json({ ok: true, id, url: `${url.origin}/v/${token}` }, 201);
}
async function cancelShare(env, id) {
  const r = await env.DB.prepare('UPDATE shares SET cancelled_at = ? WHERE id = ? AND opened_at IS NULL AND cancelled_at IS NULL').bind(Date.now(), id).run();
  if (!r.meta.changes) throw new HttpError(404, 'That link is already used, cancelled or gone.');
  return json({ ok: true });
}

// A new epoch signs out every device; this one gets a fresh cookie straight away.
async function newEpoch(env, url, extra = []) {
  const epoch = String(Date.now());
  await env.DB.batch([env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'session_epoch'").bind(epoch), ...extra]);
  return makeCookie(env, url, { o: days(OWNER_DAYS), a: days(ADMIN_DAYS), e: epoch });
}
async function newOwnerLink(env, url) {
  const key = randomToken(32);
  const cookie = await newEpoch(env, url, [env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'owner_key_hash'").bind(await sha256(key))]);
  return json({ ok: true, url: `${url.origin}/o/${key}` }, 200, { 'set-cookie': cookie });
}
async function signOutOthers(env, url) {
  return json({ ok: true }, 200, { 'set-cookie': await newEpoch(env, url) });
}

// ─── router ────────────────────────────────────────────────────────────────
// D1 read replicas: reads go to the nearest copy of the database (your visits are
// often served from Europe, the main copy is in Asia). Each device keeps a
// bookmark of the newest version it has seen, so it never sees its own changes
// go backwards. Sign-in and link pages read the main copy, so a link made a
// second ago always works.
const BM = (url) => (url.protocol === 'https:' ? '__Host-shoyo-bm' : 'shoyo-bm');
const bookmarkOf = (req, url) => {
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(BM(url) + '='));
  const v = c && c.slice(BM(url).length + 1);
  return v && /^[A-Za-z0-9-]{8,200}$/.test(v) ? v : null;
};

export default {
  async fetch(req, env0) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (!p.startsWith('/api/') && !['/', '/dsa', '/admin', '/login', '/logout'].includes(p) && !/^\/(admin|v|o)\//.test(p)) return env0.ASSETS.fetch(req);
    const primary = /^\/(v|o)\//.test(p) || p === '/login';
    const session = env0.DB.withSession ? env0.DB.withSession(primary ? 'first-primary' : (bookmarkOf(req, url) || 'first-unconstrained')) : env0.DB;
    const env = { ...env0, DB: session };
    const res = await handle(req, env, url, p);
    const bm = session.getBookmark?.();
    if (!bm || bm === bookmarkOf(req, url)) return res;
    const out = new Response(res.body, res);
    out.headers.append('set-cookie', `${BM(url)}=${bm}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`);
    return out;
  },
};

async function handle(req, env, url, p) {
    try {
      const home = p === '/' || p === '/dsa', admin = p === '/admin' || p.startsWith('/admin/');
      let m;
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (home || admin) return await page(req, env, url, admin);
        if ((m = p.match(/^\/v\/([A-Za-z0-9_-]{20,64})$/))) return await shareTap(env, m[1]);
        if ((m = p.match(/^\/o\/([A-Za-z0-9_-]{20,64})$/))) return await ownerLink(req, env, url, m[1]);
        if (p.startsWith('/v/')) return usedPage('missing');
        if (p.startsWith('/o/')) return ownerLinkBad();
        if (p === '/login') return redirect('/admin');
        if (p === '/api/state') {
          const c = await readCookie(req, env, url); // signature first: strangers never reach the database
          if (!c) return fail(401, 'Sign in first.');
          const loaded = await loadState(env);
          const level = levelOf(c, loaded.set.session_epoch ?? '0');
          if (!level) return fail(401, 'Sign in first.');
          return json(viewFor(level, loaded), 200, { 'x-shoyo-db': loaded.db });
        }
        if (p === '/api/dsa/report') { await need(req, env, url, 'owner'); return await dsaReport(env, url); }
        if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);
        return fail(405, 'Method not allowed');
      }
      if (req.method !== 'POST') return fail(405, 'Method not allowed');
      // CSRF: state-changing calls must come from this site (the hook is signed instead).
      if (p !== '/api/hooks/media' && req.headers.get('origin') !== url.origin) return fail(403, 'Cross-site request refused');

      switch (true) {
        case p === '/login': return await login(req, env, url);
        case p === '/logout': return redirect('/', clearCookie(url));
        case !!(m = p.match(/^\/v\/([A-Za-z0-9_-]{20,64})$/)): return await shareOpen(req, env, url, m[1]);
        case p === '/api/hooks/media': return await mediaHook(req, env);
        case p === '/api/rum': return await rum(req, env, url);
        case p === '/api/checkin': return await checkin(req, env, need(req, env, url, 'owner'));
        case p === '/api/dsa/log': return await dsaLog(req, env, need(req, env, url, 'owner'));
        case p === '/api/dsa/undo': return await dsaUndo(req, env, need(req, env, url, 'owner'));
        case !p.startsWith('/api/admin/'): return fail(404, 'Not found');
      }
      await need(req, env, url, 'admin');
      switch (true) {
        case p === '/api/admin/habits': return await createHabit(req, env);
        case p === '/api/admin/milestones': return await addMilestone(req, env);
        case !!(m = p.match(/^\/api\/admin\/habits\/(\d{1,9})\/icon$/)): return await habitIcon(req, env, +m[1]);
        case p === '/api/admin/settings': return await saveSettings(req, env);
        case p === '/api/admin/media': return await uploadMedia(req, env);
        case !!(m = p.match(/^\/api\/admin\/media\/([a-z0-9-]{1,48})$/)): return await updateMedia(req, env, m[1]);
        case !!(m = p.match(/^\/api\/admin\/media\/([a-z0-9-]{1,48})\/remove$/)): return await removeMedia(req, env, m[1]);
        case !!(m = p.match(/^\/api\/admin\/tracks\/([a-z0-9-]{1,48})\/remove$/)): return await removeTrack(req, env, m[1]);
        case p === '/api/admin/shares': return await createShare(req, env, url);
        case !!(m = p.match(/^\/api\/admin\/shares\/([a-f0-9]{8})\/cancel$/)): return await cancelShare(env, m[1]);
        case p === '/api/admin/owner-link': return await newOwnerLink(env, url);
        case p === '/api/admin/sign-out-others': return await signOutOthers(env, url);
        case p === '/api/admin/dsa/sheets': return await dsaCreateSheet(req, env);
        case p === '/api/admin/events': return await createEvent(req, env);
        case p === '/api/admin/dsa/settings': return await dsaSettings(req, env);
        case !!(m = p.match(/^\/api\/admin\/dsa\/sheets\/(\d{1,9})\/(deadline|total|delete)$/)):
          return await ({ deadline: dsaSetDeadline, total: dsaRaiseTotal, delete: (r, e, id) => dsaDeleteSheet(e, id) })[m[2]](req, env, +m[1]);
        default: return fail(404, 'Not found');
      }
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message);
      console.error(e);
      return fail(500, 'Something went wrong. Nothing was changed.');
    }
}
