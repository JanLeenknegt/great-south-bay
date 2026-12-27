// Makes the app open without a signal. App files: network first, saved copy when that fails or is
// slow. Forecast, tide and schedule data are not touched here: the app keeps its own last good copy.

const CACHE = 'gsb-v1';
const SHELL = ['./', 'app.js', 'panel.js', 'session.js', 'ui.js', 'styles.css', 'manifest.webmanifest',
  'lib/time.js', 'lib/ferry.js', 'lib/plan.js', 'lib/conditions.js', 'icons/icon-192.png', 'icons/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gsb-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const net = fetch(req).then((r) => { if (r.ok) cache.put(req, r.clone()); return r; });
  net.catch(() => {});
  const slow = new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3000));
  try { return await Promise.race([net, slow]); }
  catch { return (await cache.match(req, { ignoreSearch: true })) ?? net; }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE), hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) cache.put(req, r.clone());
  return r;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(cacheFirst(e.request));
  else if (url.origin === location.origin && !url.pathname.includes('/data/')) e.respondWith(networkFirst(e.request));
});
