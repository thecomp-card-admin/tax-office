// Tax Office service worker (from Comp Kit). Bump VERSION on every deploy so phones pick up changes.
// Navigations: network first, cache fallback (fresh when online, works offline).
// Other GET requests (same origin): cache first, refreshed in the background.
const VERSION = 'tax-office-v0.5.1';
const ASSETS = [
  './', './index.html', './app.js', './config.js', './copyins.js', './tax.css', './deputy.js',
  './echo/', './echo/index.html',
  './manifest.webmanifest',
  './kit/kit.css', './theme.css', './kit/store.js', './kit/fmt.js', './kit/pwa.js', './kit/backup.js', './kit/swipe.js', './kit/look.js', './kit/account.js', './kit/sync.js', './kit/account-ui.js',
  './demo/seed.json',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('tax-office-v') === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) { return r || caches.match('./index.html'); });
    }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    const net = fetch(req).then(function (res) {
      if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
