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
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => (k.startsWith('shoyo-static-') && k !== STATIC) || (k.startsWith('shoyo-pages') && k !== PAGES)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Pages: always fresh from the network; fall back to the last copy offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      // Only your own signed-in pages are kept for offline use; never a sign-in or closed page.
      if (res.ok && res.headers.get('x-shoyo-cache') === 'app') {
        const copy = res.clone();
        caches.open(PAGES).then((c) => c.put(url.pathname.startsWith('/admin') ? '/admin' : '/', copy));
      }
      return res;
    }).catch(() => caches.match(url.pathname.startsWith('/admin') ? '/admin' : '/').then((r) => r || caches.match('/'))));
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
