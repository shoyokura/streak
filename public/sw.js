// SHOYO service worker: instant repeat loads and a read-only offline view.
// Check-ins always need the network: the server's clock decides the day.
const VERSION = '__VERSION__';
const STATIC = `shoyo-static-${VERSION}`;
const PAGES = 'shoyo-pages-2'; // pages from before the site was private are dropped
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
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
    const key = url.pathname === '/' ? '/' : (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) ? '/admin' : null;
    const net = fetch(req).then(async (res) => {
      if (key) {
        const c = await caches.open(PAGES);
        if (res.ok && res.headers.get('x-shoyo-cache') === 'app') await c.put(key, res.clone());
        else await c.delete(key); // signed out, or settings locked again
      }
      return res;
    });
    if (!key) { e.respondWith(net.catch(() => caches.match('/', { cacheName: PAGES }).then((r) => r || Response.error()))); return; }
    e.respondWith(caches.open(PAGES).then((c) => c.match(key)).then((hit) => {
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net.catch(() => caches.match('/', { cacheName: PAGES }).then((r) => r || Response.error()));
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
