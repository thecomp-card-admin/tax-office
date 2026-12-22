// Light / dark checks for any slate app (Comp Kit v0.5). Copy into the app; screens come from package.json:
//   (add clicks after a screen with " >> ": "?demo=1#play >> #lock")
//   "look": { "app": "card-desk", "phone": ["?demo=1#rip", ...], "echo": ["echo/?demo=1"], "only": "dark" (optional) }
// Run: CHROME=/path/to/chrome SHOTS=dir node tests/look.js
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const L = PKG.look, BASE = '/' + PKG.name + '/', KEY = (L.app || PKG.name) + ':look';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let bad = 0; const check = function (n, ok, d) { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d && !ok ? ' (' + d + ')' : '')); if (!ok) bad++; };

// Runs in the page: every visible piece of text against the color behind it.
function contrast() {
  const px = function (c) { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d', { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const memo = {}, col = function (c) { return memo[c] || (memo[c] = px(c)); };
  const lum = function (c) { const f = function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const over = function (a, b) { return [0, 1, 2].map(function (i) { return a[i] * a[3] + b[i] * (1 - a[3]); }).concat(1); };
  const back = function (e) { const st = []; for (; e; e = e.parentElement) { const c = col(getComputedStyle(e).backgroundColor); if (c[3] > 0) { st.push(c); if (c[3] === 1) break; } } return st.reverse().reduce(function (b, c) { return over(c, b); }, [255, 255, 255, 1]); };
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    const t = n.textContent.trim(), e = n.parentElement; if (!t || !e || /SCRIPT|STYLE|TEMPLATE|OPTION/.test(e.tagName) || e.closest('svg') || e.closest('[disabled]')) continue;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(), s = getComputedStyle(e);
    if (!b.width || s.visibility === 'hidden' || Number(s.opacity) === 0) continue;
    const bg = back(e), a = lum(over(col(s.color), bg)), z = lum(bg), k = (Math.max(a, z) + .05) / (Math.min(a, z) + .05), size = parseFloat(s.fontSize), big = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700);
    if (k < (big ? 3 : 4.5)) out.push(t.slice(0, 28) + ' ' + k.toFixed(2) + ' ' + s.color + ' on ' + bg.slice(0, 3).map(Math.round));
  }
  return Array.from(new Set(out));
}

(async function () {
  const srv = http.createServer(function (q, r) {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (!p.startsWith(BASE)) { r.writeHead(404); return r.end(); }
    p = path.join(ROOT, p.slice(BASE.length)); if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(p).pipe(r);
  });
  await new Promise(function (f) { srv.listen(0, '127.0.0.1', f); });
  const url = 'http://127.0.0.1:' + srv.address().port + BASE;
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), errs = [];
  const open = async function (dev, pref, u, at) {
    const c = await b.newContext({ viewport: dev, serviceWorkers: 'block', colorScheme: at.scheme || 'light', reducedMotion: 'reduce' });
    const p = await c.newPage(); p.on('pageerror', function (e) { errs.push(String(e)); });
    if (at.hour != null) { const d = new Date(); d.setHours(at.hour, 5, 0, 0); await p.clock.install({ time: d }); }
    if (pref) await p.addInitScript(function (x) { localStorage.setItem(x[0], x[1]); }, [KEY, pref]);
    const go = u.split(' >> '); await p.goto(url + go[0]); await p.waitForTimeout(at.hour != null ? 150 : 450);
    for (const k of go.slice(1)) { await p.click(k); await p.waitForTimeout(60); }
    return p;
  };
  const look = function (p) { return p.evaluate(function () { return document.documentElement.getAttribute('data-look'); }); };
  const looks = L.only ? [L.only] : ['light', 'dark'], PH = { width: 390, height: 844 }, SM = { width: 360, height: 640 }, EC = { width: 1280, height: 800 };

  for (const v of looks) for (const s of [].concat(L.phone.map(function (u) { return [PH, u]; }), L.phone.map(function (u) { return [SM, u]; }), (L.echo || []).map(function (u) { return [EC, u]; }))) {
    const p = await open(s[0], L.only ? null : v, s[1], { hour: null }), t = v + ' ' + s[0].width + ' ' + s[1];
    const o = await p.evaluate(function () { return { x: document.documentElement.scrollWidth - innerWidth, y: document.documentElement.scrollHeight - innerHeight }; }), c = await p.evaluate(contrast);
    check(t + ': readable, fits', !c.length && o.x <= 0 && (s[0] !== EC || o.y <= 1) && (await look(p)) === v, JSON.stringify([c, o]));
    if (process.env.SHOTS && s[0] !== SM) await p.screenshot({ path: process.env.SHOTS + '/' + PKG.name + '_' + v + '_' + s[1].replace(/[^a-z0-9]+/gi, '-').slice(0, 60) + '.png' });
    await p.context().close();
  }
  if (!L.only) {
    let p = await open(PH, null, L.phone[0], { scheme: 'dark' }); check('Auto follows a dark phone', (await look(p)) === 'dark'); await p.context().close();
    p = await open(PH, null, L.phone[0], { scheme: 'light' }); check('Auto follows a light phone', (await look(p)) === 'light');
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(80); check('Auto switches while the app is open', (await look(p)) === 'dark');
    await p.emulateMedia({ colorScheme: 'light' }); await p.evaluate(function () { CompLook.set('dark'); }); await p.reload(); await p.waitForTimeout(150);
    check('A picked look survives a reload', (await look(p)) === 'dark');
    const bar = await p.evaluate(function () { return [document.querySelector('meta[name=theme-color]').content, getComputedStyle(document.documentElement).getPropertyValue('--bar').trim()]; }); check('Browser bar color follows the look', bar[0] === bar[1] && !!bar[1], bar.join(' / '));
    await p.context().close();
    if (L.settings) {
      p = await open(PH, null, L.settings, {}); await p.click('.look-seg [data-v=dark]'); check('Settings switch: Dark', (await look(p)) === 'dark' && (await p.getAttribute('.look-seg [data-v=dark]', 'aria-pressed')) === 'true');
      await p.click('.look-seg [data-v=light]'); check('Settings switch: Light', (await look(p)) === 'light'); await p.context().close();
    }
    for (const u of (L.echo || []).slice(0, 1)) {
      for (const h of [[12, 'light'], [20, 'light'], [21, 'dark'], [3, 'dark'], [6, 'light']]) { p = await open(EC, null, u, { hour: h[0] }); check('Echo Auto at ' + h[0] + ':05 is ' + h[1], (await look(p)) === h[1]); await p.context().close(); }
      p = await open(EC, 'light', u, { hour: 23 }); check('Echo: a picked Light stays on at night', (await look(p)) === 'light');
      const z = await p.locator('.look-btn').first().boundingBox(); check('Echo switch is there and big enough', z && z.width >= 56 && z.height >= 56);
      await p.locator('.look-btn').first().click(); check('Echo switch steps Light to Dark', (await look(p)) === 'dark'); await p.context().close();
    }
  }
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close(); srv.close(); console.log(bad ? bad + ' look check(s) failed' : 'all look checks passed'); process.exit(bad ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
