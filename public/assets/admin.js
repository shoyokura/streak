// SHOYO 設定 — admin. Loaded only on /admin. Everything fits one screen:
// long lists page instead of scrolling.
const TABS = [
  { id: 'habits', ja: '習慣', en: 'Habits' },
  { id: 'rewards', ja: '褒美', en: 'Rewards' },
  { id: 'themes', ja: '主題', en: 'Themes' },
  { id: 'music', ja: '音楽', en: 'Music' },
  { id: 'events', ja: '期日', en: 'Events' },
  { id: 'share', ja: '共有', en: 'Share' },
];
// Quick picks for a new habit's icon (the full set opens with "More").
const QUICK = ['code', 'book', 'dumbbell', 'lotus', 'run', 'mic', 'keyboard', 'pen', 'water', 'salad', 'moon', 'sunrise', 'brain', 'study', 'languages', 'music', 'phone', 'wallet'];
const HI = () => window.HICONS;
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAYN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,video/mp4,video/quicktime,video/webm';
const ACCEPT_AUDIO = 'audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/opus,audio/flac,audio/x-flac,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac';
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
const MAX = 80 * 1024 * 1024;
const fmtDur = (s) => {
  s = Math.round(s || 0);
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
// One upload over XHR (fetch can't report upload progress).
function sendFile(f, headers, onPct) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/admin/media');
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct((e.loaded / e.total) * 100); };
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {} x.status < 300 ? res(d) : rej(new Error(d.error || `Upload failed (${x.status})`)); };
    x.onerror = () => rej(new Error('Network error during upload'));
    x.send(f);
  });
}

