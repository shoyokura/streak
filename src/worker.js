// SHOYO — Cloudflare Worker: pages (with server state inlined), API, passkeys,
// media pipeline. Static files (JS/CSS/fonts/wallpapers/music) are served by
// Workers Static Assets before this code ever runs.
import {
  dayNum, dayStr, parseDay, nextResetMs, isRequired, computeStreak, history, newlyReached,
} from './streak.js';
import { b64u, randomB64u, sha256, verifyRegistration, verifyAssertion } from './webauthn.js';

const COOKIE = '__Host-shoyo';
const SESSION_DAYS = 365;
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
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

async function body(req) {
  try { return await req.json(); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

// ─── auth (passkey sessions) ───────────────────────────────────────────────
function cookieToken(req) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`));
  return m ? m[1] : null;
}
async function sessionOf(req, env) {
  const t = cookieToken(req);
  if (!t) return null;
  const hash = b64u.encode(await sha256(t));
  return env.DB.prepare('SELECT passkey_id FROM sessions WHERE hash = ? AND expires_at > ?')
    .bind(hash, Date.now()).first();
}
async function newSession(env, passkeyId) {
  const token = randomB64u(32);
  const hash = b64u.encode(await sha256(token));
  await env.DB.prepare('INSERT INTO sessions (hash, passkey_id, expires_at) VALUES (?, ?, ?)')
    .bind(hash, passkeyId, Date.now() + SESSION_DAYS * 86400000).run();
  return `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
}
async function requireAuth(req, env) {
  const s = await sessionOf(req, env);
  if (!s) throw new HttpError(401, 'This device is not trusted yet. Unlock it with your passkey.');
  return s;
}
function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
async function newChallenge(env, kind) {
  await env.DB.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(Date.now()).run();
  const id = randomB64u(16), challenge = randomB64u(32);
  await env.DB.prepare('INSERT INTO challenges (id, challenge, kind, expires_at) VALUES (?, ?, ?, ?)')
    .bind(id, challenge, kind, Date.now() + 5 * 60000).run();
  return { id, challenge };
}
async function takeChallenge(env, id, kind) {
  const row = await env.DB.prepare('DELETE FROM challenges WHERE id = ? AND kind = ? AND expires_at > ? RETURNING challenge')
    .bind(String(id || ''), kind, Date.now()).first();
  if (!row) throw new HttpError(400, 'Challenge expired. Try again.');
  return row.challenge;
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

async function loadState(env, req) {
  const now = Date.now();
  const today = dayNum(now);
  const [habits, checkins, milestones, unlocks, media, tracks, settings, session, keys] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM habits ORDER BY id'),
    env.DB.prepare('SELECT habit_id, day FROM checkins'),
    env.DB.prepare('SELECT id, habit_id, days, reward FROM milestones ORDER BY habit_id, days'),
    env.DB.prepare('SELECT milestone_id, habit_id, day, streak FROM unlocks'),
    env.DB.prepare("SELECT id, kind, title, status, meta, fx, fy, error, created_at FROM media WHERE status <> 'removed' ORDER BY created_at, id"),
    env.DB.prepare("SELECT id, title, status, meta, error, created_at FROM tracks WHERE status <> 'removed' ORDER BY created_at, id"),
    env.DB.prepare('SELECT key, value FROM settings'),
    env.DB.prepare('SELECT passkey_id FROM sessions WHERE hash = ? AND expires_at > ?')
      .bind(cookieToken(req) ? b64u.encode(await sha256(cookieToken(req))) : '-', now),
    env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys'),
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

  return {
    now, today: dayStr(today), nextReset: nextResetMs(now),
    authed: !!session.results[0], hasPasskeys: keys.results[0].n > 0,
    habits: habits.results.map((h) => {
      const input = { startDay: parseDay(h.start_day), mask: h.weekdays, days: byHabit.get(h.id) || new Set(), today };
      const st = computeStreak(input);
      return {
        id: h.id, name: h.name, icon: h.icon, target: h.target, startDay: h.start_day, weekdays: h.weekdays,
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
  };
}

// ─── habits / check-ins / milestones ───────────────────────────────────────
async function checkin(req, env) {
  await requireAuth(req, env);
  const { habitId } = await body(req);
  const now = Date.now(), today = dayNum(now), todayStr = dayStr(today);
  const h = await env.DB.prepare('SELECT * FROM habits WHERE id = ?').bind(Number(habitId)).first();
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
  return json({ ok: true, fresh, habitId: h.id, streak: st, unlocked });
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

async function createHabit(req, env) {
  await requireAuth(req, env);
  const b = await body(req);
  if (b.confirm !== 'PERMANENT') throw new HttpError(400, 'Habit creation must be confirmed.');
  const name = clean(b.name, 40), icon = clean(b.icon, 16), target = clean(b.target, 80);
  if (!name) throw new HttpError(400, 'Give the habit a name.');
  if (!icon || graphemes(icon) > 2) throw new HttpError(400, 'Pick one emoji as the icon.');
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
  await requireAuth(req, env);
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

// ─── passkeys ──────────────────────────────────────────────────────────────
async function registerBegin(req, env, url) {
  const b = await body(req);
  const s = await sessionOf(req, env);
  if (!s) {
    if (!env.SETUP_CODE) throw new HttpError(503, 'SETUP_CODE secret is not configured.');
    if (!safeEqual(String(b.setupCode || '').trim(), env.SETUP_CODE)) throw new HttpError(403, 'That setup code is not right.');
  }
  const { id, challenge } = await newChallenge(env, 'reg');
  const existing = await env.DB.prepare('SELECT id FROM passkeys').all();
  return json({
    challengeId: id,
    publicKey: {
      challenge, rp: { id: url.hostname, name: 'SHOYO' },
      user: { id: b64u.encode(new TextEncoder().encode('shoyo-owner')), name: 'SHOYO', displayName: 'SHOYO' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      excludeCredentials: existing.results.map((k) => ({ type: 'public-key', id: k.id })),
      attestation: 'none', timeout: 120000,
    },
  });
}
async function registerFinish(req, env, url) {
  const b = await body(req);
  const s = await sessionOf(req, env);
  const challenge = await takeChallenge(env, b.challengeId, 'reg');
  let key;
  try { key = await verifyRegistration({ credential: b.credential, challenge, origin: url.origin, rpId: url.hostname }); }
  catch (e) { throw new HttpError(400, 'Passkey could not be verified: ' + e.message); }
  const name = clean(b.name, 40) || 'Device';
  await env.DB.prepare('INSERT INTO passkeys (id, jwk, alg, counter, name, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(key.id, JSON.stringify(key.jwk), key.alg, key.counter, name, nowIso()).run();
  const headers = s ? {} : { 'set-cookie': await newSession(env, key.id) };
  return json({ ok: true }, 201, headers);
}
async function loginBegin(req, env, url) {
  const { id, challenge } = await newChallenge(env, 'auth');
  return json({ challengeId: id, publicKey: { challenge, rpId: url.hostname, userVerification: 'preferred', timeout: 120000, allowCredentials: [] } });
}
async function loginFinish(req, env, url) {
  const b = await body(req);
  const challenge = await takeChallenge(env, b.challengeId, 'auth');
  const pk = await env.DB.prepare('SELECT * FROM passkeys WHERE id = ?').bind(String(b.credential?.id || '')).first();
  if (!pk) throw new HttpError(403, 'This passkey is not registered for SHOYO.');
  let r;
  try { r = await verifyAssertion({ credential: b.credential, challenge, origin: url.origin, rpId: url.hostname, passkey: pk }); }
  catch (e) { throw new HttpError(403, 'Passkey check failed: ' + e.message); }
  await env.DB.prepare('UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?').bind(r.counter, nowIso(), pk.id).run();
  return json({ ok: true }, 200, { 'set-cookie': await newSession(env, pk.id) });
}
async function logout(req, env) {
  const t = cookieToken(req);
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(b64u.encode(await sha256(t))).run();
  return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0` });
}
async function devices(req, env) {
  const s = await requireAuth(req, env);
  const r = await env.DB.prepare('SELECT id, name, created_at, last_used FROM passkeys ORDER BY created_at').all();
  return json({ current: s.passkey_id, devices: r.results });
}
async function removeDevice(req, env, id) {
  const s = await requireAuth(req, env);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys').first('n');
  if (n <= 1) throw new HttpError(400, 'Keep at least one passkey.');
  if (id === s.passkey_id) throw new HttpError(400, 'You cannot remove the device you are using.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE passkey_id = ?').bind(id),
    env.DB.prepare('DELETE FROM passkeys WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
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
  await requireAuth(req, env);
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
  const id = (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || (forMusic ? 'track' : 'wall')) + '-' + randomB64u(4).toLowerCase().replace(/[^a-z0-9]/g, 'x');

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
  await requireAuth(req, env);
  const b = await body(req);
  const fx = Math.min(1, Math.max(0, Number(b.fx))), fy = Math.min(1, Math.max(0, Number(b.fy)));
  if (Number.isNaN(fx) || Number.isNaN(fy)) throw new HttpError(400, 'Bad focal point.');
  const r = await env.DB.prepare("UPDATE media SET fx = ?, fy = ? WHERE id = ? AND status <> 'removed'").bind(fx, fy, id).run();
  if (!r.meta.changes) throw new HttpError(404, 'No such wallpaper');
  return json({ ok: true });
}

async function removeMedia(req, env, id) {
  await requireAuth(req, env);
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
  await requireAuth(req, env);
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
  await requireAuth(req, env);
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

// ─── pages ─────────────────────────────────────────────────────────────────
async function page(req, env, url) {
  const [shell, state] = await Promise.all([
    env.ASSETS.fetch(new Request(new URL('/', url))),
    loadState(env, req),
  ]);
  const data = JSON.stringify(state).replace(/</g, '\\u003c');
  return new HTMLRewriter()
    .on('script#boot', { element(el) { el.setInnerContent(data, { html: true }); } })
    .transform(new Response(shell.body, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'same-origin',
        'permissions-policy': 'camera=(), microphone=(), geolocation=()',
        'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      },
    }));
}

// ─── router ────────────────────────────────────────────────────────────────
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (req.method === 'GET' && (p === '/' || p === '/admin' || p.startsWith('/admin/'))) return await page(req, env, url);
      if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);

      if (req.method === 'GET' && p === '/api/state') return json(await loadState(env, req));
      if (req.method !== 'POST' && !(req.method === 'GET' && p === '/api/admin/devices')) return fail(405, 'Method not allowed');
      // CSRF: state-changing calls must come from this site (the hook is signed instead).
      if (req.method === 'POST' && p !== '/api/hooks/media' && req.headers.get('origin') !== url.origin) return fail(403, 'Cross-site request refused');

      let m;
      switch (true) {
        case p === '/api/checkin': return await checkin(req, env);
        case p === '/api/admin/habits': return await createHabit(req, env);
        case p === '/api/admin/milestones': return await addMilestone(req, env);
        case p === '/api/admin/settings': return await saveSettings(req, env);
        case p === '/api/admin/media': return await uploadMedia(req, env);
        case !!(m = p.match(/^\/api\/admin\/media\/([a-z0-9-]{1,48})$/)): return await updateMedia(req, env, m[1]);
        case !!(m = p.match(/^\/api\/admin\/media\/([a-z0-9-]{1,48})\/remove$/)): return await removeMedia(req, env, m[1]);
        case !!(m = p.match(/^\/api\/admin\/tracks\/([a-z0-9-]{1,48})\/remove$/)): return await removeTrack(req, env, m[1]);
        case p === '/api/admin/devices': return await devices(req, env);
        case !!(m = p.match(/^\/api\/admin\/devices\/([A-Za-z0-9_-]{1,400})\/remove$/)): return await removeDevice(req, env, m[1]);
        case p === '/api/auth/register/begin': return await registerBegin(req, env, url);
        case p === '/api/auth/register/finish': return await registerFinish(req, env, url);
        case p === '/api/auth/login/begin': return await loginBegin(req, env, url);
        case p === '/api/auth/login/finish': return await loginFinish(req, env, url);
        case p === '/api/auth/logout': return await logout(req, env);
        case p === '/api/hooks/media': return await mediaHook(req, env);
        default: return fail(404, 'Not found');
      }
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message);
      console.error(e);
      return fail(500, 'Something went wrong. Nothing was changed.');
    }
  },
};
