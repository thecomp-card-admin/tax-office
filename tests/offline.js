// Tax Office smoke + offline test (Playwright, Chromium).
// Run: npm i -D playwright && npx playwright install chromium && node tests/offline.js
// Optional: CHROME=/path/to/chrome to use an existing browser binary.
// Serves the repo under /tax-office/ like GitHub Pages does.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const BASE = '/tax-office/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

function serve() {
  const srv = http.createServer(function (req, res) {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(BASE)) { res.writeHead(404); return res.end(); }
    p = path.join(ROOT, p.slice(BASE.length));
    if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(function (r) { srv.listen(0, '127.0.0.1', function () { r(srv); }); });
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' (' + detail + ')' : ''));
  if (!ok) failures++;
}

(async function () {
  const srv = await serve();
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const url = origin + BASE;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const errors = [];
  ctx.on('page', function (p) {
    p.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
    p.on('pageerror', function (e) { errors.push(String(e)); });
  });
  const page = await ctx.newPage();

  // 1. Install + precache.
  await page.goto(url);
  await page.waitForFunction(function () { return navigator.serviceWorker && navigator.serviceWorker.controller; }, null, { timeout: 15000 }).catch(function () {});
  await page.reload();
  await page.waitForFunction(function () { return !!navigator.serviceWorker.controller; }, null, { timeout: 15000 });
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const version = /VERSION = '([^']+)'/.exec(sw)[1];
  const assets = eval(/const ASSETS = (\[[\s\S]*?\]);/.exec(sw)[1]);
  const missing = assets.filter(function (a) { const f = a === './' ? 'index.html' : a.endsWith('/') ? a + 'index.html' : a; return !fs.existsSync(path.join(ROOT, f)); });
  check('every ASSETS entry exists on disk', missing.length === 0, missing.join(', '));
  const cached = await page.evaluate(async function (v) { const c = await caches.open(v); return (await c.keys()).length; }, version);
  check('SW precache count matches ASSETS', cached === assets.length, 'cache ' + cached + ' / assets ' + assets.length);

  const themed = await page.evaluate(function () { return [].some.call(document.styleSheets, function (s) { return /theme\.css$/.test(s.href || ''); }); });
  check('theme.css is linked', themed);

  // 2. Settings: rate 30/hr, cap 100.
  await page.goto(url + '#settings');
  await page.fill('#setRate', '30'); await page.fill('#setCap', '100');
  await page.click('#saveSettings');

  // 3. ?log=snooze logs once, strips the param, and dedupes within 60 s.
  await page.goto(url + '?log=snooze');
  await page.waitForSelector('#sList .item');
  const after = page.url();
  check('?log=snooze param stripped', !/log=/.test(after), after);
  await page.reload(); await page.waitForSelector('#sCount', { state: 'attached' });
  await page.goto(url + '?log=snooze'); await page.waitForSelector('#sCount', { state: 'attached' });
  const snoozes = await page.evaluate(function () { return JSON.parse(localStorage.getItem('tax-office:data')).data.log.filter(function (e) { return e.kind === 'snooze'; }).length; });
  check('snooze logged exactly once (reload + repeat)', snoozes === 1, String(snoozes));
  const total = await page.textContent('#total');
  check('total = 9 min x $30/hr = $4.50', total === '$4.50', total);

  // 4. Doom scroll entry.
  await page.goto(url + '#scroll');
  await page.fill('#scrollMin', '120'); await page.click('#scrollForm button[type=submit]');
  await page.goto(url + '#office');
  const total2 = await page.textContent('#total');
  check('total adds 120 scroll min ($60)', total2 === '$64.50', total2);

  // 4b. Screen Time paths: ?log=scroll from the nightly Shortcut, same day replaces, backfill paste.
  const sb = await ctx.newPage();
  await sb.goto(url + '?demo=1&log=scroll&min=95'); await sb.waitForSelector('#dList');
  check('?log=scroll param stripped', !/log=|min=/.test(sb.url()), sb.url());
  await sb.goto(url + '?demo=1&log=scroll&min=1h%2010m'); await sb.waitForSelector('#dList');
  const sc = await sb.evaluate(function () {
    const d = JSON.parse(sessionStorage.getItem('tax-office:demo') || localStorage.getItem('tax-office:demo') || 'null');
    return d;
  });
  const today = await sb.evaluate(function () { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); });
  const todays = sc && sc.data.log.filter(function (e) { return e.kind === 'scroll' && e.day === today; });
  check('nightly link: same day replaces (one entry, 70 min)', !!todays && todays.length === 1 && todays[0].min === 70, JSON.stringify(todays));
  await sb.goto(url + '?demo=1#scroll'); await sb.waitForSelector('#bfText');
  await sb.fill('#bfText', 'Date,Minutes\n2026-11-25, 3h 12m\n11/26/2026,145\n2026-11-27\t2:05\nnonsense line');
  await sb.click('#bfGo');
  const bfMsg = await sb.textContent('#bfMsg');
  check('backfill files 3 days, skips 1', /Filed 3 days/.test(bfMsg) && /Skipped 1/.test(bfMsg), bfMsg);
  const bf = await sb.evaluate(function () { const d = JSON.parse(sessionStorage.getItem('tax-office:demo')); return d.data.log.filter(function (e) { return e.kind === 'scroll' && e.day >= '2026-11-25' && e.day <= '2026-11-27'; }).map(function (e) { return e.day + '=' + e.min; }).join(','); });
  check('backfill minutes parsed (192, 145, 125)', bf === '2026-11-25=192,2026-11-26=145,2026-11-27=125', bf);
  await sb.close();

  // 5. Offline reload of both routes.
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('#total', { state: 'attached' });
  check('offline reload: main page renders', (await page.textContent('#total')) === '$64.50');
  const echo = await ctx.newPage();
  await echo.setViewportSize({ width: 1280, height: 800 });
  await echo.goto(url + 'echo/'); await echo.waitForSelector('#spent');
  await echo.click('[data-amt="25"]'); await echo.click('[data-amt="100"]');
  const spent = await echo.textContent('#spent');
  check('offline /echo: taps log spend', spent === '$125', spent);
  check('/echo over cap shows red', (await echo.getAttribute('#g', 'data-level')) === 'red');
  const fits = await echo.evaluate(function () { return document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1; });
  check('/echo fits 1280x800 without scrolling', fits);
  await page.reload(); await page.waitForSelector('#total', { state: 'attached' });
  check('over-cap $25 stays out of the total by default', (await page.textContent('#total')) === '$64.50', await page.textContent('#total'));
  check('Office meter says "not in total"', /not in total/.test(await page.textContent('#mOverSub')), await page.textContent('#mOverSub'));
  await ctx.setOffline(false);

  // 5b. Hobby allowance: count-over setting + monthly estimate (larger of logged and estimate, never both).
  await page.goto(url + '#settings'); await page.check('#setCountOver'); await page.click('#saveSettings');
  await page.goto(url + '#office');
  check('count-over on: $25 over cap joins the total', (await page.textContent('#total')) === '$89.50', await page.textContent('#total'));
  await page.goto(url + '#spend'); await page.fill('#estAmt', '300'); await page.click('#estForm button[type=submit]');
  await page.goto(url + '#office');
  check('estimate $300 > logged $125: over = $200', (await page.textContent('#total')) === '$264.50', await page.textContent('#total'));
  await page.goto(url + '#spend');
  check('spend tab says the gauge uses the estimate', /uses your estimate/.test(await page.textContent('#estText')), await page.textContent('#estText'));
  await page.fill('#estAmt', '50'); await page.click('#estForm button[type=submit]');
  await page.goto(url + '#office');
  check('estimate $50 < logged $125: logged wins, no double count', (await page.textContent('#total')) === '$89.50', await page.textContent('#total'));
  await page.goto(url + '#spend'); await page.fill('#estAmt', '0'); await page.click('#estForm button[type=submit]');
  await page.goto(url + '#settings'); await page.uncheck('#setCountOver'); await page.click('#saveSettings');
  const est = await page.evaluate(function () { return JSON.parse(localStorage.getItem('tax-office:data')).data; });
  check('estimate cleared + setting saved off', Object.keys(est.est || {}).length === 0 && est.settings.countOver === false, JSON.stringify({ est: est.est, c: est.settings.countOver }));
  check('scroll entries use a fixed id per day (sync-ready)', est.log.filter(function (e) { return e.kind === 'scroll'; }).every(function (e) { return e.id === 'scroll-' + e.day; }));

  // 5c. Backfill link: ?log=scroll&batch=day:min,...
  const bt = await ctx.newPage();
  await bt.goto(url + '?demo=1&log=scroll&batch=2026-11-20:100,2026-11-21:1h%2010m,junk,2026-11-22:0,'); await bt.waitForSelector('#dList');
  check('?log=scroll&batch= param stripped', !/log=|batch=/.test(bt.url()), bt.url());
  const bb = await bt.evaluate(function () { const d = JSON.parse(sessionStorage.getItem('tax-office:demo')); return d.data.log.filter(function (e) { return e.kind === 'scroll' && e.day >= '2026-11-20' && e.day <= '2026-11-22'; }).map(function (e) { return e.day + '=' + e.min; }).join(','); });
  check('batch files 2 good days, skips junk and 0', bb === '2026-11-20=100,2026-11-21=70', bb);
  await bt.goto(url + '?demo=1&log=scroll&batch=2026-11-20:110'); await bt.waitForSelector('#dList');
  const bb2 = await bt.evaluate(function () { const d = JSON.parse(sessionStorage.getItem('tax-office:demo')); return d.data.log.filter(function (e) { return e.kind === 'scroll' && e.day === '2026-11-20'; }).map(function (e) { return e.min; }).join(','); });
  check('batch: same day again replaces', bb2 === '110', bb2);
  const raw = '247Sports (1h 5m) | 3,917.097 sec\nSafari (26m) | 1,602.527 sec\ngoogle.com (19m) | 1,170.148 sec\njunk';
  await bt.goto(url + '?demo=1&log=scroll&day=2026-11-23#raw=' + encodeURIComponent(raw)); await bt.waitForSelector('#dList');
  const rw = await bt.evaluate(function () { const d = JSON.parse(sessionStorage.getItem('tax-office:demo')); return d.data.log.filter(function (e) { return e.kind === 'scroll' && e.day === '2026-11-23'; }).map(function (e) { return e.min; }).join(','); });
  check('raw activity: apps summed, website skipped (92)', rw === '92', rw);
  check('raw list stripped from address', !/raw=|log=/.test(bt.url()), bt.url());
  const many = '2026-11-12\nA (1m) | 60 sec\nB (1m) | 60 sec\n2026-11-13\nA (5m) | 300 sec\n2026-11-14\n';
  await bt.goto(url + '?demo=1&log=scroll#raw=' + encodeURIComponent(many)); await bt.waitForSelector('#dList');
  const mb = await bt.evaluate(function () { const d = JSON.parse(sessionStorage.getItem('tax-office:demo')); return d.data.log.filter(function (e) { return e.kind === 'scroll' && e.day >= '2026-11-12' && e.day <= '2026-11-14'; }).map(function (e) { return e.day + '=' + e.min; }).join(','); });
  check('activity backfill: dated blocks file per day, empty day skipped', mb === '2026-11-12=2,2026-11-13=5', mb);
  await bt.goto(url + '?demo=1#help'); await bt.waitForSelector('#copyins pre');
  const ci = await bt.evaluate(function () { return [].map.call(document.querySelectorAll('#copyins pre'), function (p) { return p.textContent; }); });
  check('Help: 6 copy-ins (2 per Shortcut), URL filled in', ci.length === 6 && ci.every(function (t) { return t.indexOf('{URL}') < 0 && t.indexOf('/tax-office/?log=') > 0; }), ci.length + '');
  check('Help: no copy-in claims to read Screen Time', ci.every(function (t) { return !/reads? (my )?screen time/i.test(t); }));
  await bt.close();

  // 5e. Saved data from v0.2 (schema 1) upgrades: duplicate scroll days collapse to the newest, fixed ids, nothing else lost.
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mctx.newPage();
  await mp.goto(url + 'manifest.webmanifest');
  await mp.evaluate(function () {
    localStorage.setItem('tax-office:data', JSON.stringify({ app: 'tax-office', schema: 1, data: {
      settings: { rate: 60, cap: 100, amberPct: 75, redPct: 100, snoozeMin: 9 },
      log: [
        { id: 'a1', at: '2026-12-01T07:00:00.000Z', day: '2026-12-01', kind: 'snooze', min: 9 },
        { id: 'a2', at: '2026-12-01T22:00:00.000Z', day: '2026-12-01', kind: 'scroll', min: 100 },
        { id: 'a3', at: '2026-12-01T23:00:00.000Z', day: '2026-12-01', kind: 'scroll', min: 130 },
        { id: 'a4', at: '2026-12-02T12:00:00.000Z', day: '2026-12-02', kind: 'spend', amt: 40 }
      ] } }));
  });
  await mp.goto(url + '#office'); await mp.waitForSelector('#total');
  const mg = await mp.evaluate(function () { return JSON.parse(localStorage.getItem('tax-office:data')); });
  const ms = mg.data.log.filter(function (e) { return e.kind === 'scroll'; });
  check('schema 1 -> 2: one scroll line per day, newest kept, fixed id', mg.schema === 2 && ms.length === 1 && ms[0].min === 130 && ms[0].id === 'scroll-2026-12-01', JSON.stringify(ms));
  check('schema 1 -> 2: snooze, spend, rate kept; count-over off', mg.data.log.length === 3 && mg.data.settings.rate === 60 && !mg.data.settings.countOver);
  await mctx.close();

  // 5d. Swipe between tabs (touch).
  const tctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const tp = await tctx.newPage();
  tp.on('pageerror', function (e) { errors.push(String(e)); });
  await tp.goto(url + '?demo=1#office'); await tp.waitForSelector('#total');
  const swipe = function (sel, dx, dy, x0) {
    return tp.evaluate(function (a) {
      const el = document.querySelector(a.sel); const r = el.getBoundingClientRect();
      const x = a.x0 != null ? a.x0 : r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 120);
      function ev(type, cx, cy) {
        const t = new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
        el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
      }
      ev('touchstart', x, y); ev('touchmove', x + a.dx / 2, y + a.dy / 2); ev('touchend', x + a.dx, y + a.dy);
    }, { sel: sel, dx: dx, dy: dy, x0: x0 }).then(function () { return tp.waitForTimeout(80); }).then(function () { return tp.evaluate(function () { return location.hash; }); });
  };
  check('swipe left on Office -> Snooze', (await swipe('.bill', -120, 10)) === '#snooze');
  check('swipe right -> back to Office', (await swipe('main', 120, 5)) === '#office');
  check('swipe right on first tab stays', (await swipe('main', 120, 5)) === '#office');
  check('short swipe (40 px) ignored', (await swipe('main', -40, 0)) === '#office');
  check('mostly vertical swipe ignored', (await swipe('main', -80, 70)) === '#office');
  check('swipe from the screen edge ignored (iOS back)', (await swipe('main', -120, 0, 10)) === '#office');
  await tp.goto(url + '?demo=1#scroll'); await tp.waitForSelector('#scrollMin');
  check('swipe on an input ignored', (await swipe('#scrollMin', -120, 0)) === '#scroll');
  check('swipe on the tab bar ignored', (await swipe('#tabs', -120, 0)) === '#scroll');
  await tp.goto(url + '?demo=1#help'); await tp.waitForSelector('#copyins');
  check('swipe left on the last tab stays', (await swipe('main', -120, 0)) === '#help');
  await tctx.close();


  // 6. Demo mode is isolated from real data.
  const before = await page.evaluate(function () { return localStorage.getItem('tax-office:data'); });
  await page.goto(url + '?demo=1'); await page.waitForSelector('.demo-banner');
  await page.waitForFunction(function () { return document.getElementById('total').textContent !== '$0.00'; });
  await page.goto(url + '?demo=1&log=snooze'); await page.waitForSelector('#sList .item');
  const afterDemo = await page.evaluate(function () { return localStorage.getItem('tax-office:data'); });
  check('demo mode never touches real data', before === afterDemo);
  const demoEcho = await ctx.newPage();
  await demoEcho.setViewportSize({ width: 1280, height: 800 });
  await demoEcho.goto(url + 'echo/?demo=1'); await demoEcho.waitForSelector('.demo-banner');
  const demoFits = await demoEcho.evaluate(function () { return document.documentElement.scrollHeight <= innerHeight + 1; });
  check('/echo?demo=1 fits with the banner', demoFits);
  if (process.env.SHOTS) {
    await demoEcho.waitForTimeout(600);
    await demoEcho.screenshot({ path: path.join(process.env.SHOTS, 'echo-demo.png') });
    await page.goto(url + '?demo=1#office'); await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(process.env.SHOTS, 'phone-demo.png'), fullPage: true });
    await page.goto(url + '?demo=1#help'); await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(process.env.SHOTS, 'phone-help.png'), fullPage: true });
  }

  check('no console errors', errors.length === 0, errors.join(' | '));
  await browser.close(); srv.close();
  console.log(failures ? failures + ' check(s) failed' : 'all checks passed');
  process.exit(failures ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