export function mount(view, A) {
  const { esc, ICON } = A;
  const S = () => A.state;
  const el = document.createElement('section');
  el.className = 'admin';
  view.appendChild(el);
  let tab = sessionStorage.getItem('shoyo.tab') || 'habits';
  if (!TABS.some((t) => t.id === tab)) tab = 'habits';
  let side = 0; // which column on narrow screens
  const pages = {};
  const narrow = () => innerWidth < 720;
  const form = { icon: '', picked: false, name: '', target: '', start: S().today, mask: 127, ms: [{ days: '', reward: '' }] };
  let rewardHabit = null;
  let formStep = 0; // short screens show the new-habit form in two steps

  el.innerHTML = `<div class="ahead"><a class="back" href="/" data-nav aria-label="Back to today">${ICON.l}</a>
    <h1><i lang="ja">設定</i>Settings</h1>
    <div class="tabs glass" role="tablist">${TABS.map((t) => `<button role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}"><i lang="ja">${t.ja}</i><span>${t.en}</span></button>`).join('')}</div></div>
    <div class="panel glass" id="panel"></div>`;
  const panel = el.querySelector('#panel');
  el.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    tab = b.dataset.tab; side = 0; sessionStorage.setItem('shoyo.tab', tab);
    el.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    draw();
  });

  // ── helpers ───────────────────────────────────────────────────────────
  const sideToggle = (a, b) => narrow() ? `<div class="seg" style="align-self:center">${[a, b].map((l, i) => `<button data-side="${i}" aria-pressed="${side === i}">${l}</button>`).join('')}</div>` : '';
  panel.addEventListener('click', (e) => { const b = e.target.closest('[data-side]'); if (b) { side = +b.dataset.side; draw(); } });
  const showCol = (i) => !narrow() || side === i;
  // Lay out a list that pages instead of scrolling.
  function paged(key, ul, items, render, rowH = 56) {
    const per = Math.max(1, Math.floor((ul.clientHeight || 300) / rowH) - 1);
    const n = Math.max(1, Math.ceil(items.length / per));
    let p = Math.min(pages[key] || 0, n - 1);
    const paint = () => {
      ul.innerHTML = items.length ? items.slice(p * per, p * per + per).map(render).join('') : '<li class="hint">Nothing here yet.</li>';
      const pg = ul.nextElementSibling;
      if (pg && pg.classList.contains('mini-pager')) pg.remove();
      if (n > 1) ul.insertAdjacentHTML('afterend', `<div class="mini-pager"><button data-pg="-1" ${p === 0 ? 'disabled' : ''} aria-label="Previous">${ICON.l}</button><span>${p + 1} / ${n}</span><button data-pg="1" ${p >= n - 1 ? 'disabled' : ''} aria-label="Next">${ICON.r}</button></div>`);
      ul.nextElementSibling?.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) { p += +b.dataset.pg; pages[key] = p; paint(); } });
    };
    paint();
  }
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { A.toast(e.message); } finally { btn.disabled = false; } };

  function draw() {
    ({ habits, rewards, themes, music, events, share })[tab]();
  }

  // ── 習慣 Habits ───────────────────────────────────────────────────────
  function habits() {
    const maxMs = innerHeight < 780 ? 2 : 3;
    panel.innerHTML = `${sideToggle('New', 'Your habits')}
      ${showCol(0) ? `<form class="col" id="hf" autocomplete="off">
        <h2><i lang="ja">新</i>New habit</h2>
        <div class="step" data-step="0"><div class="row"><div class="field"><span>Icon</span><button type="button" class="in icon-in" id="icoAll" aria-label="${form.icon ? `Icon: ${esc(HI().label(form.icon))}. Choose another` : 'Choose an icon'}">${form.icon ? HI().svg(form.icon) : '<i></i>'}</button></div>
          <label class="field grow"><span>Name</span><input class="in" name="name" maxlength="40" value="${esc(form.name)}" placeholder="e.g. DSA"></label></div>
        <div class="emojis">${QUICK.slice(0, narrow() ? 7 : 17).map((k) => `<button type="button" data-hi="${k}" aria-pressed="${k === form.icon}" aria-label="${esc(HI().label(k))}" title="${esc(HI().label(k))}">${HI().svg(k)}</button>`).join('')}<button type="button" class="more" id="icoMore" aria-label="More icons" title="More icons">···</button></div>
        <label class="field"><span>Daily target</span><input class="in" name="target" maxlength="80" value="${esc(form.target)}" placeholder="e.g. 2 problems, no hints"></label></div>
        <div class="step" data-step="1"><div class="row"><label class="field"><span>Starts</span><input class="in" type="date" name="start" min="${S().today}" value="${form.start}" required></label>
          <div class="field grow"><span>Required days</span><div class="days">${DAYS.map((d, i) => `<button type="button" data-day="${i}" aria-pressed="${!!(form.mask >> i & 1)}" aria-label="${DAYN[i]}">${d}</button>`).join('')}</div></div></div>
        <div class="field"><span>Reward levels (optional)</span><div class="ms-rows">${form.ms.map((m, i) => `<div class="ms-row"><input class="in" type="number" min="1" max="3650" inputmode="numeric" data-ms="${i}" data-k="days" value="${esc(m.days)}" placeholder="Days"><input class="in" data-ms="${i}" data-k="reward" maxlength="80" value="${esc(m.reward)}" placeholder="Reward, e.g. Favourite meal"><button type="button" data-rm="${i}" aria-label="Remove level">${ICON.x}</button></div>`).join('')}</div>
          ${form.ms.length < maxMs ? '<button type="button" class="add-link" id="addMs">+ Add a level</button>' : '<span class="hint">More levels can be added later in Rewards.</span>'}</div></div>
        <div class="row step-nav" style="margin-top:auto"><button type="button" class="btn ghost" id="stepBack">Back</button><button type="button" class="btn grow" id="stepNext">Next</button><button class="btn grow" type="submit" id="create">Create habit…</button></div>
      </form>` : ''}
      ${showCol(1) ? `<div class="col"><h2><i lang="ja">習慣</i>Your habits</h2>
        <p class="hint">Habits are permanent: they can't be edited or deleted, and streaks can't be changed by hand.</p>
        <ul class="list-a" id="hl"></ul></div>` : ''}`;
    const f = panel.querySelector('#hf');
    if (f) {
      // Too short to show everything at once? Show it in two steps instead of scrolling.
      const fits = f.scrollHeight <= f.clientHeight + 1;
      f.classList.toggle('split', !fits);
      if (fits) formStep = 0;
      f.dataset.at = formStep;
      f.querySelector('#stepNext').onclick = () => {
        if (!form.name.trim()) return A.toast('Give the habit a name.');
        if (!form.icon) return A.toast('Pick an icon.');
        formStep = 1; f.dataset.at = 1;
      };
      f.querySelector('#stepBack').onclick = () => { formStep = 0; f.dataset.at = 0; };
      const sync = () => {
        form.name = f.name.value; form.target = f.target.value; form.start = f.start.value;
        // Until you pick one yourself, the icon follows the name ("Reading" → book).
        const g = !form.picked && HI().guess(form.name);
        if (g && g !== form.icon) { form.icon = g; showIcon(); }
      };
      const showIcon = () => {
        const b = f.querySelector('#icoAll');
        b.innerHTML = form.icon ? HI().svg(form.icon) : '<i></i>';
        b.setAttribute('aria-label', form.icon ? `Icon: ${HI().label(form.icon)}. Choose another` : 'Choose an icon');
        f.querySelectorAll('[data-hi]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.hi === form.icon)));
      };
      const pick = (k) => { form.icon = k; form.picked = true; showIcon(); };
      f.addEventListener('input', (e) => {
        const t = e.target;
        if (t.dataset.ms !== undefined) form.ms[+t.dataset.ms][t.dataset.k] = t.value; else sync();
      });
      f.addEventListener('click', (e) => {
        const hi = e.target.closest('[data-hi]'), d = e.target.closest('[data-day]'), rm = e.target.closest('[data-rm]');
        if (hi) pick(hi.dataset.hi);
        if (e.target.closest('#icoAll, #icoMore')) iconSheet(form.icon, 'Icon for the new habit', pick);
        if (d) { const bit = 1 << +d.dataset.day; if ((form.mask ^ bit) === 0) return A.toast('Keep at least one day.'); form.mask ^= bit; d.setAttribute('aria-pressed', String(!!(form.mask & bit))); }
        if (rm) { form.ms.splice(+rm.dataset.rm, 1); if (!form.ms.length) form.ms.push({ days: '', reward: '' }); habits(); }
        if (e.target.id === 'addMs') { form.ms.push({ days: '', reward: '' }); habits(); }
      });
      f.addEventListener('submit', (e) => { e.preventDefault(); sync(); confirmHabit(); });
    }
    const hl = panel.querySelector('#hl');
    if (hl) {
      hl.onclick = (e) => {
        const b = e.target.closest('[data-hico]'); if (!b) return;
        const h = S().habits.find((x) => x.id === +b.dataset.hico); if (!h) return;
        iconSheet(HI().key(h), `Icon for ${h.name}`, async (k) => {
          try { await A.api(`/api/admin/habits/${h.id}/icon`, { body: { icon: k } }); await A.refresh(); A.toast('Icon changed.'); }
          catch (err) { A.toast(err.message); }
        });
      };
    }
    if (hl) paged('habits', hl, S().habits, (h) => `<li><button type="button" class="ico" data-hico="${h.id}" aria-label="Change the icon for ${esc(h.name)}" title="Change icon">${A.hicon(h)}</button><span class="t"><b>${esc(h.name)}</b><small>${esc(A.weekdaysText(h.weekdays))} · since ${A.shortDate(h.startDay)}</small></span><span class="r">${h.current}<small style="font-size:11px;color:var(--faint)"> / best ${h.longest}</small></span></li>`);
  }

  function confirmHabit() {
    const ms = form.ms.filter((m) => m.days || m.reward).map((m) => ({ days: +m.days, reward: m.reward.trim() }));
    if (!form.name.trim()) return A.toast('Give the habit a name.');
    if (!form.icon) return A.toast('Pick an icon.');
    if (ms.some((m) => !(m.days >= 1) || !m.reward)) return A.toast('Each level needs days and a reward.');
    ms.sort((a, b) => a.days - b.days);
    const sh = A.openSheet(`<div class="sh-head"><h2>Create permanently?</h2><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="confirm-sum"><span class="ico" style="width:48px;height:48px">${HI().svg(form.icon)}</span><div><b style="font-size:17px">${esc(form.name)}</b>
        <p class="hint">${esc(form.target || '—')}<br>${esc(A.weekdaysText(form.mask))} · starts ${A.shortDate(form.start)}</p></div></div>
      ${ms.length ? `<ol class="ladder">${ms.map((m, i) => `<li><span class="dot"></span><span><span class="lv">LEVEL ${i + 1} · ${m.days} DAYS</span>${esc(m.reward)}</span><span></span></li>`).join('')}</ol>` : ''}
      <p class="warn"><b>This cannot be undone.</b> Once created, a habit can never be edited or deleted. Every check-in is kept forever, and its streak can only grow by keeping it.</p>
      <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn" id="go">Create habit</button></div>`);
    sh.querySelector('#go').onclick = (e) => busy(e.target, async () => {
      await A.api('/api/admin/habits', { body: { name: form.name, icon: form.icon, target: form.target, startDay: form.start, weekdays: form.mask, milestones: ms, confirm: 'PERMANENT' } });
      Object.assign(form, { icon: '', picked: false, name: '', target: '', start: S().today, mask: 127, ms: [{ days: '', reward: '' }] });
      formStep = 0;
      A.closeSheet(); await A.refresh(); A.toast('Habit created. 始め — begin.');
    });
  }

  // The full set of icons, in a sheet.
  function iconSheet(current, title, onPick) {
    const sh = A.openSheet(`<div class="sh-head"><h2>${esc(title)}</h2><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="icon-grid">${HI().list.map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === current}" aria-label="${esc(HI().label(k))}" title="${esc(HI().label(k))}">${HI().svg(k)}<small>${esc(HI().label(k))}</small></button>`).join('')}</div>`);
    sh.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      A.closeSheet(); onPick(b.dataset.k);
    });
  }

  // ── 褒美 Rewards ──────────────────────────────────────────────────────
  function rewards() {
    const hs = S().habits;
    if (!hs.length) { panel.innerHTML = '<div class="col" style="justify-content:center;text-align:center"><p class="hint">Create a habit first — rewards belong to habits.</p></div>'; return; }
    const h = hs.find((x) => x.id === rewardHabit) || hs[0];
    rewardHabit = h.id;
    const history = hs.flatMap((x) => x.milestones.filter((m) => m.unlocked).map((m) => ({ ...m, h: x, level: x.milestones.indexOf(m) + 1 })))
      .sort((a, b) => (b.unlocked > a.unlocked ? 1 : b.unlocked < a.unlocked ? -1 : b.days - a.days));
    panel.innerHTML = `${sideToggle('Levels', 'History')}
      ${showCol(0) ? `<div class="col"><h2><i lang="ja">褒美</i>Reward levels</h2>
        ${hs.length > 6 ? `<select class="in" id="hsel">${hs.map((x) => `<option value="${x.id}" ${x.id === h.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`
          : `<div class="chips">${hs.map((x) => `<button class="chip" data-h="${x.id}" aria-pressed="${x.id === h.id}">${A.hicon(x)} ${esc(x.name)}</button>`).join('')}</div>`}
        <ul class="list-a" id="ml"></ul>
        <form class="row" id="mf"><label class="field" style="width:96px"><span>Days</span><input class="in" name="days" type="number" inputmode="numeric" min="${h.current + 1}" max="3650" placeholder="${h.current + 1}+" required></label>
          <label class="field grow"><span>Reward</span><input class="in" name="reward" maxlength="80" placeholder="e.g. Watch a movie" required></label>
          <button class="btn" type="submit">Add</button></form>
        <p class="hint">Current streak: ${h.current}. New levels must need more than ${h.current} days. Levels are permanent and each unlocks once.</p></div>` : ''}
      ${showCol(1) ? `<div class="col"><h2><i lang="ja">記録</i>Unlocked rewards</h2><ul class="list-a" id="ul"></ul></div>` : ''}`;
    panel.querySelector('.chips')?.addEventListener('click', (e) => { const b = e.target.closest('[data-h]'); if (b) { rewardHabit = +b.dataset.h; pages.ms = 0; rewards(); } });
    panel.querySelector('#hsel')?.addEventListener('change', (e) => { rewardHabit = +e.target.value; pages.ms = 0; rewards(); });
    const ml = panel.querySelector('#ml');
    if (ml) paged('ms', ml, h.milestones, (m) => `<li><span class="ico" style="font-family:var(--serif);font-size:14px">${h.milestones.indexOf(m) + 1}</span><span class="t"><b>${esc(m.reward)}</b><small>${m.days} days</small></span><span class="r" style="font-size:12.5px;color:${m.unlocked ? 'rgb(var(--accent))' : 'var(--faint)'}">${m.unlocked ? 'Unlocked ' + A.shortDate(m.unlocked) : m.days - h.current + ' to go'}</span></li>`);
    panel.querySelector('#mf')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target;
      busy(f.querySelector('button'), async () => {
        await A.api('/api/admin/milestones', { body: { habitId: h.id, days: +f.days.value, reward: f.reward.value } });
        await A.refresh(); A.toast('Level added.');
      });
    });
    const ul = panel.querySelector('#ul');
    if (ul) paged('hist', ul, history, (m) => `<li><span class="ico">${A.hicon(m.h)}</span><span class="t"><b>${esc(m.reward)}</b><small>Level ${m.level} · ${esc(m.h.name)} · ${m.days} days</small></span><span class="r" style="font-size:12.5px">${A.shortDate(m.unlocked)}</span></li>`);
  }

  // ── 主題 Themes & wallpapers ──────────────────────────────────────────
  function themes() {
    const st = S(), media = st.media;
    const cols = narrow() ? 2 : 4;
    const rows = narrow() ? (innerHeight < 700 ? 2 : 3) : 2;
    const per = cols * rows - 1;
    const n = Math.max(1, Math.ceil(media.length / per));
    let p = Math.min(pages.themes || 0, n - 1);
    const active = st.settings.themeMode === 'fixed' ? st.settings.themeId : null;
    panel.innerHTML = `<div class="col">
      <div class="row" style="align-items:center;flex-wrap:wrap"><h2 style="margin-right:auto"><i lang="ja">主題</i>Themes</h2>
        <div class="seg"><button data-mode="random" aria-pressed="${!active}">Random each visit</button><button data-mode="fixed" aria-pressed="${!!active}">Fixed</button></div></div>
      <div class="themes" style="--cols:${cols}" id="tg">
        <label class="tcard drop" id="drop" tabindex="0"><b lang="ja">壁紙</b><span>Drop images or videos<br><small class="hint">JPG · PNG · WebP · AVIF · MP4 · MOV</small></span><input type="file" id="file" accept="${ACCEPT}" multiple hidden></label>
        ${media.slice(p * per, p * per + per).map((m) => card(m, active)).join('')}
      </div>
      ${n > 1 ? `<div class="mini-pager"><button data-tp="-1" ${p === 0 ? 'disabled' : ''} aria-label="Previous">${ICON.l}</button><span>${p + 1} / ${n}</span><button data-tp="1" ${p >= n - 1 ? 'disabled' : ''} aria-label="Next">${ICON.r}</button></div>` : ''}
      <p class="hint">${active ? 'Fixed: every visit uses the selected theme.' : 'Random: a new theme each visit, none repeating until all have shown.'} Tap a theme for options.</p></div>`;
    panel.querySelectorAll('[data-tp]').forEach((b) => b.onclick = () => { pages.themes = p + +b.dataset.tp; themes(); });
    panel.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => {
      if (b.dataset.mode === 'random') return saveMode('random', '');
      const cur = A.current; if (cur) saveMode('fixed', cur.id);
    });
    const drop = panel.querySelector('#drop'), file = panel.querySelector('#file');
    drop.onclick = (e) => { if (e.target !== file) { e.preventDefault(); file.click(); } };
    drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
    file.onchange = () => { if (file.files.length) uploadSheet([...file.files]); file.value = ''; };
    for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
    for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); const fs = [...e.dataTransfer.files]; if (fs.length) uploadSheet(fs); });
    panel.querySelector('#tg').addEventListener('click', (e) => { const c = e.target.closest('[data-m]'); if (c) mediaSheet(media.find((m) => m.id === c.dataset.m)); });
    if (!narrow()) {
      panel.querySelectorAll('.tcard[data-v]').forEach((c) => {
        c.addEventListener('mouseenter', () => { if (c.querySelector('video')) return; c.insertAdjacentHTML('afterbegin', `<video muted loop playsinline autoplay src="${c.dataset.v}"></video>`); });
        c.addEventListener('mouseleave', () => c.querySelector('video')?.remove());
      });
    }
  }
  function card(m, active) {
    const live = m.status === 'live';
    const badge = m.id === active ? '<span class="badge on">Fixed</span>' : m.id === A.current?.id ? '<span class="badge">Showing</span>'
      : m.status === 'processing' || m.status === 'built' ? '<span class="badge">Processing…</span>' : m.status === 'failed' ? '<span class="badge" style="background:#8a2b2b">Failed</span>' : '';
    const p = m.palette;
    return `<button class="tcard ${m.id === active ? 'sel' : ''}" data-m="${m.id}" ${live && m.kind === 'video' ? `data-v="${m.base}d.mp4"` : ''} style="${m.lqip ? `background-image:url('${m.lqip}')` : ''}" aria-label="${esc(m.title)}">
      ${live ? `<img src="${m.base}d.webp" alt="" loading="lazy" decoding="async">` : ''}${badge}
      <span class="sw"><i style="background:${p.accent}"></i><i style="background:${p.accent2}"></i><i style="background:${p.tint}"></i></span>
      <span class="cap">${m.kanji ? `<b lang="ja">${esc(m.kanji)}</b>` : ''}<span>${esc(m.title)}<small>${m.kind === 'video' ? `Video · ${Math.round(m.dur)}s loop` : 'Image'}${m.palette.mode === 'light' ? ' · light' : ''}</small></span></span></button>`;
  }
  async function saveMode(mode, id) {
    try { await A.api('/api/admin/settings', { body: { themeMode: mode, themeId: id } }); await A.refresh(); A.toast(mode === 'fixed' ? 'Theme fixed.' : 'Random themes on.'); }
    catch (e) { A.toast(e.message); }
  }
  function mediaSheet(m) {
    if (!m) return;
    const live = m.status === 'live';
    const sh = A.openSheet(`<div class="sh-head"><div><h2>${m.kanji ? `<span lang="ja" style="font-family:var(--brush);color:rgb(var(--accent));margin-right:8px">${esc(m.kanji)}</span>` : ''}${esc(m.title)}</h2>
        <p>${m.kind === 'video' ? 'Video loop' : 'Image'} · ${m.status === 'live' ? 'live' : m.status === 'failed' ? 'failed: ' + esc(m.error || '') : 'processing — usually live in 2–3 minutes'}</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      ${live ? `<div class="focal" id="fp" title="Tap to set the focal point for phones">${m.kind === 'video' ? `<video muted loop playsinline autoplay src="${m.base}d.mp4" poster="${m.base}d.webp"></video>` : `<img src="${m.base}d.webp" alt="">`}<span class="crop"></span><span class="pt"></span></div>
        <p class="hint">Tap the preview to choose the focal point — phones crop around it.</p>` : ''}
      <div class="actions" style="flex-wrap:wrap">
        <button class="btn danger sm" id="rm">Remove</button><span style="flex:1"></span>
        ${live ? '<button class="btn ghost sm" id="show">Show now</button><button class="btn sm" id="fix">Use as fixed theme</button>' : ''}
      </div>`, { wide: true });
    const fp = sh.querySelector('#fp');
    if (fp) {
      let fx = m.fx, fy = m.fy;
      const place = () => {
        fp.querySelector('.pt').style.cssText = `left:${fx * 100}%;top:${fy * 100}%`;
        const w = (9 / 16) * (3 / 4) * 100; // 3:4 phone crop of a 16:9 frame
        fp.querySelector('.crop').style.cssText = `width:${w}%;left:${fx * (100 - w)}%`;
      };
      place();
      fp.addEventListener('pointerdown', async (e) => {
        const r = fp.getBoundingClientRect();
        fx = +Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)).toFixed(3);
        fy = +Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)).toFixed(3);
        place();
        try { await A.api(`/api/admin/media/${m.id}`, { body: { fx, fy } }); m.fx = fx; m.fy = fy; A.toast('Focal point saved.'); } catch (err) { A.toast(err.message); }
      });
    }
    sh.querySelector('#show')?.addEventListener('click', () => { A.showMedia(m, false); A.closeSheet(); });
    sh.querySelector('#fix')?.addEventListener('click', () => { A.showMedia(m, false); A.closeSheet(); saveMode('fixed', m.id); });
    sh.querySelector('#rm').onclick = (e) => {
      if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again to remove'; return; }
      busy(e.target, async () => { await A.api(`/api/admin/media/${m.id}/remove`, { body: {} }); A.closeSheet(); await A.refresh(); A.toast('Wallpaper removed.'); });
    };
  }

  // Upload: preview each file, set its title and focal point, then send.
  function uploadSheet(files) {
    const items = [];
    for (const f of files) {
      if (!ACCEPT.split(',').includes(f.type) && !/\.(avif|mov|webm)$/i.test(f.name)) { A.toast(`${f.name}: unsupported type`); continue; }
      if (f.size > MAX) { A.toast(`${f.name}: larger than 80 MB`); continue; }
      items.push({ f, url: URL.createObjectURL(f), video: f.type.startsWith('video') || /\.(mov|webm|mp4)$/i.test(f.name), title: f.name.replace(/\.[^.]+$/, '').replace(/[-_.]+/g, ' ').replace(/\d{3,}x\d{3,}/, '').trim().slice(0, 40), fx: 0.5, fy: 0.5, pct: 0 });
    }
    if (!items.length) return;
    let i = 0, sending = false;
    const sh = A.openSheet('', { wide: true, close: () => items.forEach((x) => URL.revokeObjectURL(x.url)) });
    const paint = () => {
      const it = items[i];
      sh.innerHTML = `<div class="sh-head"><div><h2>Upload ${items.length > 1 ? `${i + 1} of ${items.length}` : 'wallpaper'}</h2><p>${esc(it.f.name)} · ${(it.f.size / 1048576).toFixed(1)} MB</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
        <div class="focal" id="fp">${it.video ? `<video muted loop playsinline autoplay src="${it.url}"></video>` : `<img src="${it.url}" alt="">`}<span class="crop"></span><span class="pt"></span></div>
        <p class="hint">Tap the preview to set the focal point for phones. Large files are compressed automatically after upload.</p>
        <label class="field"><span>Title</span><input class="in" id="tt" maxlength="40" value="${esc(it.title)}"></label>
        ${items.length > 1 ? `<div class="mini-pager"><button data-q="-1" ${i === 0 ? 'disabled' : ''} aria-label="Previous">${ICON.l}</button><span>${i + 1} / ${items.length}</span><button data-q="1" ${i >= items.length - 1 ? 'disabled' : ''} aria-label="Next">${ICON.r}</button></div>` : ''}
        <div class="progress"><i style="width:${Math.round(items.reduce((a, x) => a + x.pct, 0) / items.length)}%"></i></div>
        <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn" id="send" ${sending ? 'disabled' : ''}>Upload ${items.length > 1 ? 'all ' + items.length : ''}</button></div>`;
      const fp = sh.querySelector('#fp');
      const place = () => {
        fp.querySelector('.pt').style.cssText = `left:${it.fx * 100}%;top:${it.fy * 100}%`;
        const w = (9 / 16) * (3 / 4) * 100;
        fp.querySelector('.crop').style.cssText = `width:${w}%;left:${it.fx * (100 - w)}%`;
      };
      place();
      fp.onpointerdown = (e) => { const r = fp.getBoundingClientRect(); it.fx = +((e.clientX - r.left) / r.width).toFixed(3); it.fy = +((e.clientY - r.top) / r.height).toFixed(3); place(); };
      sh.querySelector('#tt').oninput = (e) => { it.title = e.target.value; };
      sh.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { i += +b.dataset.q; paint(); });
      sh.querySelector('#send').onclick = send;
    };
    const bar = () => { const b = sh.querySelector('.progress i'); if (b) b.style.width = Math.round(items.reduce((a, x) => a + x.pct, 0) / items.length) + '%'; };
    async function send() {
      sending = true; sh.querySelector('#send').disabled = true;
      let ok = 0;
      for (const it of items) {
        try {
          await sendFile(it.f, { 'x-title': encodeURIComponent(it.title || 'Untitled'), 'x-fx': String(it.fx), 'x-fy': String(it.fy) },
            (pct) => { it.pct = pct; bar(); });
          it.pct = 100; ok++; bar();
        } catch (e) { A.toast(`${it.title}: ${e.message}`, 4000); }
      }
      sending = false;
      if (ok) { A.closeSheet(); await A.refresh(); A.toast(`${ok} uploaded — processing, live in about 2–3 minutes.`, 4000); }
      else sh.querySelector('#send').disabled = false;
    }
    paint();
  }

  // ── 音楽 Music ────────────────────────────────────────────────────────
  function music() {
    const st = S(), tracks = st.tracks || [];
    const fixed = st.settings.musicMode === 'fixed' ? st.settings.musicId : null;
    const now = window.SHOYO_MUSIC?.current?.()?.id;
    const live = tracks.filter((t) => t.status === 'live');
    panel.innerHTML = `${sideToggle('Library', 'Add songs')}
      ${showCol(0) ? `<div class="col">
        <div class="row" style="align-items:center;flex-wrap:wrap"><h2 style="margin-right:auto"><i lang="ja">音楽</i>Music</h2>
          <div class="seg"><button data-mm="random" aria-pressed="${!fixed}">Random</button><button data-mm="fixed" aria-pressed="${!!fixed}" ${live.length ? '' : 'disabled'}>One song</button></div></div>
        <ul class="list-a" id="tl"></ul>
        <p class="hint">${fixed ? 'One song: every visit plays the pinned song from a random point, looping.' : 'Random: each visit plays a random song from a random point, then another random song — no gaps.'} Tap a song for options.</p></div>` : ''}
      ${showCol(1) ? `<div class="col"><h2><i lang="ja">曲</i>Add songs</h2>
        <label class="tcard drop wide-drop" id="adrop" tabindex="0"><b lang="ja">音</b><span>Drop songs here<br><small class="hint">MP3 · M4A · AAC · WAV · OGG · FLAC · up to 80 MB each</small></span><input type="file" id="afile" accept="${ACCEPT_AUDIO}" multiple hidden></label>
        <p class="hint">Songs are converted to small 10-second pieces, so a visit only downloads what it plays (about 30 s ahead, roughly 0.5 MB a minute). Live in about 2–3 minutes after upload.</p></div>` : ''}`;
    panel.querySelectorAll('[data-mm]').forEach((b) => b.onclick = () => {
      if (b.dataset.mm === 'random') return saveMusic('random', '');
      const id = live.some((t) => t.id === now) ? now : live[0]?.id;
      if (id) saveMusic('fixed', id);
    });
    const tl = panel.querySelector('#tl');
    if (tl) {
      paged('tracks', tl, tracks, (t) => {
        const tag = t.id === fixed ? '<span class="badge on">Pinned</span>' : t.id === now ? '<span class="badge">Playing</span>'
          : t.status === 'failed' ? '<span class="badge" style="background:#8a2b2b">Failed</span>' : t.status !== 'live' ? '<span class="badge">Processing…</span>' : '';
        return `<li class="tap" data-t="${esc(t.id)}" tabindex="0"><span class="ico" lang="ja" style="font-family:var(--brush);color:rgb(var(--accent))">${t.id === now ? '♪' : '音'}</span>
          <span class="t"><b>${esc(t.title)}</b><small>${t.status === 'live' ? fmtDur(t.dur) : t.status === 'failed' ? esc(t.error || 'failed') : 'processing'}</small></span><span class="r">${tag}</span></li>`;
      }, 58);
      const open = (e) => { const li = e.target.closest('[data-t]'); if (li) trackSheet(tracks.find((t) => t.id === li.dataset.t)); };
      tl.addEventListener('click', open);
      tl.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e); });
    }
    const drop = panel.querySelector('#adrop'), file = panel.querySelector('#afile');
    if (drop) {
      drop.onclick = (e) => { if (e.target !== file) { e.preventDefault(); file.click(); } };
      drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
      file.onchange = () => { if (file.files.length) trackUpload([...file.files]); file.value = ''; };
      for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
      for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); const fs = [...e.dataTransfer.files]; if (fs.length) trackUpload(fs); });
    }
  }
  async function saveMusic(mode, id) {
    try { await A.api('/api/admin/settings', { body: { musicMode: mode, musicId: id } }); await A.refresh(); A.toast(mode === 'fixed' ? 'Song pinned.' : 'Random songs on.'); }
    catch (e) { A.toast(e.message); }
  }
  function trackSheet(t) {
    if (!t) return;
    const live = t.status === 'live';
    const sh = A.openSheet(`<div class="sh-head"><div><h2><span lang="ja" style="font-family:var(--brush);color:rgb(var(--accent));margin-right:8px">音</span>${esc(t.title)}</h2>
        <p>${live ? fmtDur(t.dur) + ' · live' : t.status === 'failed' ? 'failed: ' + esc(t.error || '') : 'processing — usually live in 2–3 minutes'}</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="actions" style="flex-wrap:wrap">
        <button class="btn danger sm" id="rm">Remove</button><span style="flex:1"></span>
        ${live ? '<button class="btn ghost sm" id="play">Play now</button><button class="btn sm" id="pin">Play only this</button>' : ''}
      </div>`);
    const play = async () => {
      const m = window.SHOYO_MUSIC;
      if (!m) return A.toast('Music is still loading.');
      m.update(S());
      if (!(await m.switchTo(t.id))) A.toast('Tap anywhere to allow sound, then try again.');
    };
    sh.querySelector('#play')?.addEventListener('click', () => { A.closeSheet(); play(); });
    sh.querySelector('#pin')?.addEventListener('click', async () => { A.closeSheet(); await saveMusic('fixed', t.id); play(); });
    sh.querySelector('#rm').onclick = (e) => {
      if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again to remove'; return; }
      busy(e.target, async () => { await A.api(`/api/admin/tracks/${t.id}/remove`, { body: {} }); A.closeSheet(); await A.refresh(); A.toast('Song removed.'); });
    };
  }
  function trackUpload(files) {
    const items = [];
    for (const f of files) {
      if (!f.type.startsWith('audio/') && !AUDIO_RE.test(f.name)) { A.toast(`${f.name}: not an audio file`); continue; }
      if (f.size > MAX) { A.toast(`${f.name}: larger than 80 MB`); continue; }
      items.push({ f, title: f.name.replace(/\.[^.]+$/, '').replace(/[-_.]+/g, ' ').replace(/[^\p{L}\p{N} '&()!?,]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40), pct: 0 });
    }
    if (!items.length) return;
    let i = 0, sending = false;
    const url = new Map();
    const sh = A.openSheet('', { wide: true, close: () => url.forEach((u) => URL.revokeObjectURL(u)) });
    const total = () => Math.round(items.reduce((a, x) => a + x.pct, 0) / items.length);
    const paint = () => {
      const it = items[i];
      if (!url.has(it)) url.set(it, URL.createObjectURL(it.f));
      sh.innerHTML = `<div class="sh-head"><div><h2>Add ${items.length > 1 ? `${i + 1} of ${items.length}` : 'a song'}</h2><p>${esc(it.f.name)} · ${(it.f.size / 1048576).toFixed(1)} MB</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
        <audio controls preload="metadata" src="${url.get(it)}" style="width:100%"></audio>
        <label class="field"><span>Title</span><input class="in" id="tt" maxlength="40" value="${esc(it.title)}"></label>
        ${items.length > 1 ? `<div class="mini-pager"><button data-q="-1" ${i === 0 ? 'disabled' : ''} aria-label="Previous">${ICON.l}</button><span>${i + 1} / ${items.length}</span><button data-q="1" ${i >= items.length - 1 ? 'disabled' : ''} aria-label="Next">${ICON.r}</button></div>` : ''}
        <div class="progress"><i style="width:${total()}%"></i></div>
        <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn" id="send" ${sending ? 'disabled' : ''}>Upload ${items.length > 1 ? 'all ' + items.length : ''}</button></div>`;
      sh.querySelector('#tt').oninput = (e) => { it.title = e.target.value; };
      sh.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { sh.querySelector('audio')?.pause(); i += +b.dataset.q; paint(); });
      sh.querySelector('#send').onclick = send;
    };
    const bar = () => { const b = sh.querySelector('.progress i'); if (b) b.style.width = total() + '%'; };
    async function send() {
      sending = true; sh.querySelector('#send').disabled = true; sh.querySelector('audio')?.pause();
      let ok = 0;
      for (const it of items) {
        try {
          await sendFile(it.f, { 'x-title': encodeURIComponent(it.title || 'Untitled'), 'x-kind': 'audio' }, (pct) => { it.pct = pct; bar(); });
          it.pct = 100; ok++; bar();
        } catch (e) { A.toast(`${it.title}: ${e.message}`, 4000); }
      }
      sending = false;
      if (ok) { A.closeSheet(); await A.refresh(); A.toast(`${ok} uploaded — processing, live in about 2–3 minutes.`, 4000); }
      else sh.querySelector('#send').disabled = false;
    }
    paint();
  }

  // ── 共有 Share ────────────────────────────────────────────────────────
  const when = (ms) => {
    const d = new Date(ms + 330 * 60000); // IST
    return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  const SHARE_TAG = {
    waiting: '<span class="badge on">Not opened</span>', opened: '<span class="badge">Opened</span>',
    expired: '<span class="badge">Expired</span>', cancelled: '<span class="badge">Cancelled</span>',
  };
  // ── 期日 Events: dates to count down to, locked once saved ─────────────
  const evForm = { name: '', day: '', time: '' };
  function events() {
    const EV = window.SHOYO_EV, now = Date.now();
    const { ahead, past } = EV.split(S().events || [], now);
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const tfmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const when = (e) => fmt.format(e.at) + (tfmt.format(e.at) === '00:00' ? '' : ' · ' + tfmt.format(e.at));
    const full = ahead.filter((e) => e.st.kind !== 'today').length >= 12;
    panel.innerHTML = `${sideToggle('New', 'Your events')}
      ${showCol(0) ? `<form class="col" id="ef" autocomplete="off">
        <h2><i lang="ja">新</i>New event</h2>
        <label class="field"><span>Name</span><input class="in" name="name" maxlength="40" value="${esc(evForm.name)}" placeholder="e.g. Placements" required></label>
        <div class="row"><label class="field grow"><span>Date</span><input class="in" type="date" name="day" min="${S().today}" value="${esc(evForm.day)}" required></label>
          <label class="field grow"><span>Time (optional)</span><input class="in" type="time" name="time" value="${esc(evForm.time)}"></label></div>
        <p class="hint">The home screen counts down to your nearest event: days to go, then a live clock in the last 24 hours, and a celebration when the day comes. India time.</p>
        <span style="flex:1"></span>
        <button class="btn" type="submit" id="evGo" ${full ? 'disabled' : ''}>${full ? '12 events ahead: the most at a time' : 'Lock this date…'}</button>
      </form>` : ''}
      ${showCol(1) ? `<div class="col"><h2><i lang="ja">期日</i>Your events</h2>
        <p class="hint">Each date is locked once saved: it can't be moved or deleted.</p>
        <ul class="list-a" id="evl"></ul>
        ${past.length ? `<p class="hint">Past: ${past.slice(0, 3).map((e) => `${esc(e.name)} (${esc(fmt.format(e.at))})`).join(' · ')}</p>` : ''}</div>` : ''}`;
    const evl = panel.querySelector('#evl');
    if (evl) {
      if (!ahead.length) evl.innerHTML = '<li><span class="t"><small>Nothing to count down to yet.</small></span></li>';
      else paged('events', evl, ahead, (e) => `<li><span class="ico" lang="ja" style="font-family:var(--brush);color:rgb(var(--accent))">${e.st.kind === 'today' ? '今' : '日'}</span>
          <span class="t"><b>${esc(e.name)}</b><small>${esc(when(e))}</small></span>
          <span class="r">${e.st.kind === 'days' ? `${e.st.days}<small style="font-size:11px;color:var(--faint)"> ${e.st.days === 1 ? 'day' : 'days'}</small>` : esc(e.st.text)}</span></li>`, 58);
    }
    const f = panel.querySelector('#ef');
    if (!f) return;
    f.addEventListener('input', () => { evForm.name = f.name.value; evForm.day = f.day.value; evForm.time = f.time.value; });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = f.name.value.trim(), day = f.day.value, time = f.time.value;
      if (!name) return A.toast('Give the event a name.');
      if (!day) return A.toast('Pick a date.');
      const at = EV.at(day, time);
      if (at <= Date.now() + 60000) return A.toast('Pick a date and time in the future.');
      const st = EV.status({ at, created: Date.now() }, Date.now());
      const sh = A.openSheet(`<div class="sh-head"><h2>Lock this date?</h2><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
        <div class="confirm-sum"><span class="ico" lang="ja" style="width:48px;height:48px;font-family:var(--brush);font-size:20px;color:rgb(var(--accent))">期</span><div><b style="font-size:17px">${esc(name)}</b>
          <p class="hint">${esc(when({ at }))} · ${esc(st.kind === 'clock' ? st.text + ' from now' : st.kind === 'days' && st.days > 1 ? `in ${st.days} days` : st.text.toLowerCase())}</p></div></div>
        <p class="warn"><b>This cannot be undone.</b> Once saved, this date can never be moved or deleted. The home screen will count down to it.</p>
        <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn" id="go">Lock date</button></div>`);
      sh.querySelector('#go').onclick = (ev) => busy(ev.target, async () => {
        await A.api('/api/admin/events', { body: { name, at, confirm: 'PERMANENT' } });
        Object.assign(evForm, { name: '', day: '', time: '' });
        A.closeSheet(); await A.refresh(); A.toast('Date locked. 期日 — the countdown begins.');
      });
    });
  }

  function share() {
    const st = S(), links = st.shares || [];
    panel.innerHTML = `${sideToggle('Guest links', 'Your devices')}
      ${showCol(0) ? `<div class="col">
        <div class="row" style="align-items:center"><h2 style="margin-right:auto"><i lang="ja">共有</i>Guest links</h2></div>
        <form class="row" id="sf"><label class="field grow"><span>For (optional)</span><input class="in" name="label" maxlength="30" placeholder="e.g. Riya"></label>
          <button class="btn" type="submit" id="mk">Create link</button></form>
        <ul class="list-a" id="sl"></ul>
        <p class="hint">Each link opens your home page once, view-only: no check-ins and no settings. Unused links expire after 7 days.</p></div>` : ''}
      ${showCol(1) ? `<div class="col"><h2><i lang="ja">主</i>Your devices</h2>
        <p class="hint">Your owner link opens your home page on a new phone or laptop and keeps it signed in for a year. Settings still ask for your password once every 30 days on each device.</p>
        <button class="btn ghost" id="ol">${st.ownerLink ? 'Make a new owner link' : 'Make your owner link'}</button>
        <p class="hint">${st.ownerLink ? 'Making a new one stops the old link and signs out every other device.' : 'No owner link yet.'}</p>
        <span style="flex:1"></span>
        <div class="row" style="flex-wrap:wrap"><button class="btn ghost sm" id="so">Sign out other devices</button><form method="post" action="/logout" id="lo"><button class="btn danger sm" type="submit">Sign out here</button></form></div></div>` : ''}`;
    const sl = panel.querySelector('#sl');
    if (sl) {
      paged('shares', sl, links, (x) => `<li class="${x.status === 'waiting' ? 'tap' : ''}" data-s="${x.id}" ${x.status === 'waiting' ? 'tabindex="0"' : ''}>
          <span class="ico" lang="ja" style="font-family:var(--brush);color:rgb(var(--accent))">${x.status === 'opened' ? '済' : '招'}</span>
          <span class="t"><b>${esc(x.label || 'Guest link')}</b><small>${x.status === 'opened' ? 'opened ' + when(x.opened) : 'made ' + when(x.created)}</small></span>
          <span class="r">${SHARE_TAG[x.status]}</span></li>`, 58);
      const open = (e) => { const li = e.target.closest('li.tap[data-s]'); if (li) cancelSheet(links.find((x) => x.id === li.dataset.s)); };
      sl.addEventListener('click', open);
      sl.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e); });
    }
    panel.querySelector('#sf')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const label = e.target.label.value.trim();
      busy(panel.querySelector('#mk'), async () => {
        const r = await A.api('/api/admin/shares', { body: { label } });
        linkSheet(r.url, label ? `Link for ${label}` : 'Guest link', 'Opens your home page once, view-only. It is shown only now: copy or send it before closing.');
        A.refresh();
      });
    });
    panel.querySelector('#ol')?.addEventListener('click', (e) => {
      const b = e.target;
      if (st.ownerLink && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again: old link stops working'; return; }
      busy(b, async () => {
        const r = await A.api('/api/admin/owner-link', { body: {} });
        linkSheet(r.url, 'Your owner link', 'Open it once on each of your devices. Keep it private: it lets a device see your home page. Shown only now.');
        A.refresh();
      });
    });
    panel.querySelector('#lo')?.addEventListener('submit', async (e) => {
      // Forget the copy of your page kept on this device before signing out.
      e.preventDefault();
      await A.dropPages(); try { await caches.delete('shoyo-music-start'); } catch {}
      e.target.submit();
    });
    panel.querySelector('#so')?.addEventListener('click', (e) => {
      const b = e.target;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to sign them out'; return; }
      busy(b, async () => { await A.api('/api/admin/sign-out-others', { body: {} }); A.toast('Every other device is signed out.'); share(); });
    });
  }
  function linkSheet(url, title, note) {
    const sh = A.openSheet(`<div class="sh-head"><div><h2><span lang="ja" style="font-family:var(--brush);color:rgb(var(--accent));margin-right:8px">招</span>${esc(title)}</h2>
        <p>${esc(note)}</p></div><button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <input class="in" id="lnk" readonly value="${esc(url)}" aria-label="Link" style="width:100%;font-size:13px">
      <div class="actions">${navigator.share ? '<button class="btn ghost sm" id="snd">Send…</button>' : ''}<span style="flex:1"></span><button class="btn sm" id="cp">Copy link</button></div>`);
    const inp = sh.querySelector('#lnk');
    inp.addEventListener('focus', () => inp.select());
    sh.querySelector('#cp').onclick = async (e) => {
      try { await navigator.clipboard.writeText(url); } catch { inp.focus(); inp.select(); document.execCommand?.('copy'); }
      e.target.textContent = 'Copied';
    };
    sh.querySelector('#snd')?.addEventListener('click', () => navigator.share({ title: 'SHOYO', url }).catch(() => {}));
  }
  function cancelSheet(x) {
    if (!x) return;
    const sh = A.openSheet(`<div class="sh-head"><div><h2>${esc(x.label || 'Guest link')}</h2><p>Made ${when(x.created)} · not opened yet · expires ${when(x.expires)}</p></div>
        <button class="x" data-close aria-label="Close">${ICON.x}</button></div>
      <div class="actions"><span style="flex:1"></span><button class="btn danger sm" id="cx">Cancel this link</button></div>`);
    sh.querySelector('#cx').onclick = (e) => busy(e.target, async () => {
      await A.api(`/api/admin/shares/${x.id}/cancel`, { body: {} }); A.closeSheet(); await A.refresh(); A.toast('Link cancelled.');
    });
  }

  // ── lifecycle ─────────────────────────────────────────────────────────
  // New numbers while a dialog is open are drawn once it closes.
  let missed = false;
  const onState = () => { if (document.querySelector('.scrim.open')) missed = true; else draw(); };
  const onSheetClose = () => { if (missed) { missed = false; draw(); } };
  addEventListener('shoyo:sheetclose', onSheetClose);
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(draw, 150); };
  addEventListener('shoyo:state', onState);
  addEventListener('resize', onResize);
  const pendingWork = (x) => x.status === 'processing' || x.status === 'built';
  const poll = setInterval(() => { if (S().media.some(pendingWork) || (S().tracks || []).some(pendingWork)) A.refresh(); }, 20000);
  const onTrack = () => { if (tab === 'music' && !document.querySelector('.scrim.open')) draw(); };
  addEventListener('shoyo:track', onTrack);
  draw();
  return () => { removeEventListener('shoyo:track', onTrack); removeEventListener('shoyo:state', onState); removeEventListener('shoyo:sheetclose', onSheetClose); removeEventListener('resize', onResize); clearInterval(poll); el.remove(); };
}
