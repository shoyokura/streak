// End-to-end test against a running local server (`npm run dev`) plus
// tests/mock-github.cjs, using Playwright.
//   node tests/mock-github.cjs &  npm run dev &  node tests/e2e.cjs [screenshotDir]
const { chromium, devices } = require('playwright');
const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SHOTS = process.argv[2] || null;
const HOOK = process.env.MEDIA_HOOK_SECRET || 'local-hook-secret';
const TONE = process.env.TONE || '/tmp/tone.mp3';   // any 30–60 s MP3
const PASSWORD = process.env.TEST_PASSWORD || 'test-pass-123'; // matches ADMIN_PASSWORD in .dev.vars
const results = [];
const ok = (name) => { results.push(name); console.log('  ✓', name); };
const shot = async (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png` });

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const watch = (p, tag) => { p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`)); p.on('console', (m) => m.type() === 'error' && !/401|403|404|409|400|410|415/.test(m.text()) && errors.push(`${tag}: ${m.text()}`)); };

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  watch(page, 'desktop');

  // Direct API calls skip the app, so drop the page copy kept by the service worker,
  // as the app does after a change; the next visit then shows the change.
  const post = (path, body) => page.evaluate(async ([path, body]) => {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    try { for (const k of await caches.keys()) if (k.startsWith('shoyo-pages')) await caches.delete(k); } catch {}
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }, [path, body]);
  const state = () => page.evaluate(() => fetch('/api/state').then((r) => r.json()));

  // ── private by default ───────────────────────────────────────────────
  await page.goto(BASE);
  assert.match(await page.textContent('h1'), /private/);
  assert.equal(await page.$('#list'), null);
  assert.equal((await page.content()).includes('"habits"'), false);
  for (const [path, method] of [['/api/state', 'GET'], ['/api/checkin', 'POST'], ['/api/admin/habits', 'POST'], ['/api/admin/shares', 'POST'], ['/api/admin/owner-link', 'POST']]) {
    const r = await page.evaluate(([p, m]) => fetch(p, { method: m, headers: { 'content-type': 'application/json' }, body: m === 'POST' ? '{}' : undefined }).then((r) => r.status), [path, method]);
    assert.equal(r, 401, `${method} ${path} without signing in`);
  }
  ok('a stranger sees only a closed page; every API call is refused (401)');
  await page.click('text=Owner sign in');
  await page.waitForSelector('input[name=password]');
  await page.fill('input[name=password]', 'wrong-password');
  await page.click('button[type=submit]');
  assert.match(await page.textContent('.err'), /Wrong password/);
  await page.fill('input[name=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('.admin .tabs');
  assert.equal(await page.evaluate(() => window.SHOYO.state.access), 'admin');
  ok('settings ask for the password: wrong one refused, right one opens settings');
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
  ok('dashboard fits one screen (no scroll)');
  // Always the heaviest theme, so the result does not depend on which one came up.
  // This machine has no graphics card (videos decode in software, ~50 fps); a phone or PC
  // with one runs at 60. So it fails on real stutter: any frame over 100 ms, or under 40 fps.
  await page.evaluate(() => window.SHOYO.showMedia(window.SHOYO.state.media.find((m) => m.id === 'bloom') || window.SHOYO.current, false));
  await page.waitForTimeout(3500);
  const { fps, worst } = await page.evaluate(() => new Promise((res) => {
    const ts = [], t0 = performance.now();
    const f = (t) => { ts.push(t); if (t - t0 < 4000) requestAnimationFrame(f); else res({ fps: ts.length / 4, worst: Math.max(...ts.slice(1).map((x, i) => x - ts[i])) }); };
    requestAnimationFrame(f);
  }));
  assert.ok(fps >= 40 && worst < 100, `smooth: ${fps} fps, slowest frame ${worst.toFixed(0)} ms`);
  ok(`smooth with video, particles and glass on (${fps.toFixed(0)} fps, slowest frame ${worst.toFixed(0)} ms)`);

  // ── security ─────────────────────────────────────────────────────────
  const xs = await fetch(BASE + '/api/checkin', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(xs.status, 403);
  ok('a POST from another website is refused');

  // ── music ────────────────────────────────────────────────────────────
  await page.waitForFunction(() => window.SHOYO_MUSIC && !window.SHOYO_MUSIC.audio.paused && window.SHOYO_MUSIC.audio.currentTime > 0.5, null, { timeout: 15000 });
  const m1 = await page.evaluate(() => { const a = window.SHOYO_MUSIC.audio; return { t: a.currentTime, ranges: a.buffered.length, ahead: a.buffered.end(a.buffered.length - 1) - a.currentTime }; });
  assert.equal(m1.ranges, 1, 'one contiguous buffer (no gaps between segments)');
  assert.ok(m1.ahead > 15 && m1.ahead < 45, 'buffers ~30 s ahead, not the whole file: ' + m1.ahead);
  ok(`music streams gaplessly (1 contiguous range, ${m1.ahead.toFixed(0)} s ahead)`);

  // ── admin (SPA: music must keep playing) ─────────────────────────────
  const tBefore = await page.evaluate(() => window.SHOYO_MUSIC.audio.currentTime);
  await page.click('#navBtn');
  await page.waitForSelector('.admin #hf');
  await page.waitForTimeout(1200);
  const music2 = await page.evaluate(() => ({ playing: !window.SHOYO_MUSIC.audio.paused, t: window.SHOYO_MUSIC.audio.currentTime }));
  assert.ok(music2.playing && music2.t > tBefore, 'music continued into admin');
  ok('music keeps playing when navigating to /admin');
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
  await shot(page, 'admin-habits');

  async function createHabit({ icon, name, target, start, skipToday, ms = [] }) {
    await page.click('[data-tab=habits]');
    await page.fill('#hf input[name=name]', name);
    // No icon given: keep the one guessed from the name. A quick pick, or the full set via "More".
    if (icon && await page.$(`#hf [data-hi="${icon}"]`)) await page.click(`#hf [data-hi="${icon}"]`);
    else if (icon) { await page.click('#icoMore'); await page.click(`.icon-grid [data-k="${icon}"]`); await page.waitForSelector('.icon-grid', { state: 'detached' }); }
    await page.fill('#hf input[name=target]', target);
    if (start) await page.fill('#hf input[name=start]', start);
    if (skipToday) {
      const st = await state();
      const [y, mo, d] = st.today.split('-').map(Number);
      const idx = (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7;
      await page.click(`[data-day="${idx}"]`);
    }
    for (let i = 0; i < ms.length; i++) {
      if (i > 0) await page.click('#addMs');
      await page.fill(`[data-ms="${i}"][data-k=days]`, String(ms[i][0]));
      await page.fill(`[data-ms="${i}"][data-k=reward]`, ms[i][1]);
    }
    await page.click('#hf button[type=submit]');
    await page.waitForSelector('#go');
    if (name === 'DSA') await shot(page, 'admin-confirm');
    await page.click('#go');
    await page.waitForFunction((n) => window.SHOYO.state.habits.some((h) => h.name === n), name);
  }
  await createHabit({ icon: 'laptop', name: 'DSA', target: '2 problems, no hints', ms: [[1, 'Favourite meal'], [3, 'Watch a movie'], [15, 'New headphones']] });
  await createHabit({ name: 'Gym', target: 'Strength session', skipToday: true });
  const tomorrow = await page.evaluate(() => { const [y, m, d] = window.SHOYO.state.today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); });
  await createHabit({ name: 'Reading', target: '20 pages', start: tomorrow });
  await createHabit({ icon: 'speech', name: 'Communication', target: '1 voice note, 5 min', ms: [[7, 'Café visit']] });
  ok('habits created through the confirmation dialog (every day, rest day, future start)');
  const icons = await page.evaluate(() => Object.fromEntries(window.SHOYO.state.habits.map((h) => [h.name, window.HICONS.key(h)])));
  assert.deepEqual(icons, { DSA: 'laptop', Gym: 'dumbbell', Reading: 'book', Communication: 'speech' });
  ok('habit icons: a quick pick, guessed from the name, and from the full set');
  // Changing a habit's icon later: only the look changes, the habit stays as created.
  await page.click('#hl [data-hico]');
  await page.click('.icon-grid [data-k="code"]');
  await page.waitForFunction(() => window.SHOYO.state.habits.find((h) => h.name === 'DSA').look === 'code');
  const dsaRow = await page.evaluate(() => window.SHOYO.state.habits.find((h) => h.name === 'DSA'));
  assert.equal(dsaRow.icon, 'laptop', 'the habit itself is unchanged');
  assert.equal((await post('/api/admin/habits/1/icon', { icon: 'rocket' })).status, 400);
  assert.equal((await post('/api/admin/habits/999/icon', { icon: 'code' })).status, 404);
  ok('a habit\'s icon can be changed in Settings (unknown icons and habits refused)');

  const yesterday = await page.evaluate(() => { const [y, m, d] = window.SHOYO.state.today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10); });
  const back = await post('/api/admin/habits', { name: 'Backdated', icon: '⏪', startDay: yesterday, weekdays: 127, confirm: 'PERMANENT' });
  assert.equal(back.status, 400);
  const noConfirm = await post('/api/admin/habits', { name: 'Sneaky', icon: '🙈', startDay: tomorrow, weekdays: 127 });
  assert.equal(noConfirm.status, 400);
  ok('back-dated start and unconfirmed creation refused');

  // ── dashboard: hold to complete → reward unlock ──────────────────────
  await page.click('#navBtn');
  await page.waitForSelector('#dash:not([hidden]) .habit');
  await page.waitForTimeout(600);
  assert.equal((await page.textContent('#count')).replace(/\s/g, ''), '0/2');
  await shot(page, 'dashboard-before');
  const dsa = page.locator('.habit', { hasText: 'DSA' }).locator('.chk');
  const box = await dsa.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(250); await page.mouse.up();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.habit', { hasText: 'DSA' }).getAttribute('class').then((c) => c.includes('done')), false);
  ok('a short tap does not complete (hold required)');
  await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
  await page.waitForSelector('#cele:not([hidden]) #celeOk', { timeout: 8000 });
  assert.match(await page.textContent('#celeCard'), /Favourite meal/);
  await page.waitForTimeout(700);
  await shot(page, 'reward-unlock');
  ok('hold-to-complete checks in and unlocks Level 1 with a celebration');
  await page.click('#celeOk');
  await page.waitForTimeout(1800);
  assert.equal((await page.textContent('#count')).replace(/\s/g, ''), '1/2');
  assert.equal((await page.locator('.habit', { hasText: 'DSA' }).locator('.num').textContent()).slice(0, 2), '01');

  const again = await post('/api/checkin', { habitId: (await state()).habits.find((h) => h.name === 'DSA').id });
  assert.equal(again.body.fresh, false); assert.equal(again.body.unlocked.length, 0); assert.equal(again.body.streak.current, 1);
  ok('second check-in the same day changes nothing (no double count, no duplicate reward)');

  const st1 = await state();
  const gym = st1.habits.find((h) => h.name === 'Gym'), reading = st1.habits.find((h) => h.name === 'Reading');
  assert.equal((await post('/api/checkin', { habitId: gym.id })).status, 409);
  assert.equal((await post('/api/checkin', { habitId: reading.id })).status, 409);
  ok('rest-day and not-yet-started check-ins refused');

  const comm = st1.habits.find((h) => h.name === 'Communication');
  const burst = await page.evaluate(async (id) => {
    const rs = await Promise.all(Array.from({ length: 12 }, () => fetch('/api/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ habitId: id }) }).then((r) => r.json())));
    return rs.filter((r) => r.fresh).length;
  }, comm.id);
  assert.equal(burst, 1);
  const st2 = await state();
  assert.equal(st2.habits.find((h) => h.name === 'Communication').total, 1);
  ok('12 simultaneous check-ins → exactly one recorded');

  const dsaId = st2.habits.find((h) => h.name === 'DSA').id;
  assert.equal((await post('/api/admin/milestones', { habitId: dsaId, days: 1, reward: 'Cheat' })).status, 400);
  assert.equal((await post('/api/admin/milestones', { habitId: dsaId, days: 3, reward: 'Dup' })).status, 409);
  assert.equal((await post('/api/admin/milestones', { habitId: dsaId, days: 30, reward: 'Buy new clothes' })).status, 201);
  ok('reward levels: must exceed current streak, no duplicates, append works');

  // ── habit modal ──────────────────────────────────────────────────────
  await page.reload(); await page.waitForTimeout(1500);
  await page.click('.habit:has-text("DSA") .open');
  await page.waitForSelector('.scrim.open .stats');
  await page.waitForTimeout(1200);
  const sheetText = await page.textContent('#sheet');
  assert.match(sheetText, /Watch a movie/); assert.match(sheetText, /2 days to go/); assert.match(sheetText, /Unlocked/);
  assert.equal(await page.evaluate(() => { const s = document.getElementById('sheet'); return s.scrollHeight <= s.clientHeight + 1; }), true);
  await shot(page, 'habit-modal');
  ok('habit modal: progress to next reward, remaining days, unlocked history; fits without scrolling');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await shot(page, 'dashboard-desktop');

  // ── wallpapers: shuffle, upload, hook ────────────────────────────────
  await page.evaluate(() => { localStorage.removeItem('shoyo.bag'); localStorage.removeItem('shoyo.last'); });
  await page.reload(); await page.waitForTimeout(1500);
  const w1 = await page.evaluate(() => window.SHOYO.current.id);
  await page.click('#shuffle'); await page.waitForTimeout(2200);
  const w2 = await page.evaluate(() => window.SHOYO.current.id);
  assert.notEqual(w1, w2);
  const seen = new Set([w1, w2]);
  const total = await page.evaluate(() => fetch('/api/state').then((r) => r.json()).then((s) => s.media.filter((m) => m.status === 'live').length));
  assert.ok(total >= 14, `expected at least 14 live themes, got ${total}`);
  for (let i = 2; i < total; i++) { await page.click('#shuffle'); await page.waitForTimeout(400); seen.add(await page.evaluate(() => window.SHOYO.current.id)); }
  assert.equal(seen.size, total);
  ok(`shuffle cycles through all ${total} themes without repeats`);
  // Quick switches: the theme you land on keeps its own video (an earlier switch's clean-up must not remove it).
  for (const gap of [200, 150, 700, 120]) { await page.click('#shuffle'); await page.waitForTimeout(gap); }
  await page.waitForTimeout(4000);
  const landed = await page.evaluate(() => {
    const on = document.querySelectorAll('.layer.on'), v = on[0] && on[0].querySelector('video'), m = window.SHOYO.current;
    return { layers: on.length, kind: m.kind, own: !!v && v.dataset.src.includes(m.base) && v.src.startsWith('blob:'), playing: !!v && !v.paused };
  });
  assert.deepEqual(landed, { layers: 1, kind: 'video', own: true, playing: true });
  ok('quick theme switches: the theme you land on shows and plays its own video');

  // Slow network: a wallpaper never shows half-drawn, and a tap answers at once.
  {
    const wctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', storageState: await ctx.storageState() });
    const wp = await wctx.newPage();
    let hold = 0;
    const asked = []; wp.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await wp.route('**/wallpapers/**/*.webp', async (r) => { await new Promise((res) => setTimeout(res, hold)); r.continue(); });
    await wp.route('**/*.mp4', (r) => r.abort());
    hold = 2500;
    await wp.goto(BASE, { waitUntil: 'commit' });
    await wp.waitForSelector('#list .habit');
    const early = await wp.evaluate(() => {
      const l = document.querySelector('.layer.on'), img = l.querySelector('img');
      return { preview: /^url\("data:image/.test(l.style.backgroundImage), sharp: img.classList.contains('ready'), shown: getComputedStyle(img).opacity };
    });
    assert.deepEqual(early, { preview: true, sharp: false, shown: '0' }, 'while the still downloads, only the blurred preview shows');
    await wp.waitForFunction(() => document.querySelector('.layer.on img.ready'), null, { timeout: 10000 });
    const done = await wp.evaluate(() => { const img = document.querySelector('.layer.on img'); return img.complete && img.naturalWidth > 0; });
    assert.equal(done, true, 'the still appears only once fully loaded');
    // A tap on a slow connection: the next theme (colours + preview) within a moment.
    const before = await wp.evaluate(() => window.SHOYO.current.id);
    hold = 3000;
    await wp.evaluate(() => caches.keys().then((k) => Promise.all(k.map((x) => caches.delete(x)))));
    const t0 = Date.now();
    await wp.click('#shuffle');
    await wp.waitForFunction((id) => {
      const on = document.querySelectorAll('.layer.on');
      return window.SHOYO.current.id !== id && on.length === 1 && on[0].style.backgroundImage.includes(window.SHOYO.current.lqip.slice(0, 40))
        && document.querySelector('#themeName span').textContent === window.SHOYO.current.title;
    }, before, { timeout: 2000 });
    const answered = Date.now() - t0;
    assert.ok(answered < 1000, `tap answered in ${answered} ms`);
    assert.equal(await wp.evaluate(() => !!document.querySelector('.layer.on img.ready')), false, 'not sharp yet: the preview is showing');
    await wp.waitForFunction(() => document.querySelector('.layer.on img.ready'), null, { timeout: 10000 });
    // Once the page has settled, the next wallpaper in line is fetched quietly.
    hold = 0;
    const nextId = await wp.evaluate(() => JSON.parse(localStorage.getItem('shoyo.bag'))[0]);
    const t1 = Date.now();
    while (!asked.some((u) => u.startsWith(`/wallpapers/${nextId}/`)) && Date.now() - t1 < 20000) await wp.waitForTimeout(250);
    assert.ok(asked.some((u) => u === `/wallpapers/${nextId}/d.webp`), 'the next wallpaper is fetched ahead: ' + nextId);
    ok(`slow network: only the blurred preview until the still is complete; a tap shows the next theme in ${answered} ms, sharpening when it arrives`);

    // Videos: nothing plays until the whole file is here, so a slow
    // connection can never freeze one mid-loop; next time it comes from this device.
    await wp.unroute('**/*.mp4');
    await wp.route('**/*.mp4', async (r) => { await new Promise((res) => setTimeout(res, 3000)); r.continue(); });
    await wp.evaluate(() => caches.delete('shoyo-video'));
    hold = 0;
    await wp.reload({ waitUntil: 'commit' });
    await wp.waitForSelector('.layer.on video', { state: 'attached', timeout: 15000 });
    await wp.waitForTimeout(800);
    const waiting = await wp.evaluate(() => { const v = document.querySelector('.layer.on video'); return { src: v.getAttribute('src'), ready: v.classList.contains('ready') }; });
    assert.deepEqual(waiting, { src: null, ready: false }, 'while the video downloads, the still shows');
    await wp.waitForSelector('.layer.on video.ready', { state: 'attached', timeout: 20000 });
    const whole = await wp.evaluate(() => { const v = document.querySelector('.layer.on video'); return { blob: v.src.startsWith('blob:'), all: v.buffered.length === 1 && v.buffered.end(0) >= v.duration - 0.1, playing: !v.paused }; });
    assert.deepEqual(whole, { blob: true, all: true, playing: true }, 'the video plays from the whole file');
    const vfile = await wp.evaluate(() => document.querySelector('.layer.on video').dataset.src);
    await wp.evaluate(() => localStorage.setItem('shoyo.bag', JSON.stringify([window.SHOYO.current.id])));
    const before2 = asked.length;
    await wp.reload({ waitUntil: 'commit' });
    const t2 = Date.now();
    await wp.waitForSelector('.layer.on video.ready', { state: 'attached', timeout: 20000 });
    const again = Date.now() - t2;
    const sameTheme = await wp.evaluate(() => document.querySelector('.layer.on video').dataset.src);
    assert.equal(sameTheme, vfile);
    assert.equal(asked.slice(before2).includes(vfile), false, 'kept video not downloaded again');
    // Freeze guard: a video that stops to wait fades back to the still after 2 s.
    await wp.waitForTimeout(1500); // past the brief wait every video has as it starts
    await wp.evaluate(() => document.querySelector('.layer.on video').dispatchEvent(new Event('waiting')));
    await wp.waitForTimeout(2300);
    assert.equal(await wp.evaluate(() => document.querySelector('.layer.on video').classList.contains('ready')), false);
    await wp.evaluate(() => document.querySelector('.layer.on video').dispatchEvent(new Event('playing')));
    assert.equal(await wp.evaluate(() => document.querySelector('.layer.on video').classList.contains('ready')), true);
    ok(`videos play only once fully downloaded (never freeze), are kept for next time (shown in ${again} ms), and a stall fades back to the still`);
    await wctx.close();
  }

  await page.goto(BASE + '/admin'); await page.waitForTimeout(1200);
  await page.click('[data-tab=themes]'); await page.waitForSelector('.tcard[data-m]');
  await page.waitForTimeout(800);
  await shot(page, 'admin-themes');
  await page.setInputFiles('#file', '/home/user/streak/public/wallpapers/bloom/d.webp');
  await page.waitForSelector('#send');
  await page.click('#fp', { position: { x: 60, y: 40 } });
  await page.fill('#tt', 'Test Upload');
  await shot(page, 'admin-upload');
  await page.click('#send');
  await page.waitForFunction(() => window.SHOYO.state.media.some((m) => m.title === 'Test Upload' && m.status === 'processing'), null, { timeout: 10000 });
  const glog = await (await fetch('http://127.0.0.1:8799/__log')).json();
  const disp = glog.filter((l) => l.url.endsWith('/dispatches')).pop();
  assert.ok(glog.some((l) => l.url.includes('/assets?name=') && l.bytes > 1000 && l.auth === 'Bearer test-token'));
  assert.equal(disp.json.inputs.op, 'add'); assert.equal(disp.json.inputs.title, 'Test Upload');
  ok('upload: file sent to GitHub release inbox, workflow dispatched, shown as processing');

  const id = disp.json.inputs.id;
  const hookBody = JSON.stringify({ id, status: 'built', meta: { palette: { mode: 'light', accent: '#c41e3a', accent2: '#333333', tint: '#f6f2ec' }, lqip: null, dur: 0 } });
  const bad = await fetch(BASE + '/api/hooks/media', { method: 'POST', headers: { 'x-shoyo-signature': 'nope' }, body: hookBody });
  assert.equal(bad.status, 401);
  const sig = crypto.createHmac('sha256', HOOK).update(hookBody).digest('hex');
  const good = await fetch(BASE + '/api/hooks/media', { method: 'POST', headers: { 'x-shoyo-signature': sig }, body: hookBody });
  assert.equal(good.status, 200);
  assert.equal((await state()).media.find((m) => m.id === id).status, 'built');
  ok('media hook: unsigned refused, signed accepted (built → live after deploy)');
  const rm = await post(`/api/admin/media/${id}/remove`, {});
  assert.equal(rm.status, 200);

  // ── music library: upload a song, process it, play it, chain, pin ────
  await page.click('[data-tab=music]');
  await page.waitForSelector('#tl li[data-t=acoustic]');
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
  await shot(page, 'admin-music');
  const wrongKind = await page.evaluate(async () => {
    const img = await (await fetch('/wallpapers/bloom/d.webp')).blob();
    const r = await fetch('/api/admin/media', { method: 'POST', headers: { 'x-kind': 'audio', 'x-title': 'nope' }, body: img });
    return r.status;
  });
  assert.equal(wrongKind, 415);
  await page.setInputFiles('#afile', TONE);
  await page.waitForSelector('#send');
  await page.fill('#tt', 'Test Tone');
  await shot(page, 'admin-music-upload');
  await page.click('#send');
  await page.waitForFunction(() => window.SHOYO.state.tracks.some((t) => t.title === 'Test Tone' && t.status === 'processing'), null, { timeout: 10000 });
  const glog2 = await (await fetch('http://127.0.0.1:8799/__log')).json();
  const disp2 = glog2.filter((l) => l.url.endsWith('/dispatches')).pop();
  assert.equal(disp2.json.inputs.kind, 'audio'); assert.equal(disp2.json.inputs.ext, '.mp3');
  ok('song upload: audio accepted, image refused for music, workflow dispatched with kind=audio');

  // Do what the GitHub Action does: process with media.py, then sign the hook.
  const tid = disp2.json.inputs.id;
  require('child_process').execFileSync('python3', [__dirname + '/../scripts/media.py', TONE, `${__dirname}/../dist/music/${tid}`, '--id', tid, '--title', 'Test Tone']);
  const tmeta = JSON.parse(fs.readFileSync(`${__dirname}/../dist/music/${tid}/meta.json`, 'utf8'));
  const tBody = JSON.stringify({ id: tid, kind: 'audio', status: 'built', meta: tmeta });
  const tHook = await fetch(BASE + '/api/hooks/media', { method: 'POST', headers: { 'x-shoyo-signature': crypto.createHmac('sha256', HOOK).update(tBody).digest('hex') }, body: tBody });
  assert.equal(tHook.status, 200);
  let tStatus;
  for (let i = 0; i < 20 && tStatus !== 'live'; i++) { await page.waitForTimeout(500); tStatus = (await state()).tracks.find((t) => t.id === tid).status; }
  assert.equal(tStatus, 'live');
  ok('song processed into pieces; hook marks it built; live once its files are served');

  await page.evaluate(() => window.SHOYO.refresh());
  await page.waitForSelector(`#tl li[data-t="${tid}"]`);
  await page.click(`#tl li[data-t="${tid}"]`);
  await page.click('#play');
  await page.waitForFunction((id) => window.SHOYO_MUSIC.current()?.id === id && !window.SHOYO_MUSIC.audio.paused, tid, { timeout: 10000 });
  const tPos = await page.evaluate(() => window.SHOYO_MUSIC.audio.currentTime);
  await page.waitForTimeout(1500);
  assert.ok(await page.evaluate((t0) => window.SHOYO_MUSIC.audio.currentTime > t0 + 0.8, tPos));
  ok('Play now switches to the chosen song immediately (random point)');

  // Let the 31 s test song run out (4× speed): the next song must follow with no gap.
  await page.evaluate(() => { window.__stalls = 0; const a = window.SHOYO_MUSIC.audio; a.addEventListener('waiting', () => window.__stalls++); a.playbackRate = 4; });
  await page.waitForFunction(() => window.SHOYO_MUSIC.current()?.id === 'acoustic', null, { timeout: 30000 });
  await page.waitForTimeout(2000);
  const chain = await page.evaluate(() => { const a = window.SHOYO_MUSIC.audio; a.playbackRate = 1; return { paused: a.paused, stalls: window.__stalls, ranges: a.buffered.length }; });
  assert.equal(chain.paused, false); assert.equal(chain.stalls, 0, 'no stall at the change of song');
  ok(`end of a song → next random song, gapless (${chain.ranges} buffered range, 0 stalls)`);

  assert.equal((await post('/api/admin/settings', { musicMode: 'fixed', musicId: 'nope' })).status, 400);
  assert.equal((await post('/api/admin/settings', { musicMode: 'fixed', musicId: tid })).status, 200);
  await page.goto(BASE); await page.waitForTimeout(800);
  await page.mouse.click(5, 450);
  await page.waitForFunction((id) => window.SHOYO_MUSIC?.current()?.id === id && !window.SHOYO_MUSIC.audio.paused, tid, { timeout: 10000 });
  assert.equal(await page.isVisible('#mNext'), true);
  ok('pinned song plays on every visit; next-track button shown with 2+ songs');
  await page.click('#mNext');
  await page.waitForFunction(() => window.SHOYO_MUSIC.current()?.id === 'acoustic', null, { timeout: 10000 });
  ok('next-track button skips to another song');
  assert.equal((await post(`/api/admin/tracks/${tid}/remove`, {})).status, 200);
  const st3 = await state();
  assert.equal(st3.tracks.some((t) => t.id === tid), false); assert.equal(st3.settings.musicMode, 'random');
  ok('removing the pinned song returns to random');
  fs.rmSync(`${__dirname}/../dist/music/${tid}`, { recursive: true, force: true });

  // ── fixed light theme (Silent Bloom) ─────────────────────────────────
  assert.equal((await post('/api/admin/settings', { themeMode: 'fixed', themeId: 'bloom' })).status, 200);
  await page.goto(BASE); await page.waitForTimeout(3000);
  assert.equal(await page.evaluate(() => window.SHOYO.current.id), 'bloom');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), 'light');
  await shot(page, 'dashboard-light');
  ok('fixed theme applies on every visit (light mode)');
  await post('/api/admin/settings', { themeMode: 'random' });

  // ── instant repeat visits ────────────────────────────────────────────
  await page.goto(BASE); await page.waitForTimeout(1500);
  await page.mouse.click(5, 450);
  // Three starting points are kept on this device, all on 3-minute marks
  // (18 pieces of 10 s), never the one this visit started from.
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('shoyo.music') || '{}').pool || []).length === 3, null, { timeout: 30000 });
  const kept = await page.evaluate(async () => ({ m: JSON.parse(localStorage.getItem('shoyo.music')), files: (await (await caches.open('shoyo-music-start')).keys()).map((r) => new URL(r.url).pathname) }));
  const pool = kept.m.pool;
  assert.equal(kept.files.length, 5, 'manifest, header and three pieces kept: ' + kept.files);
  for (const x of pool) {
    assert.equal(x.at % 18, 0, 'a 3-minute mark: ' + x.at);
    assert.ok(kept.files.includes(`/music/${x.id}/${String(x.at).padStart(3, '0')}.m4s`));
    assert.notDeepEqual(x, kept.m.lastAt, 'the point just used is not kept again');
  }
  assert.equal(new Set(pool.map((x) => x.at)).size, 3, 'three different points');
  const fetched = []; const onReq = (r) => fetched.push(new URL(r.url()).pathname); page.on('request', onReq);
  const tNav = Date.now();
  const navRes = await page.reload({ waitUntil: 'commit' });
  await page.waitForSelector('#list .habit');
  const tShown = Date.now() - tNav;
  await page.waitForFunction(() => !('stale' in document.documentElement.dataset), null, { timeout: 10000 });
  await page.mouse.click(5, 450);
  await page.waitForFunction(() => window.SHOYO_MUSIC && !window.SHOYO_MUSIC.audio.paused && window.SHOYO_MUSIC.audio.currentTime > 0.1, null, { timeout: 15000 });
  const tMusic = Date.now() - tNav;
  page.off('request', onReq);
  assert.equal(navRes.fromServiceWorker(), true, 'page came from the copy on this device');
  const used = await page.evaluate(() => JSON.parse(localStorage.getItem('shoyo.music')).lastAt);
  assert.ok(pool.some((x) => x.id === used.id && x.at === used.at), 'started from a kept point: ' + JSON.stringify(used));
  assert.notDeepEqual(used, kept.m.lastAt, 'not where the last visit started');
  assert.equal(fetched.includes(`/music/${used.id}/${String(used.at).padStart(3, '0')}.m4s`), false, 'the opening piece of music came from this device');
  ok(`repeat visit opens from this device (${tShown} ms), latest numbers follow; music starts from a kept 3-minute point (${tMusic} ms)`);
  // Quick reloads (before any refill) each start somewhere new.
  const starts = [used];
  for (let i = 0; i < 2; i++) {
    await page.reload(); await page.waitForTimeout(600); await page.mouse.click(5, 450);
    await page.waitForFunction(() => window.SHOYO_MUSIC && !window.SHOYO_MUSIC.audio.paused, null, { timeout: 15000 });
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem('shoyo.music')).lastAt);
    assert.notDeepEqual(s, starts.at(-1), 'a quick reload starts at a different point');
    assert.equal(s.at % 18, 0);
    starts.push(s);
  }
  ok(`quick reloads start at different 3-minute points: ${starts.map((x) => x.at / 6 + ' min').join(', ')}`);
  // A site update waits for the page: it asks "ready?" and gets "ready" once
  // the wallpaper is sharp and the music is playing.
  const reply = await page.evaluate(() => new Promise((res) => {
    const ch = new BroadcastChannel('shoyo-sw'); ch.onmessage = (e) => res(e.data); ch.postMessage('ready?'); setTimeout(() => res('no answer'), 3000);
  }));
  assert.equal(reply, 'ready');
  ok('a site update waits until the wallpaper and music are in (the page answers "ready")');
  const st5 = await state();
  assert.equal(await page.evaluate(() => window.SHOYO.state.now > Date.now() - 20000), true);
  assert.equal(st5.access, 'admin');

  // ── 期日 events: locked dates to count down to ───────────────────────
  {
    const now = Date.now();
    assert.equal((await post('/api/admin/events', { name: 'X', at: now + 864e5 })).status, 400, 'must be confirmed');
    assert.equal((await post('/api/admin/events', { name: 'X', at: now - 1000, confirm: 'PERMANENT' })).status, 400, 'not in the past');
    assert.equal((await post('/api/admin/events', { name: '  ', at: now + 864e5, confirm: 'PERMANENT' })).status, 400, 'needs a name');
    assert.equal((await post('/api/admin/events', { name: 'X', at: now + 11 * 365 * 864e5, confirm: 'PERMANENT' })).status, 400, 'within 10 years');
    // Through Settings: name, date, then the permanent confirmation.
    await page.goto(BASE + '/admin'); await page.waitForSelector('.admin .tabs');
    await page.click('[data-tab=events]'); await page.waitForSelector('#ef');
    const day30 = await page.evaluate(() => { const [y, m, d] = window.SHOYO.state.today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 30)).toISOString().slice(0, 10); });
    await page.fill('#ef input[name=name]', 'Placements');
    await page.fill('#ef input[name=day]', day30);
    await page.click('#evGo'); await page.waitForSelector('#go');
    assert.match(await page.textContent('#sheet'), /in 30 days[\s\S]*cannot be undone/);
    await page.click('#go');
    await page.waitForFunction(() => (window.SHOYO.state.events || []).some((e) => e.name === 'Placements'));
    await page.waitForFunction(() => /Placements[\s\S]*30\s*days/.test(document.querySelector('#evl')?.textContent || ''), null, { timeout: 8000 });
    // A second one 2 hours away becomes the nearest: a live clock on the home screen.
    assert.equal((await post('/api/admin/events', { name: 'Interview', at: Date.now() + 2 * 3600e3, confirm: 'PERMANENT' })).status, 201);
    await page.goto(BASE); await page.waitForSelector('#evLine:not([hidden])');
    const l1 = await page.evaluate(() => ({ kind: document.querySelector('#evLine').dataset.kind, name: document.querySelector('#evLine .evn').textContent, t: document.querySelector('#evLine .evt').textContent }));
    assert.equal(l1.kind, 'clock'); assert.equal(l1.name, 'Interview'); assert.match(l1.t, /^0[12]:\d\d:\d\d \+1$/);
    await page.waitForTimeout(1300);
    assert.notEqual(await page.textContent('#evLine .evt'), l1.t, 'the clock ticks');
    const scroll = await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight);
    assert.equal(scroll, true, 'still one screen');
    await page.click('#evLine'); await page.waitForSelector('.evlist');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.evlist li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()));
    assert.equal(rows.length, 2); assert.match(rows[0], /^Interview/); assert.match(rows[1], /^Placements.*30\s*days$/);
    await shot(page, 'events-sheet');
    await page.click('[data-close]');
    ok('期日 events: refused unless confirmed, future and named; locked through Settings; nearest shows on home as a live clock; all in a sheet');
    // The moment arrives (for real: an event about a minute away).
    const kick = await post('/api/admin/events', { name: 'Kickoff', at: Date.now() + 65e3, confirm: 'PERMANENT' });
    assert.equal(kick.status, 201);
    // (Seen already in the main test window, so its celebration doesn't cover later steps.)
    const kickId = kick.body.id;
    const cctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', storageState: await ctx.storageState() });
    await page.evaluate((id) => localStorage.setItem('shoyo.evseen', JSON.stringify([id])), kickId);
    const cp = await cctx.newPage();
    await cp.goto(BASE); await cp.waitForSelector('#evLine:not([hidden])');
    assert.equal(await cp.textContent('#evLine .evn'), 'Kickoff');
    await cp.waitForSelector('#cele:not([hidden])', { timeout: 90000 });
    assert.match(await cp.textContent('#celeCard'), /The day is here[\s\S]*Kickoff/);
    await cp.click('#celeOk');
    const l2 = await cp.evaluate(() => ({ kind: document.querySelector('#evLine').dataset.kind, t: document.querySelector('#evLine .evt').textContent }));
    assert.deepEqual(l2, { kind: 'today', t: 'Today +2' });
    await cp.reload(); await cp.waitForSelector('#evLine:not([hidden])'); await cp.waitForTimeout(1500);
    assert.equal(await cp.isHidden('#cele'), true, 'celebrated once only');
    await cctx.close();
    ok('期日: when the moment comes, a celebration (once), and "Today" until midnight');
  }
  // ── sharing: one-time guest links ────────────────────────────────────
  await page.goto(BASE + '/admin'); await page.waitForSelector('.admin .tabs');
  await page.click('[data-tab=share]');
  await page.fill('#sf input[name=label]', 'Riya');
  await page.click('#mk');
  await page.waitForSelector('#lnk');
  const guestUrl = await page.inputValue('#lnk');
  assert.match(guestUrl, /\/v\/[A-Za-z0-9_-]{32}$/);
  await shot(page, 'share-link');
  await page.click('[data-close]');
  await page.waitForFunction(() => /Riya[\s\S]*Not opened/.test(document.querySelector('#sl')?.textContent || ''), null, { timeout: 8000 });
  ok('Settings → Share makes a one-time link and lists it as not opened');

  // Chat apps fetch links for previews: plain GETs must not use the view.
  for (let i = 0; i < 3; i++) assert.equal((await fetch(guestUrl)).status, 200);
  const gctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const gp = await gctx.newPage(); watch(gp, 'guest');
  const gposts = []; gp.on('request', (r) => r.method() === 'POST' && gposts.push(r.url()));
  await gp.goto(guestUrl);
  assert.match(await gp.textContent('h1'), /For Riya/);
  await shot(gp, 'guest-tap');
  await gp.dblclick('button[type=submit]'); // an impatient double tap must not use up the link
  await gp.waitForSelector('#list .habit');
  assert.equal(gposts.filter((u) => u.includes('/v/')).length, 1, 'a double tap sends one open');
  await gp.waitForTimeout(2500);
  const gv = await gp.evaluate(() => ({ access: window.SHOYO.state.access, habits: document.querySelectorAll('#list .habit').length, nav: getComputedStyle(document.getElementById('navBtn')).visibility, shares: 'shares' in window.SHOYO.state, dsa: 'dsa' in window.SHOYO.state || 'events' in window.SHOYO.state || !document.getElementById('evLine').hidden, dsaBtn: getComputedStyle(document.getElementById('dsaBtn')).display, video: !!document.querySelector('video'), scroll: document.documentElement.scrollHeight <= innerHeight }));
  assert.deepEqual(gv, { access: 'guest', habits: gv.habits, nav: 'hidden', shares: false, dsa: false, dsaBtn: 'none', video: true, scroll: true });
  assert.ok(gv.habits > 0);
  await shot(gp, 'guest-view');
  gposts.length = 0;
  const chk = await gp.$('.habit .chk');
  const gbox = await chk.boundingBox();
  await gp.mouse.move(gbox.x + gbox.width / 2, gbox.y + gbox.height / 2); await gp.mouse.down(); await gp.waitForTimeout(900); await gp.mouse.up();
  await gp.waitForTimeout(400);
  assert.match(await gp.textContent('#toast'), /View only/);
  assert.deepEqual(gposts, [], 'a guest hold sends nothing');
  const gApi = await gp.evaluate(() => Promise.all([fetch('/api/state').then((r) => r.status), fetch('/api/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"habitId":1}' }).then((r) => r.status), fetch('/api/dsa/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sheetId":1}' }).then((r) => r.status)]));
  assert.deepEqual(gApi, [401, 401, 401]);
  ok('guest: double-tap Open → one open, home page, view-only (no check-in, no settings, no DSA tracker, API refused)');
  await gp.goto(guestUrl);
  assert.match(await gp.textContent('h1'), /already been used/);
  await gp.goto(BASE);
  assert.match(await gp.textContent('h1'), /private/);
  await gp.goto(BASE + '/admin');
  assert.match(await gp.textContent('h1'), /locked/);
  await gctx.close();
  ok('the link works once: opening it again says used; the guest cannot reach home or settings');

  // Many opens at the same instant: exactly one gets the page.
  const race = (await post('/api/admin/shares', {})).body.url;
  const codes = await Promise.all(Array.from({ length: 10 }, () => fetch(race, { method: 'POST', headers: { origin: BASE } }).then((r) => r.status)));
  assert.equal(codes.filter((c) => c === 200).length, 1); assert.equal(codes.filter((c) => c === 410).length, 9);
  const cancelMe = await post('/api/admin/shares', { label: 'Later' });
  assert.equal((await post(`/api/admin/shares/${cancelMe.body.id}/cancel`, {})).status, 200);
  assert.equal((await fetch(cancelMe.body.url, { method: 'POST', headers: { origin: BASE } })).status, 410);
  assert.equal((await fetch(guestUrl.replace(/.{6}$/, 'AAAAAA'), { method: 'POST', headers: { origin: BASE } })).status, 410);
  ok('10 simultaneous opens → exactly 1 view; cancelled and made-up links refused');
  // A retry from the very button that opened it (lost reply, second tap) still shows the page; nobody else gets it.
  const twice = (await post('/api/admin/shares', {})).body.url;
  const tapHtml = await (await fetch(twice)).text();
  const code = tapHtml.match(/name="n" value="([^"]+)"/)[1];
  const send = (n) => fetch(twice, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, body: 'n=' + encodeURIComponent(n) }).then((r) => r.status);
  assert.deepEqual([await send(code), await send(code), await send('someone-else'), await send('')], [200, 200, 410, 410]);
  ok('the same Open button again within 15 s → page again; any other attempt → used');
  await page.evaluate(() => window.SHOYO.refresh()); await page.waitForTimeout(300);
  assert.match(await page.textContent('#sl'), /Riya[\s\S]*Opened/);

  // ── DSA tracker 修 ────────────────────────────────────────────────────
  await page.goto(BASE + '/'); await page.waitForSelector('#list .habit');
  await page.evaluate(() => { window.__samePage = 1; });
  await page.click('#dsaBtn');
  await page.waitForSelector('.dsa .dhero');
  assert.equal(new URL(page.url()).pathname, '/dsa');
  assert.equal(await page.evaluate(() => window.__samePage), 1, 'opens in place, so music keeps playing');
  assert.equal(await page.isVisible('.dsa .dempty [data-act=new]'), true);
  await shot(page, 'dsa-empty');
  ok('one click on 修 opens the DSA page in place; with no sheets it offers to add one');

  await page.click('.dsa .dempty [data-act=new]');
  await page.waitForSelector('#nf');
  await page.click('#nf [data-pre="NeetCode 150"]');
  await page.check('#nf [name=dl]');
  const d20 = await page.evaluate(() => new Date(Date.parse(window.SHOYO.state.today) + 20 * 864e5).toISOString().slice(0, 10));
  await page.fill('#nf [name=date]', d20);
  await page.click('#nf [type=submit]');
  await page.waitForSelector('#sheet #go');
  assert.match(await page.textContent('#sheet'), /cannot be undone/);
  await shot(page, 'dsa-deadline-confirm');
  await page.click('#sheet #go');
  await page.waitForFunction(() => window.SHOYO.state.dsa.sheets.length === 1);
  const nc = (await state()).dsa.sheets[0];
  assert.deepEqual([nc.name, nc.total, new Date(nc.deadlineAt + 19800000).toISOString().slice(0, 16)], ['NeetCode 150', 150, `${d20}T23:59`]);
  ok('new sheet with a deadline: preset, date in IST, a permanent-warning step, saved');

  assert.equal((await post(`/api/admin/dsa/sheets/${nc.id}/deadline`, { deadlineAt: Date.now() + 90 * 864e5, confirm: 'PERMANENT' })).status, 409);
  assert.equal((await post(`/api/admin/dsa/sheets/${nc.id}/total`, { total: 100 })).status, 400);
  assert.equal((await post(`/api/admin/dsa/sheets/${nc.id}/delete`, {})).status, 409);
  assert.equal((await post('/api/admin/dsa/sheets', { name: 'Past', total: 5, deadlineAt: Date.now() - 1000, confirm: 'PERMANENT' })).status, 400);
  assert.equal((await post('/api/admin/dsa/sheets', { name: 'Unconfirmed', total: 5, deadlineAt: Date.now() + 864e5 })).status, 400);
  ok('a deadline can never be changed or removed; totals only go up; past or unconfirmed deadlines refused');

  const oops = await post('/api/admin/dsa/sheets', { name: 'Oops', total: 10 });
  await page.evaluate(() => window.SHOYO.refresh());
  await page.click('[data-tab=sheets]');
  await page.click(`li[data-act=open][data-id="${oops.body.id}"]`);
  await page.click('[data-act=del]'); await page.click('[data-act=del]');
  await page.waitForFunction((id) => !window.SHOYO.state.dsa.sheets.some((s) => s.id === id), oops.body.id);
  await page.click(`li[data-act=open][data-id="${nc.id}"]`);
  assert.match(await page.textContent('#sd'), /Locked/);
  assert.equal(await page.$('#sd [data-act=del]'), null);
  await shot(page, 'dsa-sheet');
  ok('a sheet with no deadline and nothing logged can be deleted; a locked one offers no delete');

  const solve = await post('/api/admin/habits', { name: 'Solve', icon: '🧠', startDay: (await state()).today, weekdays: 127, confirm: 'PERMANENT' });
  await page.evaluate(() => window.SHOYO.refresh());
  await page.click('[data-tab=today]');
  await page.click('[data-act=target]');
  await page.fill('#tf [name=target]', '3');
  await page.selectOption('#tf [name=habit]', String(solve.body.id));
  await page.click('#tf [type=submit]');
  await page.waitForFunction(() => window.SHOYO.state.dsa.target === 3);
  await page.click('[data-act=step][data-d="1"]');
  await page.click('[data-act=log]');
  assert.equal(await page.textContent('.dnum b'), '2'); // counted at once
  await page.waitForFunction(() => window.SHOYO.state.dsa.log.some((x) => x.id > 0 && x.n === 2));
  await page.click('[data-act=details]'); await page.waitForSelector('#qf');
  await page.fill('#qf [name=link]', 'https://leetcode.com/problems/two-sum/');
  assert.deepEqual([await page.inputValue('#qf [name=title]'), await page.inputValue('#qf [name=site]')], ['Two Sum', 'LeetCode']);
  await page.fill('#qf [name=topic]', 'Hashing'); await page.click('#qf [data-lv=easy]'); await page.fill('#qf [name=minutes]', '12');
  await page.click('#qf [type=submit]');
  await page.waitForFunction(() => (window.SHOYO.state.habits.find((h) => h.name === 'Solve') || {}).doneToday === true, null, { timeout: 8000 });
  // Every habit on the home screen shows a line icon, none an emoji (Solve was made with 🧠).
  const homeIcons = await page.evaluate(() => [...document.querySelectorAll('#list .habit .ico')].map((x) => ({ svg: !!x.querySelector('svg'), text: x.textContent.trim() })));
  assert.ok(homeIcons.length >= 3 && homeIcons.every((x) => x.svg && !x.text), JSON.stringify(homeIcons));
  assert.equal(await page.evaluate(() => window.HICONS.key(window.SHOYO.state.habits.find((h) => h.name === 'Solve'))), 'brain');
  assert.match(await page.textContent('#toast'), /Solve is kept for today/);
  await page.waitForTimeout(1500);
  const sd5 = await state();
  const two = sd5.dsa.log.find((x) => x.title === 'Two Sum');
  assert.deepEqual([sd5.dsa.days[sd5.today], two.topic, two.level, two.site, two.minutes, two.link], [3, 'Hashing', 'easy', 'LeetCode', 12, 'https://leetcode.com/problems/two-sum/']);
  assert.equal(sd5.habits.find((h) => h.name === 'Solve').doneToday, true);
  assert.equal(sd5.dsa.sheets.find((s) => s.id === nc.id).solved, 3);
  await shot(page, 'dsa-today');
  ok('log +2, then a question with details (a pasted link fills name and platform); the target ticks the linked habit');

  await page.click(`[data-act=undo][data-id="${two.id}"]`);
  assert.equal(await page.textContent('.dnum b'), '2');
  await page.waitForTimeout(1200);
  const sd6 = await state();
  assert.deepEqual([sd6.dsa.days[sd6.today], sd6.dsa.log.some((x) => x.id === two.id), sd6.dsa.sheets.find((s) => s.id === nc.id).solved], [2, false, 2]);
  assert.equal((await post('/api/dsa/undo', { id: two.id })).status, 404);
  ok('undo within 2 minutes removes a log everywhere; undoing it again is refused');

  const badLogs = [];
  for (const b of [{ sheetId: nc.id, n: 51 }, { sheetId: 99999 }, { sheetId: nc.id, link: 'javascript:alert(1)' }, { sheetId: nc.id, level: 'insane' }, { sheetId: nc.id, minutes: 9999 }]) badLogs.push((await post('/api/dsa/log', b)).status);
  assert.deepEqual(badLogs, [400, 404, 400, 400, 400]);
  assert.equal(await page.evaluate(() => fetch('/api/dsa/report?from=2026-01-01&to=2026-06-30').then((r) => r.status)), 400);
  ok('bad logs refused (too many, unknown sheet, unsafe link, unknown difficulty, minutes); reports capped at 62 days');

  await page.click('[data-tab=reports]'); await page.waitForSelector('.chart svg');
  const rp = await page.evaluate(() => ({ bars: document.querySelectorAll('.chart .mk').length, target: !!document.querySelector('.chart .tl'), solved: document.querySelector('.tiles b').textContent, table: document.querySelectorAll('table.sr tr').length > 1 }));
  assert.deepEqual(rp, { bars: 1, target: true, solved: '2', table: true });
  await page.hover('.chart .hit[data-i="' + (await page.evaluate(() => (new Date(Date.parse(window.SHOYO.state.today)).getUTCDay() + 6) % 7)) + '"]');
  assert.match(await page.textContent('.chart .tip'), /2 solved/);
  await shot(page, 'dsa-reports-week');
  await page.click('[data-act=kind][data-k=month]'); await page.waitForSelector('.heat .td');
  assert.match(await page.getAttribute('.heat .td', 'class'), /l4/);
  await shot(page, 'dsa-reports-month');
  ok('reports: this week as bars with the target line and tooltips, this month as a heatmap');

  // ── a page opened with older numbers: a hold works before the latest arrive ──
  await post('/api/admin/habits', { name: 'Early', icon: '🌅', startDay: (await state()).today, weekdays: 127, confirm: 'PERMANENT' });
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', storageState: await ctx.storageState() });
  const sp = await sctx.newPage(); watch(sp, 'stale');
  let stateCalls = 0;
  await sp.route('**/api/state', async (r) => { stateCalls++; await new Promise((x) => setTimeout(x, 2500)); r.continue().catch(() => {}); });
  await sp.route(BASE + '/', async (r) => { // as if from the copy kept on the device, 20 s old
    const res = await r.fetch();
    r.fulfill({ response: res, body: (await res.text()).replace(/"now":(\d+)/, (_, n) => `"now":${+n - 20000}`) });
  });
  await sp.goto(BASE + '/');
  await sp.waitForSelector('#list .habit');
  assert.equal(await sp.evaluate(() => 'stale' in document.documentElement.dataset), true);
  for (let i = 0; i < 4 && !(await sp.isVisible('.habit:has-text("Early") .chk')); i++) { await sp.keyboard.press('ArrowRight'); await sp.waitForTimeout(500); }
  const eb = await sp.locator('.habit:has-text("Early") .chk').boundingBox();
  await sp.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2); await sp.mouse.down(); await sp.waitForTimeout(800); await sp.mouse.up();
  assert.doesNotMatch(await sp.textContent('#toast'), /Syncing/);
  assert.equal(await sp.locator('.habit:has-text("Early")').getAttribute('class').then((c) => c.includes('done')), true);
  await sp.waitForFunction(() => !('stale' in document.documentElement.dataset), null, { timeout: 10000 });
  await sp.waitForTimeout(2500);
  assert.equal(await sp.locator('.habit:has-text("Early")').getAttribute('class').then((c) => c.includes('done')), true);
  assert.equal((await state()).habits.find((h) => h.name === 'Early').doneToday, true);
  assert.ok(stateCalls <= 2, `state fetched ${stateCalls} times`);
  await sctx.close();
  ok('a page opened with older numbers: a hold works before the latest arrive and stays done after');
  await page.goto(BASE + '/admin'); await page.waitForSelector('.admin .tabs');
  await page.click('[data-tab=share]'); await page.waitForSelector('#ol');

  // ── owner link ───────────────────────────────────────────────────────
  await page.click('#ol');
  await page.waitForSelector('#lnk');
  const ownerUrl = await page.inputValue('#lnk');
  assert.match(ownerUrl, /\/o\/[A-Za-z0-9_-]{43}$/);
  await page.click('[data-close]'); await page.waitForTimeout(400);
  assert.equal((await state()).access, 'admin', 'this device stays signed in after making the owner link');
  const octx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const op = await octx.newPage(); watch(op, 'owner-device');
  await op.goto(ownerUrl);
  await op.waitForSelector('#list .habit');
  assert.equal(await op.evaluate(() => window.SHOYO.state.access), 'owner');
  // A new device shows today's 期日 celebration once (the Kickoff event): close it first.
  await op.waitForTimeout(600); if (await op.isVisible('#cele')) await op.click('#celeOk');
  await op.click('#dsaBtn'); await op.waitForSelector('.dsa .dhero');
  await op.click('[data-act=log]');
  await op.waitForFunction(() => window.SHOYO.state.dsa.log.some((x) => x.id > 0 && x.n === 1));
  await op.click('[data-tab=sheets]'); await op.click('[data-act=new]');
  await op.waitForSelector('#sheet a[href="/admin?next=/dsa"]');
  ok('owner device: logs questions; adding a sheet asks for the Settings password');
  await op.keyboard.press('Escape'); await op.waitForTimeout(500);
  await op.click('.dsa .back'); await op.waitForSelector('#dash:not([hidden]) .habit');
  await op.click('#navBtn');
  await op.waitForSelector('input[name=password]');
  await op.fill('input[name=password]', PASSWORD); await op.click('button[type=submit]');
  await op.waitForSelector('.admin .tabs');
  ok('owner link signs in a new device; its settings still ask for the password');
  const toDsa = await fetch(BASE + '/login?next=/dsa', { method: 'POST', redirect: 'manual', headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=' + encodeURIComponent(PASSWORD) });
  const toEvil = await fetch(BASE + '/login?next=https://example.com/', { method: 'POST', redirect: 'manual', headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=' + encodeURIComponent(PASSWORD) });
  assert.deepEqual([new URL(toDsa.headers.get('location'), BASE).pathname, new URL(toEvil.headers.get('location'), BASE).href], ['/dsa', BASE + '/admin']);
  assert.match(await (await fetch(BASE + '/admin?next=/dsa')).text(), /action="\/login\?next=%2Fdsa"/);
  ok('the password page returns to the DSA page when asked to, and never to another site');
  await page.click('[data-tab=share]');
  await page.click('#so'); await page.click('#so'); await page.waitForTimeout(800);
  await op.goto(BASE);
  assert.match(await op.textContent('h1'), /private/);
  assert.equal((await state()).access, 'admin');
  await page.click('#ol'); await page.click('#ol'); await page.waitForSelector('#lnk');
  const ownerUrl2 = await page.inputValue('#lnk');
  await page.click('[data-close]');
  await op.goto(ownerUrl);
  assert.match(await op.textContent('h1'), /no longer works/);
  await op.goto(ownerUrl2);
  await op.waitForSelector('#list .habit');
  await octx.close();
  ok('sign out other devices works; a new owner link stops the old one');

  // ── mobile ───────────────────────────────────────────────────────────
  const storage = await ctx.storageState();
  for (const [name, dev] of [['iphone', devices['iPhone 13']], ['small', { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    const mctx = await browser.newContext({ ...dev, storageState: storage });
    const mp = await mctx.newPage(); watch(mp, name);
    await mp.goto(BASE); await mp.waitForTimeout(3000);
    assert.equal(await mp.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
    await shot(mp, `mobile-${name}`);
    await mp.tap('.habit:has-text("DSA") .open'); await mp.waitForTimeout(1300);
    assert.equal(await mp.evaluate(() => { const s = document.getElementById('sheet'); return s.scrollHeight <= s.clientHeight + 1 && s.getBoundingClientRect().top >= 0; }), true);
    await shot(mp, `mobile-${name}-modal`);
    await mp.goto(BASE + '/admin'); await mp.waitForTimeout(1500);
    assert.equal(await mp.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
    await shot(mp, `mobile-${name}-admin`);
    // Every visible control on every tab (and both columns) must be inside the panel.
    const clipped = () => mp.evaluate(() => {
      const pr = document.getElementById('panel').getBoundingClientRect();
      return [...document.querySelectorAll('#panel button, #panel input, #panel select, #panel label.drop')]
        .filter((e) => e.offsetParent && e.getBoundingClientRect().height > 0)
        .filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > pr.bottom + 1 || r.top < pr.top - 1; })
        .map((e) => e.id || e.textContent.trim().slice(0, 20) || e.name);
    });
    for (const t of ['habits', 'rewards', 'themes', 'music', 'share']) {
      await mp.tap(`[data-tab=${t}]`); await mp.waitForTimeout(700);
      for (const sideIdx of [0, 1]) {
        if (await mp.$(`[data-side="${sideIdx}"]`)) { await mp.tap(`[data-side="${sideIdx}"]`); await mp.waitForTimeout(400); }
        assert.deepEqual(await clipped(), [], `${name} ${t} column ${sideIdx}: controls cut off`);
        if (t === 'habits' && sideIdx === 0 && await mp.isVisible('#stepNext')) {
          await mp.fill('#hf input[name=name]', 'Stretch');
          // The full icon set fits the phone screen without scrolling.
          await mp.tap('#icoMore'); await mp.waitForSelector('.icon-grid'); await mp.waitForTimeout(450);
          const grid = await mp.evaluate(() => { const g = document.querySelector('.icon-grid'), r = g.getBoundingClientRect(), last = g.lastElementChild.getBoundingClientRect(); return { n: g.children.length, fits: last.bottom <= innerHeight && r.top >= 0, scrolls: g.scrollHeight > g.clientHeight + 1 }; });
          assert.deepEqual(grid, { n: 37, fits: true, scrolls: false }, `${name} icon sheet`);
          await shot(mp, `mobile-${name}-icons`);
          await mp.tap('.icon-grid [data-k="lotus"]'); await mp.waitForSelector('.icon-grid', { state: 'detached' });
          await mp.tap('#stepNext'); await mp.waitForTimeout(300);
          assert.equal(await mp.isVisible('#create'), true);
          assert.deepEqual(await clipped(), [], `${name} habit form step 2: controls cut off`);
          await shot(mp, `mobile-${name}-admin-step2`);
        }
      }
      if (t === 'music' || t === 'share') await shot(mp, `mobile-${name}-${t}`);
    }
    await mp.goto(BASE + '/dsa'); await mp.waitForSelector('.dsa .dhero');
    assert.equal(await mp.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
    for (const t of ['today', 'sheets', 'reports']) {
      await mp.tap(`[data-tab=${t}]`); await mp.waitForTimeout(700);
      for (const sideIdx of [0, 1]) {
        if (await mp.$(`[data-side="${sideIdx}"]`)) { await mp.tap(`[data-side="${sideIdx}"]`); await mp.waitForTimeout(400); }
        assert.deepEqual(await clipped(), [], `${name} DSA ${t} column ${sideIdx}: controls cut off`);
      }
      await shot(mp, `mobile-${name}-dsa-${t}`);
    }
    await mctx.close();
  }
  ok('mobile (390×844 and 360×640): dashboard, modal, every admin tab and the DSA page fit, nothing cut off');

  assert.deepEqual(errors, []);
  ok('no JavaScript errors');
  await browser.close();
  console.log(`\n${results.length} checks passed`);
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
