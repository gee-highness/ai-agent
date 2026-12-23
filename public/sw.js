// Minimal service worker: makes the app installable and shows a friendly page when the laptop cannot be reached.
// It never caches the app page itself (that page carries a per-start token).
const V = 'dsa-v3', OFFLINE = '/offline.html';
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll([OFFLINE, '/icon-192.png', '/manifest.webmanifest'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  if (r.mode === 'navigate') { e.respondWith(fetch(r).catch(() => caches.match(OFFLINE))); return; }
  if (/^\/(icon-|manifest)/.test(u.pathname)) e.respondWith(caches.match(r).then(m => m || fetch(r)));
});
