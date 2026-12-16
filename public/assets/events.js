/* SHOYO 期日 events: how far away each date is, in India time. Pure maths, no
   page code, so it is unit-tested on its own (tests/events.test.js). */
(() => {
  const DAY = 864e5, IST = 19800000;
  const dayNum = (ms) => Math.floor((ms + IST) / DAY);
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`; };
  // One event, now: upcoming (days to go, or a live clock in the last 24 h),
  // today (its moment has come, until midnight), or past.
  function status(e, now) {
    const left = e.at - now, span = Math.max(1, e.at - e.created);
    const done = Math.min(1, Math.max(0, (now - e.created) / span));
    if (left > 0) {
      const days = dayNum(e.at) - dayNum(now);
      if (left < DAY) return { kind: 'clock', text: clock(left), left, days, done };
      return { kind: 'days', text: days === 1 ? 'Tomorrow' : `${days} days`, left, days, done };
    }
    if (dayNum(now) === dayNum(e.at)) return { kind: 'today', text: 'Today', left, days: 0, done: 1 };
    return { kind: 'past', text: '', left, days: dayNum(e.at) - dayNum(now), done: 1 };
  }
  // The events still ahead (or happening today), nearest first, and the past ones, latest first.
  function split(events, now) {
    const all = (events || []).map((e) => ({ ...e, st: status(e, now) })).sort((a, b) => a.at - b.at);
    return { ahead: all.filter((e) => e.st.kind !== 'past'), past: all.filter((e) => e.st.kind === 'past').reverse() };
  }
  // Midnight-based date for an IST 'YYYY-MM-DD' plus optional 'HH:MM', as epoch ms.
  function at(day, time) {
    const [y, m, d] = String(day).split('-').map(Number);
    const [hh, mm] = /^\d{1,2}:\d{2}$/.test(time || '') ? time.split(':').map(Number) : [0, 0];
    return Date.UTC(y, m - 1, d, hh, mm) - IST;
  }
  window.SHOYO_EV = { status, split, at, dayNum, clock };
})();
