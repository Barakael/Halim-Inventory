/* Minimal service worker — enables installable PWA shell. */
const CACHE = 'haslim-shell-v3';
const PRECACHE = ['/login', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never intercept API — session expiry must hit the server.
  if (url.pathname.startsWith('/api/')) return;
  // Navigations: network-only so expired sessions land on /login (not stale dashboard).
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/login'))
    );
    return;
  }
  event.respondWith(
    fetch(req).catch(() => caches.match(req).then((hit) => hit || caches.match('/login')))
  );
});
