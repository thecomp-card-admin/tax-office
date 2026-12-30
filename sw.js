// Tax Office service worker (from Comp Kit). Bump VERSION on every deploy so phones pick up changes.
// Navigations: network first, cache fallback (fresh when online, works offline).
// Other GET requests (same origin): cache first, refreshed in the background.
const VERSION = 'tax-office-v0.6.0';
const ASSETS = [
  './', './index.html', './app.js', './config.js', './copyins.js', './tax.css', './deputy.js',
  './echo/', './echo/index.html',
  './manifest.webmanifest',
  './kit/kit.css', './theme.css', './kit/merge.js', './kit/store.js', './kit/fmt.js', './kit/pwa.js', './kit/backup.js', './kit/swipe.js', './kit/look.js', './kit/account.js', './kit/sync.js', './kit/account-ui.js',
  './demo/seed.json',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('tax-office-v') === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }).then(function () { moveOldPages(); }));
});

// A page in the background that still runs a version from before the 1.0 core can't answer this and never reloads by
// itself. Open the app fresh in it, without the old address's ?log=... so nothing is filed twice.
function moveOldPages() {
  return self.clients.matchAll({ type: 'window' }).then(function (list) {
    return Promise.all(list.map(function (c) {
      return new Promise(function (done) {
        const ch = new MessageChannel();
        const t = setTimeout(function () {
          if (c.visibilityState !== 'hidden' || !c.navigate) return done();
          const u = new URL(c.url), demo = u.searchParams.get('demo') === '1';
          c.navigate(u.origin + u.pathname + (demo ? '?demo=1' : '')).then(done, done);
        }, 4000);
        ch.port1.onmessage = function () { clearTimeout(t); done(); };
        c.postMessage({ type: 'comp-kit?' }, [ch.port2]);
      });
    }));
  }).catch(function () {});
}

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
