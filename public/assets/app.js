/* SHOYO 翔陽 — dashboard, themes, passkeys, routing. No dependencies. */
(() => {
  'use strict';
  const root = document.documentElement;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const ADMIN_JS = '/assets/admin.js';
  const MUSIC_JS = '/assets/music.js';
  let S = window.__B || {};
  let offset = (S.now || Date.now()) - Date.now();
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
  async function api(path, opts = {}) {
    const post = opts.body !== undefined;
    const r = await fetch(path, {
      method: post ? 'POST' : 'GET', credentials: 'same-origin',
      headers: post && !opts.raw ? { 'content-type': 'application/json' } : (opts.headers || {}),
      body: post ? (opts.raw ? opts.body : JSON.stringify(opts.body)) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = r.status; throw e; }
    return data;
  }
  let syncing = null;
  function refresh() {
    syncing = syncing || api('/api/state').then((s) => {
      S = s; offset = s.now - Date.now(); lastSync = Date.now();
      render(); window.SHOYO_MUSIC?.update(s); dispatchEvent(new CustomEvent('shoyo:state'));
    }).catch(() => {}).finally(() => { syncing = null; });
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
  }
  setInterval(tick, 1000);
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
      <button class="open" data-open="${h.id}" aria-label="${esc(h.name)} details"><span class="ico">${esc(h.icon)}</span><span class="nm"><b>${esc(h.name)}</b><small>${esc(sub)}</small></span></button>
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
    $('#lockBtn').hidden = !!S.authed;
    if ($('#dash').hidden) return;
    renderList(); measure(); renderList();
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
    if (root.dataset.view === 'admin' || !$('#scrim').hidden || e.target.closest('input,textarea')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
  });

  // ── Hold to complete (a completed ritual is permanent) ────────────────
  const HOLD = reduce ? 250 : 600;
  let holdTimer = null;
  const habitOf = (li) => (S.habits || []).find((x) => x.id === +li.dataset.id);
  function cancelHold(b) { clearTimeout(holdTimer); holdTimer = null; b && b.classList.remove('holding'); }
  listEl.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.chk'); if (!b) return;
    const li = b.closest('.habit'), h = habitOf(li);
    if (!h) return;
    if (h.doneToday) { li.classList.remove('nudge'); void li.offsetWidth; li.classList.add('nudge'); toast('Kept for today · sealed until midnight'); return; }
    if (!h.requiredToday) { toast(h.started ? 'Rest day — nothing to do today.' : `Begins on ${shortDate(h.startDay)}.`); return; }
    if (!S.authed) { ensureAuth().then((ok) => ok && toast('Device trusted. Hold to complete.')); return; }
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    b.classList.add('holding');
    holdTimer = setTimeout(() => { cancelHold(b); complete(h, li); }, HOLD);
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
    if (!h || h.doneToday || !h.requiredToday) return;
    if (!S.authed) { ensureAuth(); return; }
    complete(h, li);
  });

  async function complete(h, li) {
    if (h._busy) return; h._busy = true;
    const num = li.querySelector('.num');
    li.classList.add('done', 'burst');
    li.querySelector('.chk').setAttribute('aria-checked', 'true');
    num.classList.add('roll');
    navigator.vibrate && navigator.vibrate(14);
    h.doneToday = true; renderTally();
    try {
      const r = await api('/api/checkin', { body: { habitId: h.id } });
      Object.assign(h, r.streak);
      setTimeout(() => { num.classList.remove('roll'); num.innerHTML = `<span><span>${pad(h.current)}</span><span>${pad(h.current + 1)}</span></span>`; li.classList.remove('burst'); }, 900);
      if (r.unlocked?.length) setTimeout(() => celebrate(h, r.unlocked), 850);
      setTimeout(refresh, 1600);
    } catch (e) {
      h.doneToday = false; renderTally();
      li.classList.remove('done', 'burst'); num.classList.remove('roll');
      li.querySelector('.chk').setAttribute('aria-checked', 'false');
      if (e.status === 401) { S.authed = false; render(); ensureAuth(); } else { toast(e.message); refresh(); }
    } finally { h._busy = false; }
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
      <div class="sh-head"><span class="ico">${esc(h.icon)}</span><div><h2>${esc(h.name)}</h2><p>${esc(h.target || weekdaysText(h.weekdays))}</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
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
    celeQueue.push(...list.map((m) => ({ h, m })));
    if (cele.hidden) showNextCele();
  }
  function showNextCele() {
    const it = celeQueue.shift(); if (!it) return;
    $('#celeCard').innerHTML = `<div class="lvl">Level ${it.m.level} unlocked</div><div class="medal" lang="ja">褒</div><h3>${esc(it.m.reward)}</h3><p>${it.m.days} days of ${esc(it.h.name)}, unbroken.</p><button class="btn" id="celeOk">Claim reward</button>`;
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

  // ── Passkeys: trust this device ───────────────────────────────────────
  const b2u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const u2b = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(s + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer; };
  function deviceName() {
    const ua = navigator.userAgent;
    return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'This device';
  }
  async function registerPasskey(setupCode, name) {
    const o = await api('/api/auth/register/begin', { body: { setupCode } });
    const pk = o.publicKey;
    pk.challenge = u2b(pk.challenge); pk.user.id = u2b(pk.user.id);
    pk.excludeCredentials = pk.excludeCredentials.map((c) => ({ ...c, id: u2b(c.id) }));
    const c = await navigator.credentials.create({ publicKey: pk });
    await api('/api/auth/register/finish', { body: { challengeId: o.challengeId, name, credential: {
      id: c.id, type: c.type, response: { clientDataJSON: b2u(c.response.clientDataJSON), attestationObject: b2u(c.response.attestationObject) },
    } } });
  }
  async function loginPasskey() {
    const o = await api('/api/auth/login/begin', { body: {} });
    const pk = o.publicKey; pk.challenge = u2b(pk.challenge);
    const c = await navigator.credentials.get({ publicKey: pk });
    await api('/api/auth/login/finish', { body: { challengeId: o.challengeId, credential: {
      id: c.id, type: c.type, response: {
        clientDataJSON: b2u(c.response.clientDataJSON), authenticatorData: b2u(c.response.authenticatorData),
        signature: b2u(c.response.signature), userHandle: c.response.userHandle ? b2u(c.response.userHandle) : null,
      },
    } } });
  }
  function ensureAuth() {
    if (S.authed) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (done) return; done = true; resolve(ok); };
      const supported = !!window.PublicKeyCredential;
      const el = openSheet(`<div class="auth" style="display:flex;flex-direction:column;gap:14px">
        <span class="seal" lang="ja" aria-hidden="true"><b>翔</b><b>陽</b></span>
        <h2>Trust this device</h2>
        <p>Completing rituals and changing settings needs a passkey — Face ID, fingerprint or your device PIN. No passwords, ever.</p>
        ${!supported ? '<p><b>This browser does not support passkeys.</b></p>' : `
        ${S.hasPasskeys ? '<button class="btn" id="aLogin" autofocus>Unlock with passkey</button><div class="or">FIRST TIME ON THIS DEVICE?</div>' : ''}
        <form id="aReg"><label class="field"><span>Setup code</span><input class="in" name="code" autocomplete="one-time-code" placeholder="From your SHOYO setup" required></label>
        <label class="field"><span>Name this device</span><input class="in" name="name" value="${esc(deviceName())}" maxlength="40"></label>
        <button class="btn ${S.hasPasskeys ? 'ghost' : ''}" type="submit">Create passkey</button></form>`}
        <button class="btn ghost sm" data-close>Not now</button></div>`, { close: () => finish(false) });
      const ok = async () => { S.authed = true; finish(true); closeSheet(); await refresh(); toast('This device is trusted.'); };
      el.querySelector('#aLogin')?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        try { await loginPasskey(); await ok(); } catch (err) { toast(err.name === 'NotAllowedError' ? 'Passkey cancelled.' : err.message); e.target.disabled = false; }
      });
      el.querySelector('#aReg')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target, btn = f.querySelector('button');
        btn.disabled = true;
        try { await registerPasskey(f.code.value.trim(), f.name.value.trim()); await ok(); } catch (err) { toast(err.name === 'NotAllowedError' ? 'Passkey cancelled.' : err.message); btn.disabled = false; }
      });
    });
  }
  $('#lockBtn').addEventListener('click', () => ensureAuth());

  // ── Wallpapers & themes ───────────────────────────────────────────────
  const layers = [$('#L0'), $('#L1')];
  let cur = 0, curMedia = null, videoAllowed = false;
  const hex2rgb = (h) => { h = h.replace('#', ''); return `${parseInt(h.slice(0, 2), 16)} ${parseInt(h.slice(2, 4), 16)} ${parseInt(h.slice(4, 6), 16)}`; };
  const portrait = () => innerWidth / innerHeight < 0.8;
  function applyPalette(m) {
    const p = m.palette;
    root.dataset.mode = p.mode;
    root.style.setProperty('--accent', hex2rgb(p.accent));
    root.style.setProperty('--accent2', hex2rgb(p.accent2));
    root.style.setProperty('--tint', hex2rgb(p.tint));
    $('meta[name=theme-color]').content = p.mode === 'light' ? '#f6f2ec' : p.tint;
    $('#themeName').innerHTML = `${m.kanji ? `<b lang="ja">${esc(m.kanji)}</b>` : ''}<span>${esc(m.title)}</span>`;
    FX.style(m.particles || (p.mode === 'light' ? 'petals' : 'motes'));
  }
  function startVideo(layer, m) {
    layer.querySelector('video')?.remove();
    if (m.kind !== 'video' || !videoAllowed) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.disablePictureInPicture = true;
    v.preload = 'auto';
    v.src = m.base + (portrait() ? 'm.mp4' : 'd.mp4');
    v.addEventListener('playing', () => v.classList.add('ready'), { once: true });
    layer.appendChild(v);
    v.play().catch(() => {});
  }
  function showMedia(m, instant) {
    if (!m) return;
    curMedia = m;
    const layer = instant ? layers[cur] : layers[1 - cur];
    const img = layer.querySelector('img');
    const p = portrait();
    layer.style.setProperty('--fp', p ? `50% ${m.fy * 100}%` : `${m.fx * 100}% ${m.fy * 100}%`);
    layer.classList.toggle('drift', m.kind !== 'video' && !reduce);
    if (m.lqip && instant) $('#stage').style.backgroundImage = `url("${m.lqip}")`;
    const src = m.base + (p ? 'm.webp' : 'd.webp');
    const go = () => {
      if (!instant) { layer.classList.add('on'); layers[cur].classList.remove('on'); const old = layers[cur]; cur = 1 - cur; setTimeout(() => old.querySelector('video')?.remove(), 1800); }
      applyPalette(m); startVideo(layer, m);
    };
    if (img.getAttribute('src') === src) return go();
    img.src = src;
    if (instant) go(); else img.decode().then(go, go);
  }
  function nextFromBag() {
    const live = (S.media || []).filter((m) => m.status === 'live');
    if (!live.length) return null;
    let bag = [];
    try { bag = JSON.parse(localStorage.getItem('shoyo.bag') || '[]'); } catch {}
    bag = bag.filter((id) => live.some((m) => m.id === id) && id !== curMedia?.id);
    if (!bag.length) { bag = live.map((m) => m.id).filter((id) => id !== curMedia?.id).sort(() => Math.random() - .5); }
    const id = bag.shift() || live[0].id;
    try { localStorage.setItem('shoyo.bag', JSON.stringify(bag)); localStorage.setItem('shoyo.last', id); } catch {}
    return live.find((m) => m.id === id);
  }
  $('#shuffle').addEventListener('click', () => { const m = nextFromBag(); if (m && m.id !== curMedia?.id) showMedia(m, false); });
  document.addEventListener('visibilitychange', () => {
    const v = layers[cur].querySelector('video'); if (!v) return;
    document.hidden ? v.pause() : v.play().catch(() => {});
  });

  // ── Ambient particles, per theme ──────────────────────────────────────
  const FX = (() => {
    const cv = $('#fx'), x = cv.getContext('2d');
    let W = 0, H = 0, P = [], kind = 'motes', last = 0, run = false;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const size = () => { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0); };
    const N = () => Math.round(Math.min(46, (W * H) / 34000) * (kind === 'petals' ? .5 : kind === 'rain' ? 1.3 : 1));
    const R = Math.random;
    function spawn(init) {
      const p = { x: R() * W, y: init ? R() * H : 0, r: .6 + R() * 1.6, a: .15 + R() * .5, s: R() * 6.28, rot: R() * 6.28, vr: (R() - .5) * .04 };
      if (kind === 'rain') { p.vy = 4 + R() * 3; p.vx = -.8; p.len = 10 + R() * 14; p.y = init ? p.y : -20; }
      else if (kind === 'petals') { p.vy = .35 + R() * .45; p.vx = .2 + R() * .3; p.r = 3 + R() * 3; p.y = init ? p.y : -10; p.a = .55 + R() * .4; }
      else if (kind === 'dust') { p.vy = (R() - .5) * .15; p.vx = (R() - .5) * .15; p.a = .1 + R() * .3; }
      else { p.vy = -(.15 + R() * .35); p.vx = 0; p.y = init ? p.y : H + 10; }
      return p;
    }
    function frame(t) {
      if (!run) return;
      requestAnimationFrame(frame);
      if (document.hidden || t - last < 33) return;
      last = t; x.clearRect(0, 0, W, H);
      const cs = getComputedStyle(root);
      const a1 = cs.getPropertyValue('--accent').trim(), a2 = cs.getPropertyValue('--accent2').trim();
      for (const p of P) {
        p.s += .012; p.x += p.vx + (kind === 'rain' ? 0 : Math.sin(p.s) * .25); p.y += p.vy; p.rot += p.vr;
        if (p.y > H + 30 || p.y < -30 || p.x < -30 || p.x > W + 30) Object.assign(p, spawn(false), kind === 'dust' ? { y: R() * H } : {});
        if (kind === 'rain') {
          x.strokeStyle = `rgb(${a2} / ${p.a * .45})`; x.lineWidth = 1; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(p.x + p.vx * 3, p.y + p.len); x.stroke();
        } else if (kind === 'petals') {
          x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = `rgb(${a1} / ${p.a})`;
          x.beginPath(); x.ellipse(0, 0, p.r, p.r * .55, 0, 0, 6.283); x.fill(); x.restore();
        } else {
          const c = kind === 'embers' ? a1 : kind === 'dust' ? '255 255 255' : a2;
          const g = x.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
          g.addColorStop(0, `rgb(${c} / ${p.a})`); g.addColorStop(1, `rgb(${c} / 0)`);
          x.fillStyle = g; x.beginPath(); x.arc(p.x, p.y, p.r * 4, 0, 6.283); x.fill();
        }
      }
    }
    return {
      style(k) {
        if (reduce) return;
        kind = k; if (!W) { size(); addEventListener('resize', size); }
        P = Array.from({ length: N() }, () => spawn(true));
        if (!run) { run = true; requestAnimationFrame(frame); }
      },
    };
  })();

  // ── Routing (SPA, so music never stops between pages) ────────────────
  let adminMod = null, unmount = null;
  function route() {
    const admin = location.pathname.startsWith('/admin');
    root.dataset.view = admin ? 'admin' : '';
    const nav = $('#navBtn');
    nav.setAttribute('href', admin ? '/' : '/admin');
    nav.setAttribute('aria-label', admin ? 'Back to today' : 'Settings');
    nav.innerHTML = admin
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
    if (admin) {
      $('#dash').hidden = true;
      (adminMod ||= import(ADMIN_JS)).then((m) => { unmount && unmount(); unmount = m.mount($('#view'), SHOYO); })
        .catch(() => toast('Could not load settings. Check your connection.'));
    } else {
      unmount && unmount(); unmount = null;
      $('#dash').hidden = false; render();
    }
  }
  function navigate(path) { if (path !== location.pathname) history.pushState({}, '', path); closeSheet(); route(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-nav]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); navigate(a.getAttribute('href'));
  });
  addEventListener('popstate', route);

  // ── Public surface for the admin module ───────────────────────────────
  const SHOYO = window.SHOYO = {
    get state() { return S; }, api, refresh, toast, openSheet, closeSheet, ensureAuth, esc, ICON,
    registerPasskey, deviceName, navigate, showMedia, shortDate, weekdaysText,
    get current() { return curMedia; },
  };

  // ── Boot ──────────────────────────────────────────────────────────────
  route();
  showMedia(window.__W || (S.media || []).find((m) => m.status === 'live'), true);
  addEventListener('load', () => {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
    idle(() => {
      // Video waits until the page is fully loaded: the still image is what you see first.
      videoAllowed = !reduce && !saveData;
      if (curMedia) startVideo(layers[cur], curMedia);
      import(MUSIC_JS).then((m) => m.init({ wrap: $('#music'), btn: $('#mBtn'), vol: $('#mVol'), skip: $('#mNext'), state: S })).catch(() => {});
    });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
})();
