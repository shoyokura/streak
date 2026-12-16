// SHOYO service worker: instant repeat loads and a read-only offline view.
// Check-ins always need the network: the server's clock decides the day.
const VERSION = '__VERSION__';
const STATIC = `shoyo-static-${VERSION}`;
// Saved pages belong to one version: a page is only ever shown together with
// the scripts it was built with.
const PAGES = `shoyo-pages-${VERSION}`;
const mine = async (res) => res.ok && res.headers.get('x-shoyo-cache') === 'app' && (await res.clone().text()).includes(`data-v="${VERSION}"`);
const PRECACHE = __PRECACHE__;
// A page served from the copy kept here is marked, so it always asks for the
// latest numbers (however recently the copy was saved).
const kept = async (res) => new Response((await res.text()).replace('<html ', '<html data-kept '), { status: res.status, statusText: res.statusText, headers: res.headers });

// An update downloads its files only once open pages have their wallpaper
// and music (they answer "ready"), or after 15 s, so it never slows what you
// see and hear first. With no page open it goes straight ahead.
async function pagesReady() {
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!open.length || typeof BroadcastChannel === 'undefined') return;
  await new Promise((done) => {
    const ch = new BroadcastChannel('shoyo-sw');
    const end = () => { clearTimeout(t); ch.close(); done(); };
    const t = setTimeout(end, 15000);
    ch.onmessage = (m) => { if (m.data === 'ready') end(); };
    ch.postMessage('ready?');
  });
}
self.addEventListener('install', (e) => {
  e.waitUntil(pagesReady().then(() => caches.open(STATIC)).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Keep the previous version's files one more round: a page saved before this
  // update can still load the scripts it was built with.
  e.waitUntil(caches.keys().then(async (ks) => {
    const meta = await caches.open('shoyo-meta');
    const before = await meta.match('/__version').then((r) => (r ? r.text() : null));
    const keep = new Set([STATIC, before]);
    await meta.put('/__version', new Response(STATIC));
    await Promise.all(ks.filter((k) => k.startsWith('shoyo-static-') && !keep.has(k)).map((k) => caches.delete(k)));
    await Promise.all(ks.filter((k) => k.startsWith('shoyo-pages') && k !== PAGES).map((k) => caches.delete(k)));
  }).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Pages: your own signed-in pages open instantly from the copy kept on this
  // device, while a fresh copy is fetched for next time (the page itself asks
  // for the latest numbers straight away). Sign-in, closed and link pages always
  // come from the network and are never kept.
  if (req.mode === 'navigate') {
    // /dsa is the same page as / (it shows another view of the same numbers).
    // A sign-in that returns somewhere (?next=) always comes from the network.
    const key = url.searchParams.has('next') ? null : url.pathname === '/' || url.pathname === '/dsa' ? '/'
      : (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) ? '/admin' : null;
    const net = fetch(req).then(async (res) => {
      if (key) {
        const c = await caches.open(PAGES);
        if (await mine(res)) await c.put(key, res.clone());
        else await c.delete(key); // signed out, settings locked again, or a newer version (kept after this one updates)
      }
      return res;
    });
    const offline = () => caches.match('/', { cacheName: PAGES }).then((r) => (r ? kept(r) : Response.error()));
    if (!key) { e.respondWith(net.catch(offline)); return; }
    e.respondWith(caches.open(PAGES).then((c) => c.match(key)).then((hit) => {
      if (hit) { e.waitUntil(net.catch(() => {})); return kept(hit); }
      return net.catch(offline);
    }));
    return;
  }
  // Immutable files (hashed names): cache first.
  if (/^\/(assets|fonts|icons)\//.test(url.pathname) || /^\/wallpapers\/.+\.webp$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(STATIC).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
  // Video, music (range requests) and the API go straight to the network.
});

// After a change (a tick, a new theme...) the page asks for fresh saved copies.
self.addEventListener('message', (e) => {
  if (e.data !== 'refresh-pages') return;
  e.waitUntil((async () => {
    const c = await caches.open(PAGES);
    for (const key of ['/', '/admin']) {
      try { const r = await fetch(key, { credentials: 'same-origin' }); if (await mine(r)) await c.put(key, r); else await c.delete(key); } catch { /* next visit fetches it */ }
    }
  })());
});
