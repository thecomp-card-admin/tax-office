// Offline-copy rules every app on this address must keep. Same file in every app; copy it from Comp Kit.
//  1. an update never deletes another app's saved copy, and does delete its own old one
//  2. a new version stores fresh files, not ones the browser still holds from before
//  3. a server error is never saved over a good page
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), BASE = '/app/';
const VERSION = /VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'))[1];
const OWN_OLD = VERSION.replace(/v[\d.]+$/, 'v0.0.1');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
let hits = 0, broken = false, failed = 0;
const server = http.createServer(function (req, res) {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><title>blank</title>'); }
  let rel = decodeURIComponent(u.pathname.slice(BASE.length)); if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, rel);
  if (broken && rel === 'index.html') { res.writeHead(500, { 'Content-Type': 'text/html' }); return res.end('<!doctype html>server error'); }
  if (!u.pathname.startsWith(BASE) || !file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(file);
  if (rel === 'kit/kit.css') body = body + '\n/*copy ' + (++hits) + '*/';
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); // what GitHub Pages sends
  res.end(body);
});
function check(name, ok, more) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || !more ? '' : ' (' + more + ')')); if (!ok) failed++; }
(async function () {
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  const at = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const page = await (await browser.newContext()).newPage();
  await page.goto(at + '/blank');
  await page.evaluate(async function (a) {
    await (await caches.open('another-app-v1')).put('/another/', new Response('theirs'));
    await (await caches.open(a.old)).put(a.base + 'gone', new Response('old'));
    await (await fetch(a.base + 'kit/kit.css')).text(); // the browser now holds copy 1 for ten minutes
  }, { old: OWN_OLD, base: BASE });
  await page.goto(at + BASE);
  await page.evaluate(async function () { // wait until the new worker has finished taking over
    for (let i = 0; i < 200; i++) { const r = await navigator.serviceWorker.getRegistration(); if (r && r.active && r.active.state === 'activated') return; await new Promise(function (ok) { setTimeout(ok, 100); }); }
    throw new Error('the service worker never took over');
  });
  const seen = await page.evaluate(async function (a) {
    const css = await (await caches.open(a.v)).match(a.base + 'kit/kit.css');
    return { keys: await caches.keys(), css: css ? (await css.text()).slice(-20) : '' };
  }, { v: VERSION, base: BASE });
  check("another app's saved copy survives an update", seen.keys.includes('another-app-v1'), seen.keys.join(', '));
  check('its own old copy is deleted', !seen.keys.includes(OWN_OLD), seen.keys.join(', '));
  check('a new version stores fresh files', seen.css && !/copy 1\*/.test(seen.css), seen.css.trim());
  await page.waitForFunction(function () { return !!navigator.serviceWorker.controller; }, null, { timeout: 20000 });
  await page.reload();
  broken = true;
  await page.reload().catch(function () {});
  await page.waitForTimeout(400);
  const kept = await page.evaluate(async function (a) { const r = await (await caches.open(a.v)).match(a.base); return r ? r.status : 0; }, { v: VERSION, base: BASE });
  check('a server error is not saved over the good page', kept === 200, 'saved status ' + kept);
  await browser.close(); server.close();
  console.log(failed ? failed + ' failed' : 'all offline-copy checks passed');
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
