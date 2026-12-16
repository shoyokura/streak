// SHOYO 修 — the DSA tracker. Loaded only on /dsa, and fits one screen like
// Settings: 今日 log today's questions · 表 sheets and deadlines · 報 reports.
// Logging is instant: the page counts it at once and the server confirms it.
import {
  DAY, UNDO_MS, dayNum, dayStr, parseDay, weekday, weekStart, monthStart, addMonths, istToMs, msToIst,
  pace, solveStreak, longestStreak, period, breakdown, undoLeft,
} from '/assets/dsacalc.js';

const TABS = [
  { id: 'today', ja: '今日', en: 'Today' },
  { id: 'sheets', ja: '表', en: 'Sheets' },
  { id: 'reports', ja: '報', en: 'Reports' },
];
const TOPICS = ['Arrays', 'Strings', 'Hashing', 'Two Pointers', 'Sliding Window', 'Prefix Sum', 'Sorting', 'Binary Search', 'Stack', 'Queue',
  'Linked List', 'Recursion', 'Backtracking', 'Trees', 'BST', 'Heap', 'Graphs', 'DP', 'Greedy', 'Intervals', 'Matrix', 'Tries', 'Bit Manipulation', 'Math'];
const SITES = ['LeetCode', 'GFG', 'Codeforces', 'CodeChef', 'HackerRank', 'Other'];
const LEVELS = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];
const LV = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const PRESETS = [['Blind 75', 75], ['NeetCode 150', 150], ['Striver SDE', 191], ['Striver A2Z', 455]];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const RING = 276.46; // 2π × 44

