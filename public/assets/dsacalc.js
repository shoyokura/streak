// SHOYO 修 — the DSA tracker's maths: days, pace, deadlines and reports.
// Pure functions (no page, no network), shared by the page and the unit tests.
// Days are whole IST days, as numbers (days since 1970-01-01) or 'YYYY-MM-DD'.
export const DAY = 86400000;
export const IST = 19800000; // India is UTC+5:30 all year
export const UNDO_MS = 120000;

export const dayNum = (ms) => Math.floor((ms + IST) / DAY);
export const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const parseDay = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
export const weekday = (n) => (n + 3) % 7; // 0 = Monday … 6 = Sunday
export const weekStart = (n) => n - weekday(n);
const ym = (n) => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth()]; };
export const monthStart = (n) => { const [y, m] = ym(n); return Date.UTC(y, m, 1) / DAY; };
export const addMonths = (n, k) => { const [y, m] = ym(n); return Date.UTC(y, m + k, 1) / DAY; };
export const monthLen = (n) => addMonths(n, 1) - monthStart(n);

/** A date and time typed in IST → epoch ms (deadlines are always IST, wherever the device is). */
export function istToMs(date, time = '23:59') {
  const [y, m, d] = String(date).split('-').map(Number), [h, mi] = String(time).split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, mi) - IST;
}
/** Epoch ms → { date: 'YYYY-MM-DD', time: 'HH:MM' } in IST. */
export function msToIst(ms) {
  const s = new Date(ms + IST).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/**
 * Where a sheet stands. `sheet.week` is what was solved in the last 7 days.
 * state: open (no deadline) · done · ontrack · behind · idle (no recent pace) ·
 *        missed (deadline passed) · early / late (finished before / after it).
 * margin: days to spare (+) or short (−); need: questions per day from now on.
 */
export function pace(sheet, now) {
  const left = Math.max(0, sheet.total - sheet.solved);
  const age = dayNum(now) - dayNum(sheet.createdAt) + 1; // days it has existed, today included
  const perDay = sheet.week / Math.max(1, Math.min(7, age));
  const done = left === 0;
  const out = { left, perDay, pct: Math.min(1, sheet.solved / sheet.total), done };
  if (!done && perDay > 0) out.finishAt = now + (left / perDay) * DAY;
  if (!sheet.deadlineAt) { out.state = done ? 'done' : 'open'; return out; }
  out.daysLeft = (sheet.deadlineAt - now) / DAY;
  if (done) {
    out.margin = (sheet.deadlineAt - (sheet.doneAt || now)) / DAY;
    out.state = out.margin >= 0 ? 'early' : 'late';
  } else if (out.daysLeft <= 0) {
    out.state = 'missed';
  } else {
    out.need = left / Math.max(out.daysLeft, 1);
    if (!out.finishAt) out.state = 'idle';
    else {
      out.margin = (sheet.deadlineAt - out.finishAt) / DAY;
      out.state = out.margin >= 0 ? 'ontrack' : 'behind';
    }
  }
  return out;
}

/** Consecutive days with at least one question, ending today (or yesterday while today is still open). */
export function solveStreak(days, today) {
  let n = 0;
  for (let d = (days[dayStr(today)] || 0) > 0 ? today : today - 1; (days[dayStr(d)] || 0) > 0; d--) n++;
  return n;
}
export function longestStreak(days) {
  const on = Object.keys(days).filter((k) => days[k] > 0).map(parseDay).sort((a, b) => a - b);
  let best = 0, run = 0;
  on.forEach((d, i) => { run = i && d === on[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); });
  return best;
}

/** A week (Mon–Sun) or calendar month from the per-day totals. */
export function period(kind, start, today, days) {
  const len = kind === 'week' ? 7 : monthLen(start);
  const sumDays = (from, n) => { let t = 0; for (let i = 0; i < n; i++) { if (from + i <= today) t += days[dayStr(from + i)] || 0; } return t; };
  const list = Array.from({ length: len }, (_, i) => ({ day: start + i, n: days[dayStr(start + i)] || 0, future: start + i > today }));
  const past = list.filter((x) => !x.future);
  const total = past.reduce((t, x) => t + x.n, 0);
  const best = total ? past.reduce((b, x) => (x.n > b.n ? x : b)) : null;
  const active = past.filter((x) => x.n > 0).length;
  const prevStart = kind === 'week' ? start - 7 : addMonths(start, -1);
  const prevLen = kind === 'week' ? 7 : monthLen(prevStart);
  return {
    kind, start, end: start + len - 1, list, total, best, active,
    zero: past.length - active, avg: past.length ? total / past.length : 0,
    prev: sumDays(prevStart, prevLen), current: start <= today && today < start + len,
  };
}

/** Difficulty, topics, sheets and minutes for days from..to (rows: [day, sheet, topic, level, n, minutes]). */
export function breakdown(rows, from, to) {
  const levels = { easy: 0, medium: 0, hard: 0, '': 0 }, topics = new Map(), sheets = new Map();
  let total = 0, minutes = 0;
  for (const [day, sheet, topic, level, n, m] of rows) {
    const d = parseDay(day);
    if (d < from || d > to) continue;
    total += n; minutes += m || 0;
    levels[level in levels ? level : ''] += n;
    if (topic) topics.set(topic, (topics.get(topic) || 0) + n);
    sheets.set(sheet, (sheets.get(sheet) || 0) + n);
  }
  const rank = (m) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  return { total, minutes, levels, topics: rank(topics), sheets: rank(sheets) };
}

/** Milliseconds left to undo a log (0 = locked). */
export const undoLeft = (entry, now) => Math.max(0, entry.at + UNDO_MS - now);
