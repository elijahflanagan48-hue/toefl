/* NOEON TOEFL service worker. The whole app shell (page, code, styles, fonts) is stored on the device, so the app opens without waiting for the network;
   data and audio always come from the network. The build writes the version and the file list here: a new build installs itself in the background,
   and the page switches to it at a quiet moment (main.js). Only same-origin GET requests are touched; API calls (other origin) never are. */
const VERSION = '__VERSION__', FILES = [/*__FILES__*/];
const SHELL = 'shell-' + VERSION, ICONS = 'icons-1';

self.addEventListener('install', e => {
  // all or nothing: if one file is missing, the previous version stays
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['./', './manifest.webmanifest', ...FILES].map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== ICONS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== self.location.origin) return;
  if (r.headers.has('range') || /\/audio\//.test(u.pathname)) return;      // audio: leave Range requests to the browser
  if (r.mode === 'navigate') { e.respondWith(caches.open(SHELL).then(c => c.match('./', { ignoreVary: true })).then(hit => hit || fetch(r))); return; }
  if (/\/assets\//.test(u.pathname)) { e.respondWith(caches.match(r, { ignoreVary: true }).then(hit => hit || fetch(r))); return; }
  if (/\/icons\//.test(u.pathname)) e.respondWith(caches.match(r, { ignoreVary: true }).then(hit => hit || fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(ICONS).then(c => c.put(r, cp)); } return res; })));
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