// ── formatting ────────────────────────────────────────────────────────────
const ymd = (n) => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
const fmtDay = (n) => { const [, m, d] = ymd(n); return `${d} ${MON[m]}`; };
const fmtDayW = (n) => `${WD[weekday(n)]} ${fmtDay(n)}`;
const fmtDayY = (n) => { const [y, m, d] = ymd(n); return `${d} ${MON[m]} ${y}`; };
const fmtWhen = (ms) => { const { date, time } = msToIst(ms); return `${fmtDayY(parseDay(date))}, ${time}`; };
const fmtTime = (ms) => msToIst(ms).time;
const num = (x) => (x >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const daysText = (d) => (d < 1 ? plural(Math.max(1, Math.round(d * 24)), 'hour') : plural(Math.round(d), 'day'));
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** A pasted problem link → its title and platform, when the address says so. */
function fromLink(u) {
  let x;
  try { x = new URL(u); } catch { return null; }
  const host = x.hostname.replace(/^www\./, ''), p = x.pathname.split('/').filter(Boolean);
  const words = (s) => decodeURIComponent(s).split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  if (host.endsWith('leetcode.com')) return { site: 'LeetCode', title: p[0] === 'problems' && p[1] ? words(p[1]) : '' };
  if (host.endsWith('geeksforgeeks.org')) return { site: 'GFG', title: p[0] === 'problems' && p[1] ? words(p[1].replace(/-?\d+$/, '')) : '' };
  if (host.endsWith('codeforces.com')) {
    const m = x.pathname.match(/(?:problemset\/problem|contest|gym)\/(\d+)\/(?:problem\/)?([A-Za-z]\d?)/);
    return { site: 'Codeforces', title: m ? `CF ${m[1]}${m[2].toUpperCase()}` : '' };
  }
  if (host.endsWith('codechef.com')) return { site: 'CodeChef', title: p[0] === 'problems' && p[1] ? p[1] : '' };
  if (host.endsWith('hackerrank.com')) return { site: 'HackerRank', title: p[0] === 'challenges' && p[1] ? words(p[1]) : '' };
  return null;
}

/** Where a sheet stands, in words (a symbol and a label: never colour alone). */
function status(s, p) {
  const fin = s.doneAt ? fmtDayY(dayNum(s.doneAt)) : '';
  switch (p.state) {
    case 'done': return { k: 'good', sym: '完', short: 'Complete', long: `Finished on ${fin}.` };
    case 'early': return { k: 'good', sym: '完', short: 'Finished early', long: `Finished on ${fin}, ${daysText(p.margin)} before the deadline.` };
    case 'late': return { k: 'warn', sym: '完', short: 'Finished late', long: `Finished on ${fin}, ${daysText(-p.margin)} after the deadline.` };
    case 'ontrack': return { k: 'good', sym: '✓', short: 'On track', long: `At your pace you finish ${daysText(p.margin)} early. Keep ${num(p.need)} a day to be safe.` };
    case 'behind': return { k: 'warn', sym: '!', short: 'Behind', long: `At your pace you'd be ${daysText(-p.margin)} late. Solve ${num(p.need)} a day to make it.` };
    case 'idle': return { k: 'warn', sym: '…', short: 'No pace yet', long: `Nothing solved in the last 7 days. Solve ${num(p.need)} a day to make it.` };
    case 'missed': return { k: 'bad', sym: '✕', short: 'Deadline passed', long: `The deadline passed with ${p.left} left. Finishing still counts.` };
    default: return { k: '', sym: '○', short: 'No deadline', long: p.finishAt ? `At your pace you finish around ${fmtDayY(dayNum(p.finishAt))}.` : 'Log a few questions to see your pace.' };
  }
}

export function mount(view, A) {
  const { esc, ICON } = A;
  const S = () => A.state;
  const D = () => S().dsa;
  const now = () => A.now();
  const todayN = () => parseDay(S().today);
  const isAdmin = () => S().access === 'admin';
  const el = document.createElement('section');
  el.className = 'admin dsa';
  view.appendChild(el);
  let tab = sessionStorage.getItem('shoyo.dsa.tab') || 'today';
  if (!TABS.some((t) => t.id === tab)) tab = 'today';
  let side = 0; // which column on narrow screens
  const pages = {};
  const narrow = () => innerWidth < 720;
  let sel = +(localStorage.getItem('shoyo.dsa.sheet') || 0); // the sheet to log into
  let detail = 0; // the sheet open in 表 Sheets
  let count = 1;
  let shown = null; // today's count last drawn (the ring grows from it)
  const rep = { kind: 'week', start: null, key: '' };
  const older = new Map(); // breakdowns of older periods (they never change: logs are today-only)
  let dirty = false;

  el.innerHTML = `<div class="ahead"><a class="back" href="/" data-nav aria-label="Back to today">${ICON.l}</a>
    <h1><i lang="ja">修</i>DSA</h1>
    <div class="tabs glass" role="tablist">${TABS.map((t) => `<button role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}"><i lang="ja">${t.ja}</i><span>${t.en}</span></button>`).join('')}</div></div>
    <div class="panel glass" id="panel"></div>`;
  const panel = el.querySelector('#panel');
  el.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    tab = b.dataset.tab; side = 0; sessionStorage.setItem('shoyo.dsa.tab', tab);
    el.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    draw();
  });

  // ── helpers ───────────────────────────────────────────────────────────
  const sideToggle = (a, b) => narrow() ? `<div class="seg" style="align-self:center">${[a, b].map((l, i) => `<button data-side="${i}" aria-pressed="${side === i}">${l}</button>`).join('')}</div>` : '';
  const showCol = (i) => !narrow() || side === i;
  function paged(key, ul, items, render, rowH = 56) {
    const per = Math.max(1, Math.floor((ul.clientHeight || 300) / rowH) - 1);
    const n = Math.max(1, Math.ceil(items.length / per));
    let p = Math.min(pages[key] || 0, n - 1);
    const paint = () => {
      ul.innerHTML = items.slice(p * per, p * per + per).map(render).join('');
      const pg = ul.nextElementSibling;
      if (pg && pg.classList.contains('mini-pager')) pg.remove();
      if (n > 1) ul.insertAdjacentHTML('afterend', `<div class="mini-pager"><button data-pg="-1" ${p === 0 ? 'disabled' : ''} aria-label="Previous">${ICON.l}</button><span>${p + 1} / ${n}</span><button data-pg="1" ${p >= n - 1 ? 'disabled' : ''} aria-label="Next">${ICON.r}</button></div>`);
      ul.nextElementSibling?.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) { p += +b.dataset.pg; pages[key] = p; paint(); } });
    };
    paint();
  }
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { A.toast(e.message); } finally { btn.disabled = false; } };
  // New numbers that arrive while a sheet (dialog) is open are drawn once it closes.
  const openSheet = (html, o = {}) => A.openSheet(html, { ...o, close: () => { o.close?.(); if (dirty) { dirty = false; setTimeout(draw, 400); } } });
  const sheetOf = (id) => D().sheets.find((s) => s.id === id);
  // Sheets, deadlines and the target need the Settings password (logging does not).
  function needAdmin(what) {
    if (isAdmin()) return false;
    openSheet(`<div class="sh-head"><div><h2>Settings password</h2><p>${esc(what)} needs your Settings password, once every 30 days on this device.</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="actions"><button class="btn ghost" data-close>Cancel</button><a class="btn" href="/admin?next=/dsa">Enter password</a></div>`);
    return true;
  }

  // ── logs: counted here at once, confirmed by the server ───────────────
  // A log made here stays counted even if numbers fetched just before it arrive
  // after it; an undo made here stays undone the same way.
  let tmp = 0;
  const local = new Map(); // key → log made here, until the server's numbers include it
  const gone = new Set(); // ids undone here
  function shift(d, e, k) {
    const t = S().today;
    d.days[t] = Math.max(0, (d.days[t] || 0) + k * e.n);
    const sh = d.sheets.find((s) => s.id === e.sheetId);
    if (sh) {
      sh.solved = Math.max(0, sh.solved + k * e.n); sh.week = Math.max(0, sh.week + k * e.n);
      if (sh.solved >= sh.total) sh.doneAt ||= e.at; else sh.doneAt = null;
    }
    const match = (r) => r[0] === t && r[1] === e.sheetId && r[2] === (e.topic || '') && r[3] === (e.level || '');
    if (k > 0) {
      d.log.unshift(e);
      const r = d.rows.find(match);
      if (r) { r[4] += e.n; r[5] += e.minutes || 0; } else d.rows.push([t, e.sheetId, e.topic || '', e.level || '', e.n, e.minutes || 0]);
    } else {
      d.log = d.log.filter((x) => x !== e && x.id !== e.id);
      const r = d.rows.find(match);
      if (r) { r[4] -= e.n; r[5] -= e.minutes || 0; if (r[4] <= 0) d.rows.splice(d.rows.indexOf(r), 1); }
    }
  }
  function reconcile() {
    const d = D();
    if (!d || d._seen) return;
    d._seen = true; // once per set of numbers
    for (const id of gone) { const e = d.log.find((x) => x.id === id); if (e) shift(d, e, -1); }
    for (const [key, e] of [...local].reverse()) {
      if (e.day !== S().today) { local.delete(key); continue; }
      if (e.id > 0 && d.log.some((x) => x.id === e.id)) { local.delete(key); continue; }
      shift(d, e, 1);
    }
    d.log.sort((a, b) => b.at - a.at);
  }
  async function log(body) {
    reconcile();
    const e = { id: -(++tmp), sheetId: body.sheetId, n: body.n, title: body.title || '', link: body.link || '', topic: body.topic || '',
      level: body.level || '', site: body.site || '', minutes: body.minutes || null, at: now(), day: S().today };
    const key = 'k' + tmp;
    local.set(key, e); shift(D(), e, 1);
    draw();
    try {
      const r = await A.api('/api/dsa/log', { body });
      e.id = r.id; e.at = r.at;
      if (r.finished) { const sh = sheetOf(r.sheet.id); if (sh) { sh.doneAt = r.sheet.doneAt; finished(sh); } }
      if (r.habit) habitTicked(r.habit);
    } catch (err) {
      local.delete(key);
      if (D().log.includes(e)) shift(D(), e, -1);
      A.toast(err.message, 3200);
    }
    draw();
    A.refresh();
  }
  async function undo(id) {
    reconcile();
    const e = D().log.find((x) => x.id === id);
    if (!e) return;
    gone.add(id); shift(D(), e, -1);
    for (const [k, x] of local) if (x.id === id) local.delete(k);
    draw();
    try { await A.api('/api/dsa/undo', { body: { id } }); A.toast('Undone.'); } catch (err) {
      if (err.status !== 404) { gone.delete(id); if (!D().log.some((x) => x.id === id)) shift(D(), e, 1); A.toast(err.message, 3200); }
    }
    draw();
    A.refresh();
  }
  function finished(sh) {
    const p = pace(sh, now());
    const when = sh.deadlineAt ? (p.margin >= 0 ? `, ${daysText(p.margin)} before your deadline` : `, ${daysText(-p.margin)} after your deadline`) : '';
    A.cheer({ top: 'Sheet complete', medal: '完', title: sh.name, text: `All ${sh.total} questions solved${when}.`, btn: 'Onward' });
  }
  function habitTicked(r) {
    if (!r.fresh) return;
    A.keep(r.habitId, r.streak);
    const h = (S().habits || []).find((x) => x.id === r.habitId);
    A.toast(`Target reached: ${h ? `${h.icon} ${h.name}` : 'your habit'} is kept for today.`, 3600);
    if (h && r.unlocked?.length) setTimeout(() => A.celebrate(h, r.unlocked), 700);
  }

  // ── one click handler for the whole panel ─────────────────────────────
  const acts = {
    side: (b) => { side = +b.dataset.side; draw(); },
    pick: (b) => { sel = +b.dataset.id; localStorage.setItem('shoyo.dsa.sheet', sel); draw(); },
    step: (b) => { count = Math.min(50, Math.max(1, count + +b.dataset.d)); draw(); },
    log: (b) => {
      if (b._t && Date.now() - b._t < 300) return; b._t = Date.now(); // one tap, one log
      const n = count; count = 1; log({ sheetId: sel, n });
    },
    details: () => detailsSheet(),
    undo: (b) => undo(+b.dataset.id),
    target: () => { if (!needAdmin('Setting a daily target')) targetSheet(); },
    new: () => { if (!needAdmin('Adding a sheet')) newSheet(); },
    open: (b) => { detail = +b.dataset.id; if (narrow()) side = 1; draw(); },
    deadline: (b) => { if (!needAdmin('Setting a deadline')) deadlineSheet(sheetOf(+b.dataset.id)); },
    raise: (b) => { if (!needAdmin('Changing a total')) raiseSheet(sheetOf(+b.dataset.id)); },
    del: (b) => {
      if (needAdmin('Deleting a sheet')) return;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; return; }
      busy(b, async () => { await A.api(`/api/admin/dsa/sheets/${b.dataset.id}/delete`, { body: {} }); detail = 0; await A.refresh(); A.toast('Sheet deleted.'); });
    },
    kind: (b) => { if (rep.kind !== b.dataset.k) { rep.kind = b.dataset.k; rep.start = null; draw(); } },
    move: (b) => { const t = todayN(); rep.start = rep.kind === 'week' ? rep.start + 7 * +b.dataset.d : addMonths(rep.start, +b.dataset.d); if (rep.start > t) rep.start = null; draw(); },
  };
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act],[data-side]');
    if (!b || b.disabled || !panel.contains(b)) return;
    acts[b.dataset.side !== undefined ? 'side' : b.dataset.act]?.(b);
  });
  panel.addEventListener('keydown', (e) => {
    const b = e.target.closest('li[data-act]');
    if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.click(); }
  });

  function draw() {
    if (!D()) { panel.innerHTML = '<div class="col" style="justify-content:center;text-align:center"><p class="hint">Loading…</p></div>'; return; }
    reconcile();
    ({ today: drawToday, sheets: drawSheets, reports: drawReports })[tab]();
  }

  // ── 今日 Today ────────────────────────────────────────────────────────
  function drawToday() {
    const d = D(), st = S(), t = todayN();
    const n = d.days[st.today] || 0, target = d.target, goal = Math.max(1, target);
    const list = [...d.sheets].sort((a, b) => !!a.doneAt - !!b.doneAt || a.id - b.id);
    if (!list.some((s) => s.id === sel)) sel = list[0]?.id || 0;
    const habit = d.habitId ? (st.habits || []).find((h) => h.id === d.habitId) : null;
    const from = shown == null || shown > n ? n : shown;
    const off = (v) => RING * (1 - Math.min(1, v / goal));
    const cap = n === 0 ? 'Nothing yet today. One question keeps your streak alive.'
      : target && n < target ? `${plural(target - n, 'more question')} to reach today's target.`
        : target ? `Target reached: ${n} of ${target}. Anything more is a bonus.` : `${plural(n, 'question')} solved today.`;
    const link = habit ? `${target ? `Reaching ${target}` : 'Your first question'} ticks ${esc(habit.icon)} ${esc(habit.name)}${habit.doneToday ? ' (kept today)' : ''}.`
      : target ? `Daily target: ${target}.` : '';
    const chips = list.length > (narrow() ? 3 : 6)
      ? `<select class="in" id="ssel" aria-label="Sheet">${list.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)} · ${s.solved}/${s.total}</option>`).join('')}</select>`
      : `<div class="chips">${list.map((s) => `<button class="chip" data-act="pick" data-id="${s.id}" aria-pressed="${s.id === sel}">${esc(s.name)}<small>${s.solved}/${s.total}</small></button>`).join('')}</div>`;
    panel.innerHTML = `${sideToggle('Log', "Today's log")}
      ${showCol(0) ? `<div class="col">
        <div class="dhero">
          <div class="dring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="base" cx="50" cy="50" r="44"/><circle class="fill" cx="50" cy="50" r="44" style="stroke-dashoffset:${off(from)}"/></svg>
            <div class="dnum ${shown != null && n > shown ? 'pop' : ''}"><b>${n}</b><small>${target ? `of ${target}` : 'today'}</small></div></div>
          <div class="dcap"><span class="lbl"><i lang="ja">解</i>Solved today</span><p>${cap}</p>
            <p class="hint">${link} <button class="add-link" data-act="target">${target || habit ? 'Change' : 'Set a daily target'}</button></p></div>
        </div>
        <div class="stats tday">
          <div><span class="lbl"><i lang="ja">連続</i>Streak</span><b>${solveStreak(d.days, t)}<em>days</em></b></div>
          <div><span class="lbl"><i lang="ja">週</i>Week</span><b>${period('week', weekStart(t), t, d.days).total}</b></div>
          <div><span class="lbl"><i lang="ja">月</i>Month</span><b>${period('month', monthStart(t), t, d.days).total}</b></div>
        </div>
        ${list.length ? `<div class="field"><span>Log to</span>${chips}</div>
          <div class="row"><div class="stepper"><button data-act="step" data-d="-1" aria-label="One fewer" ${count <= 1 ? 'disabled' : ''}>−</button><output aria-live="polite">${count}</output><button data-act="step" data-d="1" aria-label="One more" ${count >= 50 ? 'disabled' : ''}>+</button></div>
            <button class="btn grow" data-act="log" id="logBtn">Log ${plural(count, 'question')}</button></div>
          <button class="btn ghost" data-act="details">Log a question with details…</button>`
          : `<div class="dempty"><p>Add the sheet you're working through (NeetCode 150, Striver A2Z, your own list…) to start logging.</p><button class="btn" data-act="new">+ New sheet</button></div>`}
      </div>` : ''}
      ${showCol(1) ? `<div class="col"><h2><i lang="ja">記録</i>Today's log</h2>
        ${d.log.length ? '<ul class="list-a" id="tl"></ul>' : '<div class="dempty"><p class="hint">Questions you log today appear here.</p></div>'}
        <p class="hint">Only today can be logged. A log can be undone for 2 minutes, then it's locked for good.</p></div>` : ''}`;
    panel.querySelector('#ssel')?.addEventListener('change', (e) => { sel = +e.target.value; localStorage.setItem('shoyo.dsa.sheet', sel); });
    const ring = panel.querySelector('.dring .fill');
    if (ring && from !== n) requestAnimationFrame(() => requestAnimationFrame(() => { ring.style.strokeDashoffset = off(n); }));
    shown = n;
    const tl = panel.querySelector('#tl');
    if (tl) paged('log', tl, d.log, logRow, 58);
  }
  function logRow(e) {
    const sh = sheetOf(e.sheetId);
    const meta = [sh?.name, e.topic, LV[e.level], e.site, e.minutes ? `${e.minutes} min` : '', fmtTime(e.at)].filter(Boolean).map(esc).join(' · ');
    const named = e.title || e.link;
    const label = esc(e.title || (e.link ? e.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48) : plural(e.n, 'question')));
    const name = e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
    const left = e.id > 0 ? undoLeft(e, now()) : 0;
    const r = e.id < 0 ? '<span class="lock">Saving…</span>'
      : left > 0 ? `<button class="undo" data-act="undo" data-id="${e.id}" data-at="${e.at}">Undo <span>${mmss(left)}</span></button>`
        : `<span class="lock" title="Locked">${LOCK}</span>`;
    return `<li><span class="ico n">${named ? (e.level ? LV[e.level][0] : '1') : '+' + e.n}</span><span class="t"><b>${name}</b><small>${meta}</small></span><span class="r">${r}</span></li>`;
  }
  // Undo countdowns tick without redrawing anything else.
  function tickUndo() {
    if (tab !== 'today') return;
    for (const b of panel.querySelectorAll('[data-act=undo]')) {
      const left = undoLeft({ at: +b.dataset.at }, now());
      if (left > 0) b.querySelector('span').textContent = mmss(left);
      else b.outerHTML = `<span class="lock" title="Locked">${LOCK}</span>`;
    }
  }

  function detailsSheet() {
    const d = D();
    if (!d.sheets.length) return;
    let level = '';
    const used = [...new Set([...d.rows.map((r) => r[2]).filter(Boolean), ...TOPICS])];
    const sh = openSheet(`<div class="sh-head"><div><h2>Log a question</h2><p>Counts as one question solved today.</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <form class="qf" id="qf" autocomplete="off">
        <label class="field"><span>Link (optional)</span><input class="in" name="link" type="url" inputmode="url" maxlength="300" placeholder="https://leetcode.com/problems/two-sum/"></label>
        <label class="field"><span>Question</span><input class="in" name="title" maxlength="120" placeholder="e.g. Two Sum"></label>
        <div class="row"><label class="field grow"><span>Topic</span><input class="in" name="topic" maxlength="30" list="dsaTopics" placeholder="e.g. Arrays"></label>
          <label class="field" style="width:92px"><span>Minutes</span><input class="in" name="minutes" type="number" inputmode="numeric" min="1" max="600" placeholder="25"></label></div>
        <datalist id="dsaTopics">${used.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="field"><span>Difficulty</span><div class="seg" id="lv">${LEVELS.map(([k, l]) => `<button type="button" data-lv="${k}" aria-pressed="false">${l}</button>`).join('')}</div></div>
        <div class="row"><label class="field grow"><span>Platform</span><select class="in" name="site"><option value="">Not set</option>${SITES.map((x) => `<option>${x}</option>`).join('')}</select></label>
          <label class="field grow"><span>Sheet</span><select class="in" name="sheet">${d.sheets.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label></div>
        <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Log question</button></div>
      </form>`);
    const f = sh.querySelector('#qf');
    setTimeout(() => f.link.focus(), 80);
    f.link.addEventListener('input', () => {
      const x = fromLink(f.link.value.trim());
      if (!x) return;
      if (x.title && !f.title.value.trim()) f.title.value = x.title.slice(0, 120);
      if (x.site) f.site.value = x.site;
    });
    sh.querySelector('#lv').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lv]'); if (!b) return;
      level = level === b.dataset.lv ? '' : b.dataset.lv;
      sh.querySelectorAll('[data-lv]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lv === level)));
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const link = f.link.value.trim(), minutes = f.minutes.value.trim();
      if (link && !/^https?:\/\/\S+$/i.test(link)) return A.toast('The link must start with https://');
      if (minutes && !(+minutes >= 1 && +minutes <= 600)) return A.toast('Minutes must be 1–600.');
      sel = +f.sheet.value; localStorage.setItem('shoyo.dsa.sheet', sel);
      A.closeSheet();
      log({ sheetId: sel, n: 1, title: f.title.value.trim(), link, topic: f.topic.value.trim(), level, site: f.site.value, minutes: minutes ? Math.round(+minutes) : null });
    });
  }

  function targetSheet() {
    const d = D(), hs = S().habits || [];
    const sh = openSheet(`<div class="sh-head"><div><h2>Daily target</h2><p>How many questions a day you aim for.</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <form id="tf" class="qf">
        <label class="field"><span>Questions a day (0 = no target)</span><input class="in" name="target" type="number" inputmode="numeric" min="0" max="100" value="${d.target}" required></label>
        <label class="field"><span>Tick a habit when it's reached</span><select class="in" name="habit"><option value="">No habit</option>${hs.map((h) => `<option value="${h.id}" ${h.id === d.habitId ? 'selected' : ''}>${esc(h.icon)} ${esc(h.name)}</option>`).join('')}</select></label>
        <p class="hint">The tick is a normal check-in: permanent, and only on the habit's required days. With no target, your first question ticks it.</p>
        <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Save</button></div>
      </form>`);
    const f = sh.querySelector('#tf');
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(f.querySelector('[type=submit]'), async () => {
        const target = Math.floor(+f.target.value || 0), habitId = f.habit.value ? +f.habit.value : null;
        await A.api('/api/admin/dsa/settings', { body: { target, habitId } });
        Object.assign(D(), { target, habitId });
        A.closeSheet(); draw(); A.refresh(); A.toast('Saved.');
      });
    });
  }

  // ── 表 Sheets ─────────────────────────────────────────────────────────
  function drawSheets() {
    const d = D(), list = d.sheets, t = now();
    if (!list.some((s) => s.id === detail)) detail = (list.find((s) => !s.doneAt) || list[0])?.id || 0;
    const sh = sheetOf(detail);
    panel.innerHTML = `${sideToggle('Sheets', 'Details')}
      ${showCol(0) ? `<div class="col"><div class="row" style="align-items:center"><h2 style="margin-right:auto"><i lang="ja">表</i>Your sheets</h2><button class="btn sm" data-act="new">+ New sheet</button></div>
        ${list.length ? '<ul class="list-a" id="sl"></ul>' : '<div class="dempty"><p class="hint">A sheet is a list of questions you\'re working through, with an optional deadline.</p></div>'}
        <p class="hint">Names are fixed, totals can only go up, and a deadline is permanent once set.</p></div>` : ''}
      ${showCol(1) ? `<div class="col" id="sd">${sh ? sheetDetail(sh, pace(sh, t)) : ''}</div>` : ''}`;
    const sl = panel.querySelector('#sl');
    if (sl) {
      paged('sheets', sl, list, (s) => {
        const p = pace(s, t), x = status(s, p);
        return `<li class="tap ${s.id === detail ? 'sel' : ''}" data-act="open" data-id="${s.id}" tabindex="0">
          <span class="ico n"><span>${Math.floor(p.pct * 100)}<small>%</small></span></span>
          <span class="t"><b>${esc(s.name)}</b><span class="mbar"><i style="width:${p.pct * 100}%"></i></span><small>${s.solved} / ${s.total} · ${x.short}${s.deadlineAt && !p.done && p.daysLeft > 0 ? ` · ${daysText(p.daysLeft)} left` : ''}</small></span></li>`;
      }, 66);
    }
    const bar = panel.querySelector('#sd .bar i');
    if (bar) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = bar.dataset.w; }));
  }
  function sheetDetail(s, p) {
    const x = status(s, p), pct = Math.floor(p.pct * 100);
    const dl = s.deadlineAt
      ? `<div class="dl set"><div class="dlhead"><span class="lbl"><i lang="ja">期限</i>Deadline</span><span class="lockd">${LOCK}Locked</span></div>
          <b class="dlwhen">${fmtWhen(s.deadlineAt)} IST</b>
          <p>${p.done ? `${s.total} questions done` : p.daysLeft > 0 ? `${daysText(p.daysLeft)} left · ${p.left} questions to go` : `Passed · ${p.left} questions left`}</p></div>`
      : `<div class="dl"><div class="dlhead"><span class="lbl"><i lang="ja">期限</i>Deadline</span></div>
          <p class="hint">None yet. Once set, a deadline can never be changed or removed.</p>
          ${p.done ? '' : `<button class="btn ghost sm" data-act="deadline" data-id="${s.id}" style="align-self:flex-start">Set deadline…</button>`}</div>`;
    return `<div class="row" style="align-items:center;gap:10px"><h2 style="margin-right:auto;min-width:0"><span class="ell">${esc(s.name)}</span></h2><span class="st ${x.k}"><b lang="ja">${x.sym}</b>${x.short}</span></div>
      <div class="dprog"><b>${s.solved}</b><span>/ ${s.total}</span><em>${pct}%</em></div>
      <div class="bar"><i data-w="${p.pct * 100}%"></i></div>
      ${dl}
      <div class="stats">
        <div><span class="lbl"><i lang="ja">速</i>Pace</span><b>${num(p.perDay)}<em>a day</em></b></div>
        <div><span class="lbl"><i lang="ja">要</i>Needed</span><b>${p.need != null ? num(p.need) : '—'}<em>${p.need != null ? 'a day' : ''}</em></b></div>
        <div><span class="lbl"><i lang="ja">終</i>Finish</span><b class="sm">${p.done ? fmtDay(dayNum(s.doneAt || now())) : p.finishAt ? fmtDay(dayNum(p.finishAt)) : '—'}</b></div>
      </div>
      <p class="dsay">${x.long}</p>
      <div class="row" style="margin-top:auto;flex-wrap:wrap"><span class="hint since">Started ${fmtDayY(dayNum(s.createdAt))} · pace from the last 7 days</span>
        <button class="btn ghost sm" data-act="raise" data-id="${s.id}">Raise total…</button>
        ${!s.deadlineAt && !s.solved ? `<button class="btn danger sm" data-act="del" data-id="${s.id}">Delete</button>` : ''}</div>`;
  }

  // Deadline fields: typed in IST, wherever the device is.
  const dlFields = (on) => {
    const t = todayN();
    return `<div class="row dlf" ${on ? '' : 'hidden'}><label class="field grow"><span>Deadline date</span><input class="in" type="date" name="date" min="${dayStr(t)}" max="${dayStr(t + 3 * 365 - 1)}" value="${dayStr(t + 30)}"></label>
      <label class="field" style="width:118px"><span>Time (IST)</span><input class="in" type="time" name="time" value="23:59"></label></div>`;
  };
  function readDeadline(f) {
    const at = istToMs(f.date.value, f.time.value || '23:59');
    if (!f.date.value || !Number.isFinite(at)) { A.toast('Pick a deadline date.'); return null; }
    if (at <= now() + 60000) { A.toast('Pick a deadline in the future.'); return null; }
    return at;
  }
  function confirmDeadline(sh, name, left, at, back, go) {
    const days = (at - now()) / DAY;
    sh.innerHTML = `<div class="sh-head"><div><h2>Lock this deadline?</h2><p>${esc(name)}</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="confirm-sum"><span class="ico" lang="ja" style="font-family:var(--brush);color:rgb(var(--accent));width:48px;height:48px;font-size:22px">期</span>
        <div><b style="font-size:17px">${fmtWhen(at)} IST</b><p class="hint">${daysText(days)} from now · about ${num(left / Math.max(1, days))} a day for ${plural(left, 'question')}</p></div></div>
      <p class="warn"><b>This cannot be undone.</b> Once set, the deadline can never be changed, moved or removed, not even by you, and the sheet can't be deleted. If you miss it, that stays on record.</p>
      <div class="actions"><button class="btn ghost" id="back">Back</button><button class="btn" id="go">Lock deadline</button></div>`;
    sh.querySelector('#back').onclick = back;
    sh.querySelector('#go').onclick = (e) => busy(e.target, go);
    sh.querySelector('#go').focus();
  }

  function newSheet() {
    const form = { name: '', total: '', dl: false, date: '', time: '23:59' };
    let sh;
    const paint = () => {
      sh.innerHTML = `<div class="sh-head"><div><h2>New sheet</h2><p>The list of questions you're working through.</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
        <form class="qf" id="nf" autocomplete="off">
          <div class="chips">${PRESETS.map(([n, c]) => `<button type="button" class="chip" data-pre="${esc(n)}" data-c="${c}">${esc(n)}<small>${c}</small></button>`).join('')}</div>
          <div class="row"><label class="field grow"><span>Name</span><input class="in" name="name" maxlength="40" placeholder="e.g. NeetCode 150" value="${esc(form.name)}" required></label>
            <label class="field" style="width:110px"><span>Questions</span><input class="in" name="total" type="number" inputmode="numeric" min="1" max="5000" placeholder="150" value="${esc(form.total)}" required></label></div>
          <label class="check"><input type="checkbox" name="dl" ${form.dl ? 'checked' : ''}><span>Add a deadline <small>(permanent)</small></span></label>
          ${dlFields(form.dl)}
          <p class="hint">The name can't be changed later and the total can only go up. A sheet with no deadline and nothing logged can be deleted.</p>
          <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">${form.dl ? 'Next' : 'Create sheet'}</button></div>
        </form>`;
      const f = sh.querySelector('#nf');
      if (form.date) { f.date.value = form.date; f.time.value = form.time; }
      const sync = () => { form.name = f.name.value; form.total = f.total.value; form.dl = f.dl.checked; form.date = f.date.value; form.time = f.time.value; };
      f.addEventListener('input', sync);
      f.dl.addEventListener('change', () => { sync(); f.querySelector('.dlf').hidden = !form.dl; f.querySelector('[type=submit]').textContent = form.dl ? 'Next' : 'Create sheet'; });
      f.querySelector('.chips').addEventListener('click', (e) => { const b = e.target.closest('[data-pre]'); if (b) { f.name.value = b.dataset.pre; f.total.value = b.dataset.c; sync(); } });
      f.addEventListener('submit', (e) => {
        e.preventDefault(); sync();
        const name = form.name.trim(), total = Math.floor(+form.total);
        if (!name) return A.toast('Give the sheet a name.');
        if (!(total >= 1 && total <= 5000)) return A.toast('A sheet has 1–5000 questions.');
        const create = async (at) => {
          const r = await A.api('/api/admin/dsa/sheets', { body: at ? { name, total, deadlineAt: at, confirm: 'PERMANENT' } : { name, total } });
          sel = detail = r.id; localStorage.setItem('shoyo.dsa.sheet', sel);
          A.closeSheet(); await A.refresh(); A.toast(at ? 'Sheet created. The deadline is locked.' : 'Sheet created.');
        };
        if (!form.dl) return busy(f.querySelector('[type=submit]'), () => create(null));
        const at = readDeadline(f);
        if (at) confirmDeadline(sh, name, total, at, paint, () => create(at));
      });
    };
    sh = openSheet('');
    paint();
    setTimeout(() => sh.querySelector('[name=name]')?.focus(), 80);
  }
  function deadlineSheet(s) {
    if (!s) return;
    let sh;
    const paint = () => {
      sh.innerHTML = `<div class="sh-head"><div><h2>Set a deadline</h2><p>${esc(s.name)} · ${s.total - s.solved} questions to go</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
        <form class="qf" id="df">${dlFields(true)}<p class="hint" id="dlh"></p>
          <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Next</button></div></form>`;
      const f = sh.querySelector('#df'), h = sh.querySelector('#dlh');
      const hint = () => {
        const at = istToMs(f.date.value, f.time.value || '23:59'), days = (at - now()) / DAY;
        h.textContent = f.date.value && days > 0 ? `${daysText(days)} from now: about ${num((s.total - s.solved) / Math.max(1, days))} questions a day.` : '';
      };
      f.addEventListener('input', hint); hint();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const at = readDeadline(f);
        if (at) confirmDeadline(sh, s.name, s.total - s.solved, at, paint, async () => {
          await A.api(`/api/admin/dsa/sheets/${s.id}/deadline`, { body: { deadlineAt: at, confirm: 'PERMANENT' } });
          A.closeSheet(); await A.refresh(); A.toast('Deadline locked. Good luck!');
        });
      });
    };
    sh = openSheet('');
    paint();
  }
  function raiseSheet(s) {
    if (!s) return;
    const sh = openSheet(`<div class="sh-head"><div><h2>Raise the total</h2><p>${esc(s.name)} has ${s.total} questions. A total can only go up.</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <form class="qf" id="rf"><label class="field"><span>New total</span><input class="in" name="total" type="number" inputmode="numeric" min="${s.total + 1}" max="5000" value="${s.total + 1}" required></label>
        <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" type="submit">Raise</button></div></form>`);
    const f = sh.querySelector('#rf');
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(f.querySelector('[type=submit]'), async () => {
        await A.api(`/api/admin/dsa/sheets/${s.id}/total`, { body: { total: Math.floor(+f.total.value) } });
        A.closeSheet(); await A.refresh(); A.toast('Total raised.');
      });
    });
  }

  // ── 報 Reports ────────────────────────────────────────────────────────
  function drawReports() {
    const d = D(), t = todayN();
    if (rep.start == null) rep.start = rep.kind === 'week' ? weekStart(t) : monthStart(t);
    const P = period(rep.kind, rep.start, t, d.days);
    const key = rep.kind + rep.start, fresh = key !== rep.key; rep.key = key;
    // Go back as far as your first sheet (or a year, at most).
    const first = Math.max(t - 365, Math.min(t, ...d.sheets.map((s) => dayNum(s.createdAt)), ...Object.keys(d.days).map(parseDay)));
    const canPrev = rep.kind === 'week' ? rep.start > weekStart(first) : rep.start > monthStart(first);
    const wk = rep.kind === 'week';
    const title = P.current ? (wk ? 'This week' : 'This month') : wk ? `${fmtDay(P.start)} – ${fmtDay(P.end)}` : `${MONTH[ymd(P.start)[1]]} ${ymd(P.start)[0]}`;
    const sub = wk ? (P.current ? `${fmtDay(P.start)} – ${fmtDay(P.end)}` : String(ymd(P.end)[0])) : (P.current ? `${MONTH[ymd(P.start)[1]]} ${ymd(P.start)[0]}` : '');
    // A period still running is compared with the whole of the last one; a past one by its change.
    const delta = P.total - P.prev;
    const prevName = wk ? 'week before' : MON[ymd(addMonths(P.start, -1))[1]];
    const vs = P.current ? `${wk ? 'Last week' : 'Last month'}: ${P.prev}` : delta > 0 ? `▲ ${delta} vs ${prevName}` : delta < 0 ? `▼ ${-delta} vs ${prevName}` : `Same as ${prevName}`;
    const elapsed = P.list.filter((x) => !x.future).length;
    panel.innerHTML = `${sideToggle('Chart', 'Breakdown')}
      ${showCol(0) ? `<div class="col">
        <div class="rhead"><div class="seg">${[['week', 'Week'], ['month', 'Month']].map(([k, l]) => `<button data-act="kind" data-k="${k}" aria-pressed="${rep.kind === k}">${l}</button>`).join('')}</div>
          <div class="rnav"><button data-act="move" data-d="-1" ${canPrev ? '' : 'disabled'} aria-label="Earlier">${ICON.l}</button><span><b>${title}</b><small>${sub}</small></span><button data-act="move" data-d="1" ${P.current ? 'disabled' : ''} aria-label="Later">${ICON.r}</button></div></div>
        <div class="tiles">
          <div><span class="lbl"><i lang="ja">計</i>Solved</span><b>${P.total}</b><small>${vs}</small></div>
          <div><span class="lbl"><i lang="ja">均</i>Average</span><b>${num(P.avg)}</b><small>a day</small></div>
          <div><span class="lbl"><i lang="ja">最高</i>Best day</span><b>${P.best ? P.best.n : '—'}</b><small>${P.best ? fmtDayW(P.best.day) : 'No logs yet'}</small></div>
          <div><span class="lbl"><i lang="ja">活動</i>Active</span><b>${P.active}<em>/ ${elapsed}</em></b><small>days</small></div>
        </div>
        <div class="chart ${fresh ? 'anim' : ''}" id="ch" tabindex="0" aria-label="${wk ? 'Questions solved each day this week' : 'Questions solved each day this month'}"></div>
        ${dataTable(P)}
      </div>` : ''}
      ${showCol(1) ? `<div class="col" id="bk"></div>` : ''}`;
    const ch = panel.querySelector('#ch');
    if (ch) (wk ? weekChart : monthHeat)(ch, P, d.target, t);
    const bk = panel.querySelector('#bk');
    if (bk) breakdownCol(bk, P, longestStreak(d.days));
  }
  // The same numbers as a table, for screen readers.
  const dataTable = (P) => `<table class="sr"><caption>Questions solved per day</caption><tr><th>Day</th><th>Solved</th></tr>${P.list.filter((x) => !x.future).map((x) => `<tr><td>${fmtDayW(x.day)}</td><td>${x.n}</td></tr>`).join('')}</table>`;

  // A tooltip per mark, by pointer or by arrow keys.
  function tips(box, items, at) {
    const tip = document.createElement('div');
    tip.className = 'tip glass'; box.appendChild(tip);
    let fi = -1;
    const show = (i) => {
      const it = items[i]; if (!it) { tip.classList.remove('on'); return; }
      const [x, y] = at(i);
      tip.innerHTML = `<b>${it.n}</b> solved · ${fmtDayW(it.day)}`;
      tip.style.left = `${Math.min(box.clientWidth - 70, Math.max(70, x))}px`; tip.style.top = `${y}px`;
      tip.classList.add('on');
    };
    box.addEventListener('pointerover', (e) => { const h = e.target.closest('[data-i]'); if (h) show(+h.dataset.i); });
    box.addEventListener('pointerleave', () => tip.classList.remove('on'));
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault(); e.stopPropagation();
      const last = items.length - 1;
      fi = fi < 0 ? 0 : Math.min(last, Math.max(0, fi + (e.key === 'ArrowRight' ? 1 : -1)));
      while (fi > 0 && !items[fi]) fi--;
      show(fi);
    });
    box.addEventListener('blur', () => { fi = -1; tip.classList.remove('on'); });
  }

  function weekChart(box, P, target, t) {
    const W = box.clientWidth, H = box.clientHeight;
    if (W < 60 || H < 70) return;
    const padT = 24, padB = 26, padL = 2, padR = target ? 66 : 2;
    const top = Math.max(1, target, ...P.list.map((x) => x.n)) * 1.12;
    const cw = (W - padL - padR) / 7, bw = Math.min(24, cw * 0.46);
    const y = (v) => padT + (H - padT - padB) * (1 - v / top), base = y(0);
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">`;
    s += `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${base + 0.5}" y2="${base + 0.5}"/>`;
    P.list.forEach((x, i) => {
      const cx = padL + cw * i + cw / 2, x0 = cx - bw / 2;
      if (x.n > 0) {
        const h = base - y(x.n), r = Math.min(4, h, bw / 2), y0 = base - h;
        s += `<path class="mk" style="animation-delay:${i * 40}ms" d="M${x0} ${base}V${y0 + r}Q${x0} ${y0} ${x0 + r} ${y0}H${x0 + bw - r}Q${x0 + bw} ${y0} ${x0 + bw} ${y0 + r}V${base}Z"/>`;
      } else if (!x.future) s += `<rect class="zero" x="${x0}" y="${base - 2}" width="${bw}" height="2" rx="1"/>`;
      if (P.best && x.day === P.best.day) s += `<text class="v" x="${cx}" y="${y(x.n) - 7}" text-anchor="middle">${x.n}</text>`;
      s += `<text class="${x.day === t ? 'td' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${WD[i].slice(0, 2)}</text>`;
      s += `<rect class="hit" data-i="${i}" x="${padL + cw * i}" y="0" width="${cw}" height="${H}"/>`;
    });
    if (target) {
      const ty = Math.round(y(target)) + 0.5;
      s += `<line class="tl" x1="${padL}" x2="${W - padR + 6}" y1="${ty}" y2="${ty}"/><text class="tlt" x="${W - padR + 10}" y="${ty + 4}">Target ${target}</text>`;
    }
    box.innerHTML = s + '</svg>';
    tips(box, P.list.map((x) => (x.future ? null : x)), (i) => [padL + cw * i + cw / 2, y(P.list[i].n) - 10]);
  }

  function monthHeat(box, P, target, t) {
    const W = box.clientWidth, H = box.clientHeight;
    const lead = weekday(P.start), rows = Math.ceil((lead + P.list.length) / 7), gap = 4, head = 16, legend = 26;
    const cs = Math.floor(Math.max(14, Math.min((W - gap * 6) / 7, (H - head - legend - gap * rows) / rows, 46)));
    const max = Math.max(1, ...P.list.map((x) => x.n));
    const lv = (n) => (n <= 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
    const cells = [...Array(lead).fill('<i class="pad"></i>'), ...P.list.map((x, i) =>
      `<i class="l${x.future ? 'f' : lv(x.n)}${x.day === t ? ' td' : ''}" data-i="${i}"><span>${ymd(x.day)[2]}</span></i>`)];
    box.innerHTML = `<div class="heat${cs < 26 ? ' tiny' : ''}" style="grid-template-columns:repeat(7,${cs}px);grid-template-rows:${head}px;grid-auto-rows:${cs}px">${WD.map((w) => `<b>${w.slice(0, 2)}</b>`).join('')}${cells.join('')}</div>
      <div class="hleg" aria-hidden="true">Less<i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i>More</div>`;
    const grid = box.querySelector('.heat');
    tips(box, P.list.map((x) => (x.future ? null : x)), (i) => {
      const c = grid.querySelector(`[data-i="${i}"]`), r = c.getBoundingClientRect(), b = box.getBoundingClientRect();
      return [r.left - b.left + r.width / 2, r.top - b.top - 6];
    });
  }

  function breakdownCol(col, P, longest) {
    const d = D(), fromN = parseDay(d.from);
    let rows = d.rows, wait = false;
    if (P.start < fromN) {
      const k = `${P.start}:${P.end}`;
      if (older.has(k)) rows = older.get(k);
      else {
        wait = true; rows = [];
        const key = rep.key;
        A.api(`/api/dsa/report?from=${dayStr(P.start)}&to=${dayStr(Math.min(P.end, todayN()))}`)
          .then((r) => { older.set(k, r.rows); if (tab === 'reports' && rep.key === key) draw(); })
          .catch((e) => { if (tab === 'reports' && rep.key === key) col.innerHTML = `<p class="hint">${esc(e.message)}</p>`; });
      }
    }
    const b = breakdown(rows, P.start, P.end);
    const unit = rep.kind === 'week' ? 'week' : 'month';
    const short = innerHeight < 760;
    const lvls = [['easy', 'Easy', 'e'], ['medium', 'Medium', 'm'], ['hard', 'Hard', 'h'], ['', 'Not set', '0']];
    const rank = (items, name) => {
      const top = items.slice(0, short ? 3 : 5), mx = Math.max(1, ...top.map((x) => x[1]));
      return `<ul class="rank">${top.map(([k, n]) => `<li><span>${esc(name(k))}</span><span class="rb"><i style="width:${(n / mx) * 100}%"></i></span><b>${n}</b></li>`).join('')}</ul>`;
    };
    col.innerHTML = `<h2><i lang="ja">内訳</i>Breakdown</h2>
      <div class="${wait ? 'loading' : ''}" style="display:flex;flex-direction:column;gap:14px;min-height:0">
      ${wait ? '<p class="hint">Loading…</p>' : !b.total ? `<p class="hint">Nothing logged this ${unit}.</p>` : `
        <div class="bk"><span class="lbl"><i lang="ja">難易</i>Difficulty</span>
          <div class="segbar" role="img" aria-label="${lvls.map(([k, l]) => `${l} ${b.levels[k]}`).join(', ')}">${lvls.filter(([k]) => b.levels[k]).map(([k, , c]) => `<i class="lv-${c}" style="flex:${b.levels[k]}"></i>`).join('')}</div>
          <ul class="legend">${lvls.filter(([k]) => b.levels[k]).map(([k, l, c]) => `<li><i class="lv-${c}"></i>${l} <b>${b.levels[k]}</b></li>`).join('')}</ul></div>
        ${b.topics.length ? `<div class="bk"><span class="lbl"><i lang="ja">分野</i>Topics</span>${rank(b.topics, (k) => k)}</div>` : ''}
        ${b.sheets.length > 1 ? `<div class="bk"><span class="lbl"><i lang="ja">表</i>Sheets</span>${rank(b.sheets, (k) => sheetOf(k)?.name || 'Sheet')}</div>` : ''}
        <p class="hint">${b.minutes ? `${fmtMin(b.minutes)} logged this ${unit}.` : 'Add minutes when you log a question to see your time.'}${b.levels[''] ? ' Quick logs have no difficulty or topic.' : ''}</p>`}
      </div>
      <p class="hint" style="margin-top:auto">Longest solving streak: ${plural(longest, 'day')}.</p>`;
  }

  // ── lifecycle ─────────────────────────────────────────────────────────
  const onState = () => { if (document.querySelector('.scrim.open')) dirty = true; else draw(); };
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(draw, 150); };
  addEventListener('shoyo:state', onState);
  addEventListener('resize', onResize);
  const timer = setInterval(tickUndo, 1000);
  if (Date.now() - A.synced > 30000) A.refresh(); // came from another page: get the latest numbers
  draw();
  return () => { removeEventListener('shoyo:state', onState); removeEventListener('resize', onResize); clearInterval(timer); el.remove(); };
}
