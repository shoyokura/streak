// SHOYO music: several tracks, gapless and endless, streamed in 10-second pieces.
// Each track is one continuous AAC encode cut into fMP4 pieces, appended back to
// back with Media Source Extensions (sequence mode), so there is no gap between
// pieces, and every track shares one format so tracks chain without a gap too.
// Each visit: a random track (or the pinned one) from a random point. Only ~30 s
// is fetched ahead (saves mobile data) and played audio is dropped.
const AHEAD = 30;
const CODEC = 'audio/mp4; codecs="mp4a.40.2"';

function prefs() {
  try { return { vol: 0.6, muted: false, last: '', ...JSON.parse(localStorage.getItem('shoyo.music') || '{}') }; }
  catch { return { vol: 0.6, muted: false, last: '' }; }
}
const save = (p) => { try { localStorage.setItem('shoyo.music', JSON.stringify(p)); } catch {} };

// The next visit's starting piece is chosen in advance and kept on this device,
// so music starts from local storage instead of waiting on the network.
const KEEP = 'shoyo-music-start';
const store = () => ('caches' in window ? caches.open(KEEP).catch(() => null) : Promise.resolve(null));
async function kept(url) {
  try { const c = await store(); return c && (await c.match(url)); } catch { return null; }
}
async function fetchBuf(url, tries = 3) {
  const hit = await kept(url);
  if (hit) return hit.arrayBuffer();
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return await r.arrayBuffer(); }
    catch (e) { if (i >= tries) throw e; await new Promise((res) => setTimeout(res, 800 * 2 ** i)); }
  }
}
const manifests = new Map();
function manifest(t) {
  if (!manifests.has(t.id)) {
    const url = t.base + 'manifest.json';
    manifests.set(t.id, kept(url).then((hit) => hit || fetch(url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch((e) => { manifests.delete(t.id); throw e; }));
  }
  return manifests.get(t.id);
}
// Pick where the next visit starts, download those few small files (about 80 KB)
// and keep only them.
async function prepareNext(lib, p) {
  try {
    const c = await store(); if (!c) return;
    const track = lib.first(p.last); if (!track) return;
    const man = await manifest(track);
    const at = Math.floor(Math.random() * man.count);
    const urls = [track.base + 'manifest.json', track.base + man.init, seg(track, at)];
    for (const u of urls) { if (!(await c.match(u))) { const r = await fetch(u); if (!r.ok) return; await c.put(u, r); } }
    for (const req of await c.keys()) if (!urls.includes(new URL(req.url).pathname)) await c.delete(req);
    p.next = { id: track.id, at }; save(p);
  } catch { /* next visit simply starts from the network */ }
}
const seg = (t, i) => t.base + String(i).padStart(3, '0') + '.m4s';

// The library: which tracks exist and how to pick the next one.
function library(state) {
  const lib = { tracks: [], mode: 'random', fixed: '' };
  lib.set = (s) => {
    lib.tracks = (s.tracks || []).filter((t) => t.status === 'live');
    lib.mode = s.settings?.musicMode === 'fixed' ? 'fixed' : 'random';
    lib.fixed = s.settings?.musicId || '';
  };
  lib.byId = (id) => lib.tracks.find((t) => t.id === id);
  lib.pinned = () => (lib.mode === 'fixed' ? lib.byId(lib.fixed) : null);
  lib.random = (not) => {
    const pool = lib.tracks.filter((t) => t.id !== not);
    const from = pool.length ? pool : lib.tracks;
    return from[Math.floor(Math.random() * from.length)];
  };
  lib.first = (last) => lib.pinned() || lib.random(last);
  // At the end of a track: the pinned track (or a lone track) loops,
  // otherwise another random track follows.
  lib.after = (cur) => {
    const pin = lib.pinned();
    if (pin) return pin;
    if (lib.tracks.length < 2) return lib.byId(cur.id) || lib.tracks[0] || cur;
    return lib.random(cur.id);
  };
  lib.set(state);
  return lib;
}

function msePlayer(audio, MS, lib, first, hooks, startAt = null) {
  const ms = new MS();
  if (window.ManagedMediaSource && MS === window.ManagedMediaSource) audio.disableRemotePlayback = true;
  audio.src = URL.createObjectURL(ms);
  let sb = null, busy = false;
  // cur: the track being appended. marks: where on the timeline each track begins.
  let cur = null, marks = [];
  let firstReady;
  const ready = new Promise((r) => { firstReady = r; });
  let pending = { track: first, at: startAt, done: firstReady };
  const opened = new Promise((resolve) => ms.addEventListener('sourceopen', () => {
    sb = ms.addSourceBuffer(CODEC);
    sb.mode = 'sequence';
    resolve();
  }, { once: true }));

  function op(fn) {
    return new Promise((res, rej) => {
      const done = () => { sb.removeEventListener('error', bad); res(); };
      const bad = () => { sb.removeEventListener('updateend', done); rej(new Error('append failed')); };
      sb.addEventListener('updateend', done, { once: true });
      sb.addEventListener('error', bad, { once: true });
      fn(sb);
    });
  }
  const end = () => {
    const b = sb.buffered, t = audio.currentTime;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.3 && b.end(i) > t) return b.end(i);
    return b.length ? Math.max(t, b.end(b.length - 1)) : t;
  };
  const ahead = () => end() - audio.currentTime;

  async function begin({ track, at, cut }) {
    const man = await manifest(track);
    const start = at ?? Math.floor(Math.random() * man.count);
    const init = await fetchBuf(track.base + man.init);
    let t0 = end();
    if (cut) {
      // Switching mid-track: drop what is buffered ahead and continue from here.
      const from = Math.min(t0, audio.currentTime + 0.25);
      if (t0 > from + 0.05) await op((s) => s.remove(from, Infinity));
      sb.timestampOffset = from;
      t0 = from;
    }
    await op((s) => s.appendBuffer(init));
    cur = { track, man, next: start };
    marks.push({ at: t0, track, dipped: !!cut });
    marks = marks.slice(-4);
  }

  async function pump() {
    if (busy || !sb || ms.readyState !== 'open') return;
    busy = true;
    try {
      for (;;) {
        if (pending) {
          const p = pending; pending = null;
          await begin(p);
          p.done?.();
        }
        if (ahead() >= AHEAD) break;
        const i = cur.next;
        const buf = await fetchBuf(seg(cur.track, i));
        if (pending?.cut) continue;                    // a switch came in while fetching
        const b = sb.buffered;
        if (b.length && audio.currentTime - b.start(0) > 90) await op((s) => s.remove(b.start(0), audio.currentTime - 20));
        try { await op((s) => s.appendBuffer(buf)); }
        catch { await op((s) => s.remove(0, Math.max(0.1, audio.currentTime - 5))); break; }
        if (i + 1 < cur.man.count) { cur.next = i + 1; continue; }
        const nxt = lib.after(cur.track);
        if (nxt.id === cur.track.id) cur.next = 0;          // loop: the seam is crossfaded in the encode
        else pending = { track: nxt, at: 0, cut: false };   // chain the next track, no gap
      }
    } catch { /* network hiccup: try again on the next tick */ }
    busy = false;
  }

  // Report the track under the playhead, and dip softly at a change of track.
  let shown = null;
  function watch() {
    const t = audio.currentTime;
    let m = null;
    for (const x of marks) if (x.at <= t + 0.05) m = x;
    if (m && m.track !== shown) { shown = m.track; hooks.now(m.track); }
    const up = marks.find((x) => !x.dipped && x.at > t && x.at - t < 1.4);
    if (up) { up.dipped = true; hooks.dip(up.at - t); }
  }
  audio.addEventListener('timeupdate', () => { watch(); pump(); });
  setInterval(() => { if (!audio.paused) { watch(); pump(); } }, 250);

  return {
    audio,
    play: async () => { await opened; pump(); await ready; return audio.play(); },
    switchTo: async (track) => {
      await opened;
      await ready;
      await new Promise((r) => { pending = { track, at: null, cut: true, done: r }; pump(); });
    },
    current: () => shown || cur?.track,
  };
}

function hlsPlayer(audio, lib, first, hooks) {
  // Older iPhones: Safari's own HLS player streams the same pieces.
  let cur = null;
  function load(track) {
    cur = track;
    audio.src = track.base + 'index.m3u8';
    audio.loop = lib.after(track).id === track.id;
    audio.addEventListener('loadedmetadata', () => {
      if (isFinite(audio.duration)) audio.currentTime = Math.random() * Math.max(0, audio.duration - 30);
    }, { once: true });
    hooks.now(track);
  }
  audio.addEventListener('ended', () => { load(lib.after(cur)); audio.play().catch(() => {}); });
  load(first);
  return {
    audio,
    play: () => audio.play(),
    switchTo: async (track) => { load(track); },
    current: () => cur,
  };
}

export async function init({ wrap, btn, vol, skip, state }) {
  const p = prefs();
  const lib = library(state);
  if (!lib.tracks.length) { wrap.hidden = true; return; }
  // Start where the last visit prepared, if that song can still play here.
  const ready = p.next && lib.byId(p.next.id) && (!lib.pinned() || lib.pinned().id === p.next.id) ? p.next : null;
  const first = ready ? lib.byId(ready.id) : lib.first(p.last);
  const startAt = ready ? ready.at : null;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.volume = 0;

  let fade = 0;
  function fadeTo(target, ms = 1800) {
    cancelAnimationFrame(fade);
    const from = audio.volume, t0 = performance.now();
    return new Promise((res) => {
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms);
        audio.volume = Math.max(0, Math.min(1, from + (target - from) * k));
        k < 1 ? (fade = requestAnimationFrame(step)) : res();
      };
      fade = requestAnimationFrame(step);
    });
  }
  const hooks = {
    now(track) {
      p.last = track.id; save(p);
      btn.title = track.title;
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title, artist: 'SHOYO 翔陽',
          artwork: [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
        });
      }
      window.dispatchEvent(new CustomEvent('shoyo:track', { detail: track }));
    },
    async dip(secs) {
      if (p.muted || audio.paused) return;
      await fadeTo(0, Math.max(200, secs * 1000 - 100));
      setTimeout(() => { if (!p.muted) fadeTo(p.vol, 1600); }, 250);
    },
  };

  const MS = window.ManagedMediaSource || window.MediaSource;
  let player = null;
  if (MS && MS.isTypeSupported && MS.isTypeSupported(CODEC)) player = msePlayer(audio, MS, lib, first, hooks, startAt);
  else if (audio.canPlayType('application/vnd.apple.mpegurl')) player = hlsPlayer(audio, lib, first, hooks);
  if (!player) { wrap.hidden = true; return; }

  const t = new Audio(); t.volume = 0.5;
  if (t.volume !== 0.5) wrap.classList.add('novol'); // iOS: volume is hardware-only
  vol.value = Math.round(p.vol * 100);

  function ui() {
    const on = !audio.paused && !p.muted;
    wrap.classList.toggle('playing', on);
    if (skip) skip.hidden = lib.tracks.length < 2;
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Pause music' : 'Play music');
  }
  let armed = false;
  async function start() {
    if (p.muted) return ui();
    try { await player.play(); fadeTo(p.vol, 700); disarm(); }
    catch { arm(); }
    ui();
  }
  // Browsers block sound until you interact; start on the first touch/click/key.
  const onGesture = (e) => { if (wrap.contains(e.target)) return; disarm(); start(); };
  function arm() { if (armed) return; armed = true; for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, onGesture, true); }
  function disarm() { armed = false; for (const ev of ['pointerdown', 'keydown']) removeEventListener(ev, onGesture, true); }

  let switching = false;
  // Play a given track now (from a random point), or with no id another random one.
  async function switchTo(id) {
    const track = lib.byId(id) || lib.random(player.current()?.id);
    if (!track || switching) return false;
    switching = true;
    try {
      if (!audio.paused) await fadeTo(0, 350);
      await player.switchTo(track);
      p.muted = false; save(p);
      await player.play();
      disarm();
      fadeTo(p.vol, 1200);
      return true;
    } catch { arm(); return false; }
    finally { switching = false; ui(); }
  }

  btn.addEventListener('click', async () => {
    if (audio.paused || p.muted) { p.muted = false; save(p); await start(); }
    else { p.muted = true; save(p); ui(); await fadeTo(0, 400); audio.pause(); }
    ui();
  });
  skip?.addEventListener('click', () => switchTo(''));
  vol.addEventListener('input', () => {
    p.vol = vol.value / 100; save(p);
    cancelAnimationFrame(fade); audio.volume = p.vol;
    if (p.muted && p.vol > 0) { p.muted = false; save(p); start(); }
  });
  audio.addEventListener('play', ui);
  audio.addEventListener('pause', ui);
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => btn.click());
    navigator.mediaSession.setActionHandler('pause', () => btn.click());
    try { navigator.mediaSession.setActionHandler('nexttrack', () => switchTo('')); } catch {}
  }
  window.SHOYO_MUSIC = {
    audio, start, switchTo,
    current: () => player.current(),
    update(s) { lib.set(s); ui(); },
  };
  ui();
  start();
  // Once the music has been playing a little, get the next visit's start ready.
  let prepared = false;
  audio.addEventListener('timeupdate', () => {
    if (prepared || audio.currentTime < 6) return;
    prepared = true;
    (window.requestIdleCallback || setTimeout)(() => prepareNext(lib, p));
  });
}
