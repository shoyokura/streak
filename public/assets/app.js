/* SHOYO 翔陽 — dashboard, themes, routing. No dependencies. */
(() => {
  'use strict';
  const root = document.documentElement;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  // Habit icons (line drawings); the emoji only if the icon file is missing.
  const hicon = (h) => (window.HICONS ? window.HICONS.of(h) : esc(h.icon));
  const ADMIN_JS = '/assets/admin.js';
  const MUSIC_JS = '/assets/music.js';
  const DSA_JS = '/assets/dsa.js';
  let S = window.__B || {};
  // ── Load timings (sent once per visit from your own devices) ──────────
  const T = { errors: [] };
  const mark = (k) => { if (T[k] == null) T[k] = Math.round(performance.now()); };
  // Settled: the wallpaper is sharp and the music has started (or had its
  // chance). Background downloads (the next wallpaper, a site update) wait for
  // this, so they never compete with what you see and hear first.
  const need = new Set(['poster', 'music']);
  let settledR;
  const settled = new Promise((r) => { settledR = r; });
  const settle = (k) => {
    need.delete(k);
    if (k === 'poster') setTimeout(() => settle('music'), 6000);
    if (!need.size) settledR();
  };
  setTimeout(() => settledR(), 15000);
  addEventListener('error', (e) => {
    if (T.errors.length >= 6) return;
    const el = e.target;
    T.errors.push(el && el !== window ? `load failed: ${(el.src || el.href || el.currentSrc || el.tagName || '').toString().replace(location.origin, '')}` : String(e.message || e.error).slice(0, 160));
  }, true);
  addEventListener('unhandledrejection', (e) => { if (T.errors.length < 6) T.errors.push('promise: ' + String(e.reason?.message || e.reason).slice(0, 160)); });
  // A page opened from the copy kept on this device carries older numbers:
  // show it at once, fetch the latest straight away, and hold check-ins until then.
  let stale = root.hasAttribute('data-kept') || !S.now || Math.abs(Date.now() - S.now) > 15000;
  let offset = stale ? 0 : S.now - Date.now();
  const dayOver = () => stale && S.nextReset && Date.now() >= S.nextReset;
  if (stale) root.dataset.stale = dayOver() ? 'day' : '';
  let lastSync = Date.now();

  // ── SVG sprite (flame) ────────────────────────────────────────────────
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="fg" x1="0" y1="1" x2="0" y2="0"><stop offset="0" style="stop-color:rgb(var(--accent))"/><stop offset=".6" style="stop-color:rgb(var(--accent2))"/><stop offset="1" stop-color="#fff6e6"/></linearGradient>
    <symbol id="flame" viewBox="0 0 15 18"><path fill="url(#fg)" stroke="none" d="M7.6 0c.6 3-1 4.4-2.6 6.2C3.4 8 2 9.6 2 12.2 2 15.4 4.5 18 7.5 18S13 15.6 13 12.5c0-2.3-1-3.8-2-5 .1 1.6-.4 2.8-1.6 3.4.5-3.6-.3-7.7-1.8-10.9z"/><path fill="#fff" stroke="none" opacity=".7" d="M7.6 18c-1.6 0-2.8-1.2-2.8-2.9 0-1.6 1.1-2.4 2-3.6.3 1 .9 1.5 1.6 1.7-.1-.9.1-1.7.6-2.4.9 1.1 1.4 2.3 1.4 3.6 0 2-1.2 3.6-2.8 3.6z"/></symbol></defs></svg>`);
  const ICON = {
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    l: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    r: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  };

  // ── API ───────────────────────────────────────────────────────────────
  async function api(path, opts = {}, pending = null) {
    const post = opts.body !== undefined;
    const r = await (pending || fetch(path, {
      method: post ? 'POST' : 'GET', credentials: 'same-origin',
      headers: post && !opts.raw ? { 'content-type': 'application/json' } : (opts.headers || {}),
      body: post ? (opts.raw ? opts.body : JSON.stringify(opts.body)) : undefined,
    }));
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && S.access !== 'guest') {
      // Signed out (or settings locked again): drop the kept copy, then reload.
      await dropPages();
      location.assign(path.startsWith('/api/admin/') ? '/admin' : '/');
    }
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = r.status; throw e; }
    if (post) keepFresh();
    return data;
  }
  // After any change, refresh the copy of the pages kept on this device, so the
  // next visit opens instantly with the change already in it.
  let keepT = 0;
  function keepFresh() {
    clearTimeout(keepT);
    keepT = setTimeout(() => navigator.serviceWorker?.controller?.postMessage('refresh-pages'), 1200);
  }
  async function dropPages() {
    try { for (const k of await caches.keys()) if (k.startsWith('shoyo-pages')) await caches.delete(k); } catch {}
  }
  const guest = S.access === 'guest';
  if (guest) root.dataset.guest = '';
  let syncing = null, queued = null;
  // New numbers wait while a habit is being held or checked in, so the list is not
  // redrawn under your finger; check-ins made here always show, even if the
  // numbers were fetched a moment before them.
  let busy = 0, pendingS = null;
  const kept = new Map();
  function apply(s) {
    if (busy) { pendingS = s; return; }
    pendingS = null;
    for (const h of s.habits || []) {
      const k = kept.get(h.id);
      if (k && k.day === s.today && !h.doneToday) Object.assign(h, k.streak, { doneToday: true });
    }
    S = s; offset = s.now - Date.now(); lastSync = Date.now(); mark('fresh');
    if (stale) { stale = false; delete root.dataset.stale; }
    render(); window.SHOYO_MUSIC?.update(s); dispatchEvent(new CustomEvent('shoyo:state'));
  }
  const idle = (n) => { busy = Math.max(0, busy + n); if (!busy && pendingS) apply(pendingS); };
  function refresh() {
    if (guest) return Promise.resolve(); // a guest view is a snapshot: no further requests
    // Asked again while one is under way (say, right after a change): run once
    // more after it, since the one under way may predate the change.
    if (syncing) return queued || (queued = syncing.then(() => { queued = null; return refresh(); }));
    // The first time, use the request the page already started in its first lines.
    const early = window.__SP; window.__SP = null;
    syncing = api('/api/state', {}, early).then(apply)
      .catch(() => early ? api('/api/state').then(apply) : null).catch(() => {})
      .finally(() => { syncing = null; });
    return syncing;
  }

  // ── Toast ─────────────────────────────────────────────────────────────
  const toastEl = $('#toast');
  function toast(msg, ms = 2600) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastEl._t); toastEl._t = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // ── Dates (IST, from the server) ──────────────────────────────────────
  const JWD = ['月', '火', '水', '木', '金', '土', '日'];
  const EWD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const KN = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  const kan = (n) => n <= 10 ? KN[n] : n < 20 ? '十' + KN[n - 10] : KN[Math.floor(n / 10)] + '十' + (n % 10 ? KN[n % 10] : '');
  const parts = (s) => { const [y, m, d] = s.split('-').map(Number); const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; return { y, m, d, wd }; };
  const shortDate = (s) => { const p = parts(s); return `${p.d} ${MON[p.m - 1].slice(0, 3)}`; };

  function renderDate() {
    if (!S.today) return;
    const p = parts(S.today);
    $('#wkJa').textContent = JWD[p.wd] + '曜日';
    $('#dateEn').textContent = `${EWD[p.wd]} · ${p.d} ${MON[p.m - 1]}`;
    $('#sideDate').textContent = `${kan(p.m)}月${kan(p.d)}日`;
  }

  // ── Countdown to midnight IST ─────────────────────────────────────────
  const pad = (n) => String(n).padStart(2, '0');
  function tick() {
    const left = Math.max(0, (S.nextReset || 0) - (Date.now() + offset));
    const s = Math.floor(left / 1000);
    $('#clock').textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
    if (left <= 0 && S.nextReset && !syncing) refresh();
    renderEvent();
  }

  // ── 期日 Events: the nearest date you count down to, under the date ─────
  const EV = () => window.SHOYO_EV;
  let evShown = '';
  function renderEvent() {
    const el = $('#evLine');
    if (!el) return;
    const ahead = EV() && S.events ? EV().split(S.events, Date.now() + offset).ahead : [];
    const e = ahead[0];
    // Appearing or going away changes how many habits fit: lay the list out again.
    if (el.hidden !== !e) { el.hidden = !e; if (render.ready) setTimeout(render, 0); }
    if (!e) { evShown = ''; return; }
    el.dataset.kind = e.st.kind;
    const key = `${e.id}|${e.st.kind}|${ahead.length}`;
    if (key !== evShown) {
      evShown = key;
      el.querySelector('.evn').textContent = e.name;
      el.setAttribute('aria-label', `${e.name}: ${e.st.kind === 'today' ? 'today' : e.st.kind === 'clock' ? e.st.text + ' left' : e.st.text}. ${ahead.length > 1 ? `${ahead.length} events. ` : ''}Show all`);
    }
    // More than one ahead: "+2" after the time.
    el.querySelector('.evt').textContent = e.st.text + (ahead.length > 1 ? ` +${ahead.length - 1}` : '');
    // The moment arrives (or arrived since your last visit): celebrate it once.
    for (const x of ahead) if (x.st.kind === 'today') cheerEvent(x);
  }
  function cheerEvent(e) {
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem('shoyo.evseen') || '[]'); } catch {}
    if (seen.includes(e.id)) return;
    seen.push(e.id);
    try { localStorage.setItem('shoyo.evseen', JSON.stringify(seen.slice(-50))); } catch {}
    cheer({ top: '期日 · The day is here', medal: '日', title: e.name, text: `You counted down ${Math.max(1, Math.round((e.at - e.created) / 864e5))} days to today.`, btn: 'Let\'s go' });
  }
  function openEvents() {
    const now = Date.now() + offset;
    const { ahead, past } = EV().split(S.events, now);
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const tfmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const when = (e) => fmt.format(e.at) + (tfmt.format(e.at) === '00:00' ? '' : ' · ' + tfmt.format(e.at));
    const big = (e) => e.st.kind === 'days' ? `<b>${e.st.days}</b><small>${e.st.days === 1 ? 'day' : 'days'}</small>` : `<b class="${e.st.kind}">${esc(e.st.text)}</b>`;
    let t = 0;
    const sh = openSheet(`<div class="sh-head"><div><h2><span lang="ja" class="kj">期日</span>Events</h2><p>Locked once set: they can't be moved or deleted.</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <ul class="evlist">${ahead.map((e) => `<li data-ev="${e.id}"><div class="t"><b>${esc(e.name)}</b><small>${esc(when(e))}</small><span class="bar" aria-hidden="true"><i style="width:${(e.st.done * 100).toFixed(1)}%"></i></span></div><div class="r">${big(e)}</div></li>`).join('')}</ul>
      ${past.length ? `<p class="evpast"><span>Past</span> ${past.slice(0, 4).map((e) => `${esc(e.name)} <small>${esc(fmt.format(e.at))}</small>`).join(' · ')}</p>` : ''}
      ${S.access === 'admin' ? '<p class="hint">Add events in Settings → 期日 Events.</p>' : ''}`, { close: () => clearInterval(t) });
    // Keep the live clocks moving while it is open.
    t = setInterval(() => {
      const n = Date.now() + offset;
      for (const e of ahead) {
        const li = sh.querySelector(`[data-ev="${e.id}"] .r`); if (!li) continue;
        const st = EV().status(e, n);
        if (st.kind === 'clock') li.innerHTML = `<b class="clock">${st.text}</b>`;
      }
    }, 1000);
  }
  $('#evLine').addEventListener('click', openEvents);
  setInterval(tick, 1000);
  if (S.nextReset) setTimeout(tick, 0); // fill the clock at once, whichever page opened first
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastSync > 60000) refresh();
  });

  // ── Dashboard ─────────────────────────────────────────────────────────
  const listEl = $('#list'), wrapEl = $('#listwrap'), pagerEl = $('#pager');
  let page = 0, perPage = 50;
  const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const ordered = () => {
    const hs = S.habits || [];
    return [...hs.filter((h) => h.requiredToday), ...hs.filter((h) => !h.requiredToday)];
  };

  function renderTally() {
    const due = (S.habits || []).filter((h) => h.requiredToday);
    const kept = due.filter((h) => h.doneToday).length;
    $('#count').innerHTML = `${kept}<small>/${due.length}</small>`;
    const left = due.length - kept;
    $('#caption').textContent = !S.habits?.length ? 'Begin your first ritual.'
      : !due.length ? 'A day of rest.'
        : !left ? 'Every ritual kept today.'
          : `${WORDS[left] || left} ritual${left === 1 ? '' : 's'} remain${left === 1 ? 's' : ''} today.`;
    $('#segs').innerHTML = due.map((h) => `<i class="${h.doneToday ? 'on' : ''}"></i>`).join('');
  }

  function rowHtml(h) {
    const cls = h.doneToday ? 'done' : !h.started ? 'later' : !h.requiredToday ? 'rest' : '';
    const sub = !h.started ? `Starts ${shortDate(h.startDay)}` : !h.requiredToday && !h.doneToday ? 'Rest day' : h.target;
    const mark = h.doneToday || h.requiredToday
      ? `<svg class="ring" viewBox="0 0 30 30"><circle class="base" cx="15" cy="15" r="14"/><circle class="hold" cx="15" cy="15" r="14"/></svg><span class="stamp" lang="ja">済</span><span class="inkring"></span>`
      : `<span class="restmark" lang="ja">${h.started ? '休' : '・'}</span>`;
    return `<li class="habit ${cls}" data-id="${h.id}">
      <span class="sweep"></span>
      <button class="open" data-open="${h.id}" aria-label="${esc(h.name)} details"><span class="ico">${hicon(h)}</span><span class="nm"><b>${esc(h.name)}</b><small>${esc(sub)}</small></span></button>
      <span class="streak" title="${h.current}-day streak"><svg class="flame"><use href="#flame"/></svg><span class="num"><span><span>${pad(h.current)}</span><span>${pad(h.current + 1)}</span></span></span><span class="unit" lang="ja">日</span></span>
      <button class="chk" role="checkbox" aria-checked="${h.doneToday}" ${h.requiredToday ? '' : 'aria-disabled="true"'} aria-label="${h.doneToday ? `${esc(h.name)} kept today` : `Hold to complete ${esc(h.name)}`}">${mark}</button>
    </li>`;
  }

  function measure() {
    // How many rows fit without scrolling? Everything else in the column is fixed.
    const rit = $('#dash');
    if (!rit || rit.hidden) return;
    const gap = parseFloat(getComputedStyle(rit).rowGap) || 12;
    let used = 0, n = 0;
    for (const el of rit.children) { if (el === wrapEl || el === pagerEl) continue; if (el.offsetParent !== null) { used += el.offsetHeight; n++; } }
    const rowH = listEl.querySelector('.habit')?.offsetHeight || 60;
    const avail = rit.clientHeight - used - gap * (n + 1) - 12;
    const all = (S.habits || []).length;
    perPage = Math.max(1, Math.floor(avail / rowH));
    if (all > perPage) perPage = Math.max(1, Math.floor((avail - 14 - gap) / rowH));
  }

  function renderList(dir = 0) {
    const hs = ordered();
    if (!hs.length) {
      listEl.innerHTML = `<li class="empty"><b lang="ja">始</b><span>No rituals yet. Create your first one.</span><a class="btn sm" href="/admin" data-nav>Open settings</a></li>`;
      pagerEl.hidden = true; return;
    }
    const pages = Math.max(1, Math.ceil(hs.length / perPage));
    page = Math.min(page, pages - 1);
    listEl.innerHTML = hs.slice(page * perPage, page * perPage + perPage).map(rowHtml).join('');
    if (dir && !reduce) { listEl.style.setProperty('--dir', `${dir * 14}px`); listEl.classList.remove('turn'); void listEl.offsetWidth; listEl.classList.add('turn'); }
    pagerEl.hidden = pages < 2;
    pagerEl.innerHTML = pages < 2 ? '' : Array.from({ length: pages }, (_, i) => `<button class="${i === page ? 'on' : ''}" data-page="${i}" aria-label="Page ${i + 1}"></button>`).join('');
  }

  function render() {
    renderDate(); renderTally(); tick();
    if ($('#dash').hidden) return;
    renderList(); measure(); renderList();
    render.ready = true;
  }
  addEventListener('resize', () => { clearTimeout(render._r); render._r = setTimeout(render, 120); });

  function turn(d) {
    const pages = Math.ceil(ordered().length / perPage);
    const np = Math.min(pages - 1, Math.max(0, page + d));
    if (np !== page) { page = np; renderList(d); }
  }
  pagerEl.addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { const np = +b.dataset.page; const d = Math.sign(np - page); page = np; renderList(d); } });
  let sx = null;
  wrapEl.addEventListener('pointerdown', (e) => { if (!e.target.closest('.chk')) sx = e.clientX; });
  wrapEl.addEventListener('pointerup', (e) => { if (sx !== null && Math.abs(e.clientX - sx) > 50) turn(e.clientX < sx ? 1 : -1); sx = null; });
  addEventListener('keydown', (e) => {
    if (root.dataset.view || !$('#scrim').hidden || e.target.closest('input,textarea')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
  });

  // ── Hold to complete (a completed ritual is permanent) ────────────────
  const HOLD = reduce ? 250 : 600;
  let holdTimer = null;
  const habitOf = (li) => (S.habits || []).find((x) => x.id === +li.dataset.id);
  function cancelHold(b) { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; idle(-1); } b && b.classList.remove('holding'); }
  listEl.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.chk'); if (!b) return;
    const li = b.closest('.habit'), h = habitOf(li);
    if (!h) return;
    if (guest) { toast('View only'); return; }
    // Before the latest numbers arrive, a hold still works: the server decides the
    // day and ignores repeats. Only a copy from before midnight has to wait.
    if (stale) refresh();
    if (dayOver()) { toast('Syncing…'); return; }
    if (h.doneToday) { li.classList.remove('nudge'); void li.offsetWidth; li.classList.add('nudge'); toast('Kept for today · sealed until midnight'); return; }
    if (!h.requiredToday) { toast(h.started ? 'Rest day — nothing to do today.' : `Begins on ${shortDate(h.startDay)}.`); return; }
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    b.classList.add('holding');
    busy++;
    holdTimer = setTimeout(() => { holdTimer = null; b.classList.remove('holding'); complete(h, li); idle(-1); }, HOLD);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listEl.addEventListener(ev, (e) => { const b = e.target.closest?.('.chk'); if (b && b.classList.contains('holding')) cancelHold(b); });
  }
  listEl.addEventListener('contextmenu', (e) => { if (e.target.closest('.chk')) e.preventDefault(); });
  listEl.addEventListener('keydown', (e) => {
    const b = e.target.closest('.chk');
    if (!b || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    const li = b.closest('.habit'), h = habitOf(li);
    if (!h || guest || dayOver() || h.doneToday || !h.requiredToday) return;
    complete(h, li);
  });

  async function complete(h, li) {
    if (h._busy) return; h._busy = true;
    busy++;
    const day = S.today;
    const num = li.querySelector('.num');
    li.classList.add('done', 'burst');
    li.querySelector('.chk').setAttribute('aria-checked', 'true');
    num.classList.add('roll');
    navigator.vibrate && navigator.vibrate(14);
    h.doneToday = true; renderTally();
    try {
      const r = await api('/api/checkin', { body: { habitId: h.id } });
      Object.assign(h, r.streak);
      kept.set(h.id, { day, streak: r.streak });
      setTimeout(() => { num.classList.remove('roll'); num.innerHTML = `<span><span>${pad(h.current)}</span><span>${pad(h.current + 1)}</span></span>`; li.classList.remove('burst'); }, 900);
      if (r.unlocked?.length) setTimeout(() => celebrate(h, r.unlocked), 850);
      setTimeout(refresh, 1600);
    } catch (e) {
      h.doneToday = false; renderTally();
      li.classList.remove('done', 'burst'); num.classList.remove('roll');
      li.querySelector('.chk').setAttribute('aria-checked', 'false');
      toast(e.message); refresh();
    } finally { h._busy = false; setTimeout(() => idle(-1), 950); } // after the stamp animation
  }

  // ── Sheet (modal) ─────────────────────────────────────────────────────
  const scrim = $('#scrim'), sheet = $('#sheet');
  let lastFocus = null, onClose = null;
  function openSheet(html, { wide = false, close } = {}) {
    lastFocus = document.activeElement; onClose = close || null;
    sheet.className = 'sheet glass' + (wide ? ' wide' : '');
    sheet.innerHTML = html;
    scrim.hidden = false;
    requestAnimationFrame(() => scrim.classList.add('open'));
    setTimeout(() => (sheet.querySelector('[autofocus]') || sheet.querySelector('button,input'))?.focus(), 60);
    return sheet;
  }
  function closeSheet() {
    if (scrim.hidden) return;
    scrim.classList.remove('open');
    setTimeout(() => { scrim.hidden = true; sheet.innerHTML = ''; }, reduce ? 0 : 380);
    const f = onClose; onClose = null; f && f();
    lastFocus?.focus?.();
    dispatchEvent(new CustomEvent('shoyo:sheetclose'));
  }
  scrim.addEventListener('click', (e) => { if (e.target === scrim || e.target.closest('[data-close]')) closeSheet(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#cele').hidden) closeCele(); else closeSheet(); } });

  // Habit details + rewards
  listEl.addEventListener('click', (e) => { const o = e.target.closest('[data-open]'); if (o) openHabit(+o.dataset.open); });
  function openHabit(id) {
    const h = (S.habits || []).find((x) => x.id === id); if (!h) return;
    const ms = h.milestones;
    const next = ms.find((m) => !m.unlocked);
    const prev = [...ms].reverse().find((m) => m.unlocked && m.days <= (next ? next.days : Infinity));
    const from = prev ? Math.min(prev.days, h.current) : 0;
    const pct = next ? Math.max(0, Math.min(100, ((h.current - from) / Math.max(1, next.days - from)) * 100)) : 100;
    const lvl = next ? ms.indexOf(next) + 1 : ms.length;
    const per = innerHeight < 760 || innerWidth < 720 ? 3 : 5;
    let mp = next ? Math.max(0, Math.floor((ms.indexOf(next) - (per > 3 ? 1 : 0)) / per)) : 0;
    const ladder = () => {
      const slice = ms.slice(mp * per, mp * per + per);
      const pages = Math.ceil(ms.length / per);
      return `<ol class="ladder">${slice.map((m) => {
        const i = ms.indexOf(m);
        const left = m.days - h.current;
        return `<li class="${m.unlocked ? 'got' : m === next ? 'cur' : ''}"><span class="dot"></span><span><span class="lv">LEVEL ${i + 1} · ${m.days} DAYS</span>${esc(m.reward)}</span><span class="meta">${m.unlocked ? 'Unlocked ' + shortDate(m.unlocked) : m === next ? `${left} day${left === 1 ? '' : 's'} left` : 'Locked'}</span></li>`;
      }).join('')}</ol>${pages > 1 ? `<div class="mini-pager"><button data-mp="-1" ${mp === 0 ? 'disabled' : ''} aria-label="Previous levels">${ICON.l}</button><span>${mp + 1} / ${pages}</span><button data-mp="1" ${mp >= pages - 1 ? 'disabled' : ''} aria-label="More levels">${ICON.r}</button></div>` : ''}`;
    };
    const el = openSheet(`
      <div class="sh-head"><span class="ico">${hicon(h)}</span><div><h2>${esc(h.name)}</h2><p>${esc(h.target || weekdaysText(h.weekdays))}</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="stats">
        <div><span class="lbl"><i lang="ja">連続</i>Current</span><b>${h.current}<em>days</em></b></div>
        <div><span class="lbl"><i lang="ja">最長</i>Longest</span><b>${h.longest}<em>days</em></b></div>
        <div><span class="lbl"><i lang="ja">開始</i>Since</span><b class="sm">${shortDate(h.startDay)}</b></div>
      </div>
      ${ms.length ? (next ? `<div class="next"><span class="lbl"><i lang="ja">次</i>Next · Level ${lvl}</span><h3>${esc(next.reward)}</h3><div class="bar"><i></i></div><p><span>${h.current} / ${next.days} days</span><span>${next.days - h.current} day${next.days - h.current === 1 ? '' : 's'} to go</span></p></div>`
        : `<div class="next"><span class="lbl"><i lang="ja">完</i>Complete</span><h3>Every reward unlocked</h3></div>`) + `<div id="lad">${ladder()}</div>`
        : '<p class="empty-ms">No rewards yet — add milestones in settings.</p>'}
      <div><span class="lbl"><i lang="ja">記録</i>Last six weeks</span><div class="grid6">${[...h.history].map((c) => `<i class="${c}"></i>`).join('')}</div></div>`);
    setTimeout(() => { const b = el.querySelector('.bar i'); if (b) b.style.width = pct + '%'; }, 150);
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-mp]'); if (b) { mp += +b.dataset.mp; el.querySelector('#lad').innerHTML = ladder(); } });
  }
  const weekdaysText = (mask) => mask === 127 ? 'Every day' : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter((_, i) => mask >> i & 1).join(' · ');

  // ── Celebration ───────────────────────────────────────────────────────
  const cele = $('#cele');
  let celeQueue = [];
  function celebrate(h, list) {
    for (const m of list) cheer({ top: `Level ${m.level} unlocked`, medal: '褒', title: m.reward, text: `${m.days} days of ${h.name}, unbroken.`, btn: 'Claim reward' });
  }
  function cheer(c) {
    celeQueue.push(c);
    if (cele.hidden) showNextCele();
  }
  function showNextCele() {
    const it = celeQueue.shift(); if (!it) return;
    $('#celeCard').innerHTML = `<div class="lvl">${esc(it.top)}</div><div class="medal" lang="ja">${esc(it.medal)}</div><h3>${esc(it.title)}</h3><p>${esc(it.text)}</p><button class="btn" id="celeOk">${esc(it.btn)}</button>`;
    cele.hidden = false; requestAnimationFrame(() => cele.classList.add('show'));
    $('#celeOk').focus();
    $('#celeOk').onclick = closeCele;
    if (!reduce) burst();
  }
  function closeCele() {
    cele.classList.remove('show');
    setTimeout(() => { cele.hidden = true; showNextCele(); }, 450);
  }
  function burst() {
    const cv = $('#burst'), x = cv.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = getComputedStyle(root), a1 = cs.getPropertyValue('--accent').trim(), a2 = cs.getPropertyValue('--accent2').trim();
    const cx = innerWidth / 2, cy = innerHeight / 2 - 50, P = [];
    for (let i = 0; i < 110; i++) { const a = Math.random() * 6.283, v = 2 + Math.random() * 6; P.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.6, r: 1 + Math.random() * 2.4, l: 1, c: Math.random() < .6 ? a1 : a2 }); }
    (function f() {
      x.clearRect(0, 0, innerWidth, innerHeight); let alive = 0;
      for (const p of P) {
        if (p.l <= 0) continue; alive++;
        p.x += p.vx; p.y += p.vy; p.vx *= .97; p.vy = p.vy * .97 + .045; p.l -= .010;
        x.globalAlpha = Math.max(0, p.l); x.fillStyle = `rgb(${p.c})`; x.shadowColor = `rgb(${p.c})`; x.shadowBlur = 10;
        x.beginPath(); x.arc(p.x, p.y, p.r, 0, 7); x.fill();
      }
      if (alive) requestAnimationFrame(f); else x.clearRect(0, 0, innerWidth, innerHeight);
    })();
  }

  // ── Wallpapers & themes ───────────────────────────────────────────────
  const layers = [$('#L0'), $('#L1')];
  let cur = 0, curMedia = null, videoAllowed = false;
  const hex2rgb = (h) => { h = h.replace('#', ''); return `${parseInt(h.slice(0, 2), 16)} ${parseInt(h.slice(2, 4), 16)} ${parseInt(h.slice(4, 6), 16)}`; };
  const portrait = () => innerWidth / innerHeight < 0.8;
  let painted = null;
  function applyPalette(m) {
    if (painted === m) return;
    painted = m;
    const p = m.palette;
    root.dataset.mode = p.mode;
    root.style.setProperty('--accent', hex2rgb(p.accent));
    root.style.setProperty('--accent2', hex2rgb(p.accent2));
    root.style.setProperty('--tint', hex2rgb(p.tint));
    $('meta[name=theme-color]').content = p.mode === 'light' ? '#f6f2ec' : p.tint;
    $('#themeName').innerHTML = `${m.kanji ? `<b lang="ja">${esc(m.kanji)}</b>` : ''}<span>${esc(m.title)}</span>`;
    FX.style(m.particles || (p.mode === 'light' ? 'petals' : 'motes'));
  }
  // Videos play only once the whole file is on this device, so they can never
  // freeze mid-loop on a slow connection: the still shows until then. The
  // last few videos stay kept here (Cache Storage), so they start instantly
  // next time.
  const VKEEP = 'shoyo-video', VMAX = 6;
  let vAbort = null;
  async function videoUrl(url, signal) {
    let c = null;
    try { c = 'caches' in window ? await caches.open(VKEEP) : null; } catch {}
    let res = c && (await c.match(url).catch(() => null));
    if (!res) {
      res = await fetch(url, { signal });
      if (!res.ok) throw new Error(res.status);
      if (c) await c.put(url, res.clone()).catch(() => {});
    }
    const blob = await res.blob();
    // Keep only the most recent few.
    try {
      let list = JSON.parse(localStorage.getItem('shoyo.vids') || '[]').filter((u) => u !== url);
      list.push(url);
      const drop = list.slice(0, Math.max(0, list.length - VMAX));
      list = list.slice(-VMAX);
      localStorage.setItem('shoyo.vids', JSON.stringify(list));
      if (c) for (const u of drop) c.delete(u).catch(() => {});
    } catch {}
    return URL.createObjectURL(blob);
  }
  function dropVideo(v) {
    if (!v) return;
    v.pause(); v.remove();
    if (v._url) { URL.revokeObjectURL(v._url); v._url = null; }
  }
  function startVideo(layer, m) {
    dropVideo(layer.querySelector('video'));
    if (m.kind !== 'video' || !videoAllowed) return;
    vAbort?.abort();
    const ctl = vAbort = new AbortController();
    const file = m.base + (portrait() ? 'm.mp4' : 'd.mp4');
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.disablePictureInPicture = true;
    v.preload = 'auto';
    v.dataset.src = file;
    // Should it ever stop to wait anyway, fade back to the still instead of
    // showing a frozen frame, and fade in again when it moves.
    let held = 0;
    v.addEventListener('playing', () => {
      clearTimeout(held); v.classList.add('ready'); mark('video'); if (!T.videoFile) T.videoFile = file;
    });
    v.addEventListener('waiting', () => {
      T.videoStalls = (T.videoStalls || 0) + 1;
      clearTimeout(held); held = setTimeout(() => v.classList.remove('ready'), 2000);
    });
    layer.appendChild(v);
    const t0 = performance.now();
    videoUrl(file, ctl.signal).then((url) => {
      if (ctl.signal.aborted || !v.isConnected) { URL.revokeObjectURL(url); return; }
      if (T.videoGet == null) T.videoGet = Math.round(performance.now() - t0);
      v._url = url; v.src = url;
      v.play().catch(() => {});
    }).catch(() => { /* no network: the still stays */ });
  }
  let showSeq = 0;
  // A wallpaper never appears half-drawn: each layer shows the theme's tiny
  // blurred preview until the sharp still has fully downloaded and decoded,
  // then the still fades in, then the video once it can play.
  function showMedia(m, instant) {
    if (!m) return;
    curMedia = m;
    // Only the latest choice counts: a quick second tap replaces a first one still loading.
    const my = ++showSeq;
    const layer = instant ? layers[cur] : layers[1 - cur];
    const img = layer.querySelector('img');
    const p = portrait();
    const fp = p ? `50% ${m.fy * 100}%` : `${m.fx * 100}% ${m.fy * 100}%`;
    const src = m.base + (p ? 'm.webp' : 'd.webp');
    let swapped = instant || layer.classList.contains('on');
    const swap = () => {
      if (swapped || my !== showSeq) return;
      swapped = true;
      const old = layers[cur];
      layer.classList.add('on'); old.classList.remove('on'); cur = 1 - cur;
      // Remove the outgoing video once it has faded, and only that one: by then
      // this layer may already be showing the next theme's video.
      const ov = old.querySelector('video');
      if (ov) setTimeout(() => { if (!old.classList.contains('on')) dropVideo(ov); }, 1800);
    };
    const sharp = () => {
      if (my !== showSeq) return;
      img.classList.add('ready');
      if (instant) mark('poster');
      swap(); applyPalette(m); startVideo(layer, m);
      settle('poster');
      prefetchNext();
    };
    if (img.getAttribute('src') === src && img.classList.contains('ready')) { layer.style.setProperty('--fp', fp); return sharp(); }
    dropVideo(layer.querySelector('video'));
    layer.style.setProperty('--fp', fp);
    layer.style.backgroundImage = m.lqip ? `url("${m.lqip}")` : '';
    layer.classList.toggle('drift', m.kind !== 'video' && !reduce);
    img.classList.remove('ready');
    img.src = src;
    if (instant && m.lqip) $('#stage').style.backgroundImage = `url("${m.lqip}")`;
    const decoded = img.decode().catch(() => {});
    decoded.then(sharp);
    if (instant) { applyPalette(m); return; }
    // A tap answers at once: if the still is not ready within a moment
    // (not kept on this device yet), switch to the blurred preview and the
    // new colours now, and let the still sharpen in when it arrives.
    setTimeout(() => { if (my === showSeq && !img.classList.contains('ready')) { swap(); applyPalette(m); } }, 120);
  }
  // The bag decides the order of wallpapers; peeking keeps that order intact.
  function bagState() {
    const live = (S.media || []).filter((m) => m.status === 'live');
    let bag = [];
    try { bag = JSON.parse(localStorage.getItem('shoyo.bag') || '[]'); } catch {}
    bag = bag.filter((id) => live.some((m) => m.id === id) && id !== curMedia?.id);
    if (!bag.length) bag = live.map((m) => m.id).filter((id) => id !== curMedia?.id).sort(() => Math.random() - .5);
    try { localStorage.setItem('shoyo.bag', JSON.stringify(bag)); } catch {}
    return { live, bag };
  }
  function nextFromBag() {
    const { live, bag } = bagState();
    if (!live.length) return null;
    const id = bag.shift() || live[0].id;
    try { localStorage.setItem('shoyo.bag', JSON.stringify(bag)); localStorage.setItem('shoyo.last', id); } catch {}
    return live.find((m) => m.id === id);
  }
  // Fetch the next wallpaper's still quietly (about 50–100 KB), so the next tap
  // (or the next visit) shows it sharp straight away.
  let prefetched = '';
  function prefetchNext() {
    if (saveData || guest) return;
    const fixed = S.settings?.themeMode === 'fixed';
    if (fixed) return;
    settled.then(() => (window.requestIdleCallback || setTimeout)(() => {
      const { live, bag } = bagState();
      const m = live.find((x) => x.id === bag[0]);
      if (!m) return;
      const url = m.base + (portrait() ? 'm.webp' : 'd.webp');
      if (url === prefetched) return;
      prefetched = url;
      const im = new Image(); im.decoding = 'async'; im.fetchPriority = 'low'; im.src = url;
    }));
  }
  $('#shuffle').addEventListener('click', () => { const m = nextFromBag(); if (m && m.id !== curMedia?.id) showMedia(m, false); });
  document.addEventListener('visibilitychange', () => {
    const v = layers[cur].querySelector('video'); if (!v) return;
    document.hidden ? v.pause() : v.play().catch(() => {});
  });

  // ── Ambient particles, per theme ──────────────────────────────────────
  // Smooth 60 fps: glows are pre-rendered sprites (no per-frame gradients),
  // colours are read once per theme, and nothing is drawn while hidden.
  const FX = (() => {
    const cv = $('#fx'), x = cv.getContext('2d', { alpha: true });
    let W = 0, H = 0, P = [], kind = 'motes', run = false, prev = 0, sprite = null, ink = '';
    const dpr = Math.min(devicePixelRatio || 1, 1.25);
    const size = () => { W = innerWidth; H = innerHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); x.setTransform(dpr, 0, 0, dpr, 0, 0); };
    const N = () => Math.round(Math.min(40, (W * H) / 38000) * (kind === 'petals' ? .5 : kind === 'rain' ? 1.3 : 1));
    const R = Math.random;
    function makeSprite(rgb) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, `rgb(${rgb} / 1)`); gr.addColorStop(.35, `rgb(${rgb} / .45)`); gr.addColorStop(1, `rgb(${rgb} / 0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      return c;
    }
    function colours() {
      const cs = getComputedStyle(root);
      const a1 = cs.getPropertyValue('--accent').trim(), a2 = cs.getPropertyValue('--accent2').trim();
      const rgb = kind === 'embers' ? a1 : kind === 'dust' ? '255 255 255' : a2;
      sprite = makeSprite(rgb);
      ink = kind === 'rain' ? `rgb(${a2})` : `rgb(${a1})`;
    }
    function spawn(init) {
      const p = { x: R() * W, y: init ? R() * H : 0, r: .6 + R() * 1.6, a: .15 + R() * .5, s: R() * 6.28, rot: R() * 6.28, vr: (R() - .5) * .04 };
      if (kind === 'rain') { p.vy = 4 + R() * 3; p.vx = -.8; p.len = 10 + R() * 14; p.y = init ? p.y : -20; p.a *= .45; }
      else if (kind === 'petals') { p.vy = .35 + R() * .45; p.vx = .2 + R() * .3; p.r = 3 + R() * 3; p.y = init ? p.y : -10; p.a = .55 + R() * .4; }
      else if (kind === 'dust') { p.vy = (R() - .5) * .15; p.vx = (R() - .5) * .15; p.a = .1 + R() * .3; }
      else { p.vy = -(.15 + R() * .35); p.vx = 0; p.y = init ? p.y : H + 10; }
      return p;
    }
    function frame(t) {
      if (!run) return;
      requestAnimationFrame(frame);
      if (document.hidden) { prev = t; return; }
      const k = Math.min(3, prev ? (t - prev) / 16.667 : 1); // same speed at any refresh rate
      prev = t;
      x.clearRect(0, 0, W, H);
      if (kind === 'rain') { x.strokeStyle = ink; x.lineWidth = 1; }
      else if (kind === 'petals') x.fillStyle = ink;
      for (const p of P) {
        p.s += .012 * k; p.x += (p.vx + (kind === 'rain' ? 0 : Math.sin(p.s) * .25)) * k; p.y += p.vy * k; p.rot += p.vr * k;
        if (p.y > H + 30 || p.y < -30 || p.x < -30 || p.x > W + 30) Object.assign(p, spawn(false), kind === 'dust' ? { y: R() * H } : {});
        x.globalAlpha = p.a;
        if (kind === 'rain') {
          x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(p.x + p.vx * 3, p.y + p.len); x.stroke();
        } else if (kind === 'petals') {
          x.setTransform(dpr * Math.cos(p.rot), dpr * Math.sin(p.rot), -dpr * Math.sin(p.rot), dpr * Math.cos(p.rot), p.x * dpr, p.y * dpr);
          x.beginPath(); x.ellipse(0, 0, p.r, p.r * .55, 0, 0, 6.283); x.fill();
        } else {
          const d = p.r * 8; x.drawImage(sprite, p.x - d / 2, p.y - d / 2, d, d);
        }
      }
      x.globalAlpha = 1;
      if (kind === 'petals') x.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    return {
      style(k) {
        if (reduce) return;
        kind = k; if (!W) { size(); addEventListener('resize', () => { size(); colours(); }); }
        colours();
        P = Array.from({ length: N() }, () => spawn(true));
        if (!run) { run = true; requestAnimationFrame(frame); }
      },
    };
  })();

  // ── Routing (SPA, so music never stops between pages) ────────────────
  const mods = {};
  let unmount = null;
  function route() {
    const p = location.pathname;
    const v = guest ? '' : p.startsWith('/admin') ? 'admin' : p === '/dsa' ? 'dsa' : '';
    root.dataset.view = v;
    const nav = $('#navBtn');
    nav.setAttribute('href', v ? '/' : '/admin');
    nav.setAttribute('aria-label', v ? 'Back to today' : 'Settings');
    nav.innerHTML = v
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
    if (v) {
      $('#dash').hidden = true;
      (mods[v] ||= import(v === 'admin' ? ADMIN_JS : DSA_JS)).then((m) => {
        if (root.dataset.view !== v) return; // moved on while it loaded
        unmount && unmount(); unmount = m.mount($('#view'), SHOYO);
      }).catch(() => { mods[v] = null; toast(`Could not load ${v === 'admin' ? 'settings' : 'the DSA tracker'}. Check your connection.`); });
    } else {
      unmount && unmount(); unmount = null;
      $('#dash').hidden = false; render();
    }
  }
  function navigate(path) { if (path !== location.pathname) history.pushState({}, '', path); closeSheet(); route(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-nav]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (a.getAttribute('href').startsWith('/admin') && S.access !== 'admin') return; // full load: the server asks for the password
    e.preventDefault(); navigate(a.getAttribute('href'));
  });
  addEventListener('popstate', route);

  // ── Public surface for the admin module ───────────────────────────────
  const SHOYO = window.SHOYO = {
    get state() { return S; }, api, refresh, toast, openSheet, closeSheet, esc, ICON, dropPages,
    navigate, showMedia, shortDate, weekdaysText, celebrate, cheer, hicon,
    get current() { return curMedia; },
    get synced() { return lastSync; },
    now: () => Date.now() + offset, // the server's clock
    // A habit ticked from another page (the DSA target) shows as kept, even if
    // numbers fetched a moment before the tick arrive after it.
    keep(id, streak) {
      kept.set(id, { day: S.today, streak });
      const h = (S.habits || []).find((x) => x.id === id);
      if (h) Object.assign(h, streak, { doneToday: true });
    },
  };

  // ── Boot ──────────────────────────────────────────────────────────────
  route();
  mark('habits');
  T.cached = stale;
  if (stale && !guest) refresh();
  // Music first: its opening piece is small and usually already on this device.
  import(MUSIC_JS).then((m) => m.init({ wrap: $('#music'), btn: $('#mBtn'), vol: $('#mVol'), skip: $('#mNext'), state: S }))
    .then(() => {
      const a = window.SHOYO_MUSIC?.audio;
      if (!a) return settle('music');
      a.addEventListener('playing', () => { mark('music'); settle('music'); }, { once: true });
    }).catch(() => settle('music'));
  // Report how this visit loaded, once, about 25 s in (or when leaving sooner).
  let sent = false;
  function report() {
    if (sent || guest) return; sent = true;
    const n = performance.getEntriesByType('navigation')[0] || {};
    const fcp = performance.getEntriesByType('paint').find((x) => x.name === 'first-contentful-paint');
    const c = navigator.connection || {};
    const slow = performance.getEntriesByType('resource').filter((r) => r.duration > 800)
      .map((r) => `${r.name.replace(location.origin, '')} ${Math.round(r.duration)}ms ${Math.round((r.transferSize || 0) / 1024)}KB`).slice(0, 8);
    const body = {
      v: root.dataset.v, cached: T.cached, theme: curMedia?.id,
      nav: { type: n.type, ttfb: Math.round(n.responseStart || 0), dom: Math.round(n.domContentLoadedEventEnd || 0), load: Math.round(n.loadEventEnd || 0), kb: Math.round((n.transferSize || 0) / 1024), sw: n.workerStart > 0 },
      fcp: Math.round(fcp?.startTime || 0), habits: T.habits, poster: T.poster, fresh: T.fresh, music: T.music, video: T.video, videoFile: T.videoFile, videoGet: T.videoGet, videoStalls: T.videoStalls || 0,
      net: { type: c.effectiveType, down: c.downlink, rtt: c.rtt, saveData: c.saveData }, screen: `${innerWidth}x${innerHeight}`, slow, errors: T.errors,
    };
    fetch('/api/rum', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  }
  setTimeout(report, 25000);
  addEventListener('pagehide', report);
  showMedia(window.__W || (S.media || []).find((m) => m.status === 'live'), true);
  addEventListener('load', () => {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
    idle(() => {
      // Video waits until the page is fully loaded: the still image is what you see first.
      videoAllowed = !reduce && !saveData;
      // (If the still is not sharp yet, the video starts right after it is.)
      if (curMedia && layers[cur].querySelector('img.ready')) startVideo(layers[cur], curMedia);
    });
    if (!guest && 'serviceWorker' in navigator) {
      // A waiting update asks whether this page is ready for it (see sw.js).
      try {
        const ch = new BroadcastChannel('shoyo-sw');
        ch.onmessage = (e) => { if (e.data === 'ready?') settled.then(() => ch.postMessage('ready')); };
        settled.then(() => ch.postMessage('ready'));
      } catch {}
      settled.then(() => navigator.serviceWorker.register('/sw.js').catch(() => {}));
    }
  });
})();
