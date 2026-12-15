// SHOYO — who may see what.
//   owner  : your devices (owner link or password). Home page + check-ins.
//   admin  : owner who also entered the password on this device (30 days). Settings.
//   guest  : someone you sent a one-time link. One view of the home page, read-only.
// Everything else gets a closed page. Secrets live in Worker secrets and D1, never
// in this public repository:
//   ADMIN_PASSWORD   "pbkdf2:<iterations>:<salt b64>:<hash b64>" (never the password itself)
//   SESSION_SECRET   random key that signs the device cookie
//   settings.owner_key_hash / settings.session_epoch in D1

const enc = new TextEncoder();
const DAY = 86400000;
export const OWNER_DAYS = 365;
export const ADMIN_DAYS = 30;
export const SHARE_DAYS = 7;
const FAIL_WINDOW = 15 * 60 * 1000;
const FAIL_PER_IP = 5;
const FAIL_GLOBAL = 40;

export const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const randomToken = (n = 24) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export async function sha256(s) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

// ── password ───────────────────────────────────────────────────────────
export async function checkPassword(env, password) {
  const [kind, iter, salt, hash] = String(env.ADMIN_PASSWORD || '').split(':');
  if (kind !== 'pbkdf2' || !salt || !hash) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password).slice(0, 200)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: Number(iter) }, key, 256));
  return same(bits, unb64(hash));
}

// ── failed attempts (password and owner link) ───────────────────────────
const ipOf = (req) => req.headers.get('cf-connecting-ip') || 'local';
export async function lockedOut(env, req) {
  const since = Date.now() - FAIL_WINDOW;
  const [mine, all] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE ip = ? AND at > ?').bind(ipOf(req), since),
    env.DB.prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE at > ?').bind(since),
  ]);
  return mine.results[0].n >= FAIL_PER_IP || all.results[0].n >= FAIL_GLOBAL;
}
export async function recordFailure(env, req) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO auth_failures (ip, at) VALUES (?, ?)').bind(ipOf(req), now),
    env.DB.prepare('DELETE FROM auth_failures WHERE at < ?').bind(now - DAY),
  ]);
}

// ── device cookie ──────────────────────────────────────────────────────
// value = base64url({o: owner until, a: admin until, e: epoch}) "." base64url(hmac)
const cookieName = (url) => (url.protocol === 'https:' ? '__Host-shoyo' : 'shoyo');

export async function readCookie(req, env, url) {
  if (!env.SESSION_SECRET) return null;
  const raw = (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(cookieName(url) + '='));
  if (!raw) return null;
  const [body, mac] = raw.slice(cookieName(url).length + 1).split('.');
  if (!body || !mac) return null;
  let given;
  try { given = unb64(mac); } catch { return null; }
  if (!same(given, await hmac(env.SESSION_SECRET, body))) return null;
  try {
    const c = JSON.parse(new TextDecoder().decode(unb64(body)));
    return { o: Number(c.o) || 0, a: Number(c.a) || 0, e: String(c.e ?? '') };
  } catch { return null; }
}

export async function makeCookie(env, url, c) {
  const body = b64u(enc.encode(JSON.stringify(c)));
  const mac = b64u(await hmac(env.SESSION_SECRET, body));
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(url)}=${body}.${mac}; Path=/; Max-Age=${OWNER_DAYS * 86400}; HttpOnly; SameSite=Lax${secure}`;
}
export function clearCookie(url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(url)}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
}

export const epochOf = async (env) =>
  (await env.DB.prepare("SELECT value FROM settings WHERE key = 'session_epoch'").first('value')) ?? '0';

// What this device may do: 'admin', 'owner' or null. `epoch` can be passed in
// when the caller already read the settings table.
export function levelOf(c, epoch, now = Date.now()) {
  if (!c || c.e !== String(epoch)) return null;
  if (c.a > now && c.o > now) return 'admin';
  if (c.o > now) return 'owner';
  return null;
}
export const days = (n) => Date.now() + n * DAY;
