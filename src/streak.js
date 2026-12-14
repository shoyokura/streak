// Pure streak engine. No I/O. Days are integers: days since 1970-01-01 in IST.
// Streaks are always DERIVED from check-ins, never stored, so nothing can
// "adjust" them, and missed days are handled automatically.

export const IST_OFFSET_MS = 5.5 * 3600 * 1000; // India has no DST
export const DAY_MS = 86400000;

/** IST day number for an epoch-ms instant. */
export const dayNum = (ms) => Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
/** 'YYYY-MM-DD' for a day number. */
export const dayStr = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
/** Day number for 'YYYY-MM-DD'. */
export const parseDay = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
  const t = Date.parse(s + 'T00:00:00Z');
  return Number.isNaN(t) ? NaN : Math.floor(t / DAY_MS);
};
/** Epoch ms of the next IST midnight after `ms`. */
export const nextResetMs = (ms) => (dayNum(ms) + 1) * DAY_MS - IST_OFFSET_MS;
/** 0 = Monday … 6 = Sunday. Day 0 (1970-01-01) was a Thursday. */
export const weekdayIdx = (n) => (n + 3) % 7;
export const isRequired = (mask, n) => ((mask >> weekdayIdx(n)) & 1) === 1;

/**
 * @param {{startDay:number, mask:number, days:Set<number>, today:number}} h
 * current: consecutive required days kept, ending today (if kept) or the last
 *          required day before today. Today never breaks a streak until it is over.
 * longest: best run ever (required days only; rest days neither add nor break).
 */
export function computeStreak({ startDay, mask, days, today }) {
  const doneToday = days.has(today);
  const started = today >= startDay;
  const requiredToday = started && isRequired(mask, today);

  let current = 0;
  for (let d = doneToday ? today : today - 1; d >= startDay; d--) {
    if (!isRequired(mask, d)) continue;
    if (days.has(d)) current++;
    else break;
  }

  let longest = 0, run = 0;
  for (let d = startDay; d <= today; d++) {
    if (!isRequired(mask, d)) continue;
    if (days.has(d)) { run++; if (run > longest) longest = run; }
    else if (d < today) run = 0;
  }

  return {
    current,
    longest: Math.max(longest, current),
    doneToday,
    started,
    requiredToday,
    atRisk: requiredToday && !doneToday,
  };
}

/**
 * Last `n` days as a compact string, oldest first:
 *   k kept · m missed · r rest day · p today pending · f before start
 */
export function history({ startDay, mask, days, today }, n = 42) {
  let s = '';
  for (let d = today - n + 1; d <= today; d++) {
    if (d < startDay) s += 'f';
    else if (!isRequired(mask, d)) s += 'r';
    else if (days.has(d)) s += 'k';
    else s += d === today ? 'p' : 'm';
  }
  return s;
}

/** Milestones that `streak` has reached and that are not yet unlocked. */
export function newlyReached(milestones, unlockedIds, streak) {
  return milestones.filter((m) => m.days <= streak && !unlockedIds.has(m.id));
}
