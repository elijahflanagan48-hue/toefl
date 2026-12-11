/* NOEON TOEFL service worker: the app shell works offline; data and audio always come from the network.
   Bump VERSION to drop old caches. Only same-origin GET requests are touched; API calls (other origin) never are. */
const VERSION = 'v5';
const SHELL = 'shell-' + VERSION, ASSETS = 'assets-' + VERSION;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== ASSETS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== self.location.origin) return;
  if (r.headers.has('range') || /\/audio\//.test(u.pathname)) return;      // audio: leave Range requests to the browser
  if (r.mode === 'navigate') {                                              // page: network, but a slow network falls back to the cached shell after 2.5 s
    e.respondWith((async () => {
      const cache = await caches.open(SHELL), cached = await cache.match('./');
      const net = fetch(r).then(res => { if (res.ok && !res.redirected && res.type === 'basic') cache.put('./', res.clone()); return res; });
      if (!cached) return net.catch(() => Response.error());
      return Promise.race([net, new Promise(ok => setTimeout(() => ok(cached), 2500))]).catch(() => cached);
    })());
    return;
  }
  if (/\/assets\//.test(u.pathname) || /\/icons\//.test(u.pathname)) {      // hashed build files: cache first
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(ASSETS).then(c => c.put(r, cp)); } return res; })));
  }
});

/* Web Push: show the message; a tap opens the screen it points to (in an open window of the app if there is one) */
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (x) { m = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || 'NOEON TOEFL', {
    body: m.body || '', tag: m.tag, renotify: !!m.tag, icon: './icons/icon-192.png', badge: './icons/icon-192.png', lang: 'ru',
    data: { url: m.url || '#/' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = String(e.notification.data?.url || '#/');
  const target = new URL(hash.startsWith('#') ? hash : '#/', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(c => c.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ nav: hash }); return w.focus(); }
    return self.clients.openWindow(target);
  })());
});
