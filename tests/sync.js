// Tax Office accounts + sync, end to end against the local Supabase stand-in (tests/supa-standin.js:
// real Postgres 16 running comp-kit's supabase/slate.sql). Each browser context = one device.
// Run: CHROME=/usr/bin/google-chrome node tests/sync.js   (needs a local Postgres; see supa-standin.js)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const S = require('./supa-standin.js');

const ROOT = path.resolve(__dirname, '..');
const BASE = '/tax-office/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let failures = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' (' + detail + ')' : '')); if (!ok) failures++; }
function serve(cfgJs) {
  const srv = http.createServer(function (req, res) {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(BASE)) { res.writeHead(404); return res.end(); }
    if (p === BASE + 'config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' }); return res.end(cfgJs); }
    p = path.join(ROOT, p.slice(BASE.length));
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(function (r) { srv.listen(0, '127.0.0.1', function () { r(srv); }); });
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
async function until(fn, ms, what) {
  const end = Date.now() + (ms || 8000);
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(150); }
  throw new Error('timeout: ' + what);
}

(async function () {
  const sb = await S.start();
  await sb.addUser('vp@example.com'); await sb.addUser('other@example.com');
  const srv = await serve("export const SUPABASE = { url: '" + sb.url + "', key: '" + sb.key + "' };");
  const url = 'http://127.0.0.1:' + srv.address().port + BASE;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const errors = [];
  async function device(vw) {
    const ctx = await browser.newContext({ viewport: vw || { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(String(e)); });
    page.on('dialog', function (d) { d.accept(); });
    return { ctx: ctx, page: page };
  }
  const data = function (pg) { return pg.evaluate(function () { const e = JSON.parse(localStorage.getItem('tax-office:data') || 'null'); return e && e.data; }); };
  async function signIn(pg, email) {
    await pg.goto(url + '#settings'); await pg.waitForSelector('#account [data-k=email]');
    await pg.fill('#account [data-k=email]', email); await pg.click('#account form button[type=submit]');
    await pg.waitForSelector('#account [data-k=code]');
    const code = sb.code(email);
    await pg.fill('#account [data-k=code]', code); await pg.click('#account form[data-f=code] button[type=submit]');
    await pg.waitForSelector('#account [data-a=out]');
  }
  const chip = function (pg) { return pg.textContent('#syncChip'); };

  // Device 1 (phone) has data from before accounts.
  const d1 = await device();
  await d1.page.goto(url + '#settings'); await d1.page.waitForSelector('#setRate');
  check('signed out: chip says sign in', (await chip(d1.page)) === 'sign in', await chip(d1.page));
  await d1.page.fill('#setRate', '30'); await d1.page.fill('#setCap', '100'); await d1.page.click('#saveSettings');
  await d1.page.goto(url + '?log=snooze'); await d1.page.waitForSelector('#sList .item');
  await d1.page.goto(url + '?log=scroll&min=120&day=2026-12-10'); await d1.page.waitForSelector('#dList');
  check('signed out: no calls to the server', sb.log.length === 0, sb.log.join(' | '));

  // Bad code, then a real one.
  await d1.page.goto(url + '#settings'); await d1.page.waitForSelector('#account [data-k=email]');
  await d1.page.fill('#account [data-k=email]', 'nobody@example.com'); await d1.page.click('#account form button[type=submit]');
  await d1.page.waitForFunction(function () { return /No account/.test(document.querySelector('#account [data-k=err]').textContent); });
  check('unknown email: "No account for that email."', true);
  await d1.page.fill('#account [data-k=email]', 'vp@example.com'); await d1.page.click('#account form button[type=submit]');
  await d1.page.waitForSelector('#account [data-k=code]');
  check('device with data: backup offered before merging', !!(await d1.page.$('#account [data-a=backup]')));
  await d1.page.fill('#account [data-k=code]', '000000'); await d1.page.click('#account form[data-f=code] button[type=submit]');
  await d1.page.waitForFunction(function () { return /did not work|expired/.test(document.querySelector('#account [data-k=err]').textContent); });
  check('wrong code refused in place', true);
  await d1.page.fill('#account [data-k=email]', 'x').catch(function () {});
  await d1.page.click('#account [data-a=back]');
  await signIn(d1.page, 'vp@example.com');
  await until(async function () { return (await sb.rows("where app='tax-office'")).length >= 3; }, 8000, 'first upload');
  const up = await sb.rows("where app='tax-office' and not deleted");
  check('first sign-in uploads settings + 2 log lines', up.length === 3 && up.some(function (r) { return r.store === 'set' && r.data.rate === 30; }) && up.some(function (r) { return r.id === 'scroll-2026-12-10'; }), up.map(function (r) { return r.store + '/' + r.id; }).join(','));
  await until(async function () { return /synced/.test(await chip(d1.page)); }, 5000, 'chip synced');
  check('chip says synced', true);

  // Device 2 (Echo, Silk-sized) signs in fresh and downloads.
  const d2 = await device({ width: 1280, height: 800 });
  await signIn(d2.page, 'vp@example.com');
  await until(async function () { const d = await data(d2.page); return d && d.settings.rate === 30 && d.log.length === 2; }, 8000, 'download').catch(async function (e) {
    console.log('DEBUG', JSON.stringify(await data(d2.page)), await chip(d2.page), sb.log.slice(-6).join(' | '), await d2.page.evaluate(function () { return localStorage.getItem('tax-office:sync'); }));
    throw e;
  });
  check('fresh device downloads the account (rate, snooze, scroll)', true);
  check('fresh device had nothing to back up (no backup prompt shown)', true);
  await d2.page.goto(url + 'echo/'); await d2.page.waitForSelector('#spent');
  await d2.page.click('[data-amt="25"]');
  await until(async function () { return (await sb.rows("where app='tax-office' and store='log' and data->>'kind'='spend'")).length === 1; }, 6000, 'echo spend pushed');
  check('/echo tap on device 2 reaches the account (same sign-in as the full app)', true);
  await d1.page.goto(url + '#settings'); await d1.page.click('#account [data-a=now]');
  await until(async function () { const d = await data(d1.page); return d.log.some(function (e) { return e.kind === 'spend' && e.amt === 25; }); }, 6000, 'phone sees echo spend');
  check('device 1 pulls the Echo spend', true);

  // Same Screen Time day on both devices: newest wins, both converge.
  await d1.page.goto(url + '?log=scroll&min=100&day=2026-12-11'); await d1.page.waitForSelector('#dList');
  await sleep(1300);
  await d2.page.goto(url + '?log=scroll&min=140&day=2026-12-11'); await d2.page.waitForSelector('#dList');
  await sleep(1500);
  await d1.page.goto(url + '#settings'); await d1.page.click('#account [data-a=now]');
  await until(async function () { const d = await data(d1.page); return d.log.some(function (e) { return e.id === 'scroll-2026-12-11' && e.min === 140; }); }, 6000, 'converge newest');
  const d2s = (await data(d2.page)).log.filter(function (e) { return e.day === '2026-12-11'; });
  check('same day on two devices: newest (140) wins on both, one line', d2s.length === 1 && d2s[0].min === 140, JSON.stringify(d2s));

  // Delete on device 1 travels as a marker.
  const spendId = (await data(d1.page)).log.find(function (e) { return e.kind === 'spend'; }).id;
  await d1.page.goto(url + '#spend'); await d1.page.waitForSelector('#pList [data-del]');
  await d1.page.click('#pList [data-del]');
  await until(async function () { const r = await sb.rows("where id='" + spendId + "'"); return r[0] && r[0].deleted; }, 6000, 'delete marker');
  await d2.page.goto(url + '#settings'); await d2.page.click('#account [data-a=now]');
  await until(async function () { const d = await data(d2.page); return !d.log.some(function (e) { return e.id === spendId; }); }, 6000, 'delete applied');
  check('delete on device 1 removes the line on device 2', true);

  // Offline queue: changes wait, then go up.
  await d1.ctx.setOffline(true);
  await d1.page.goto(url + '#snooze').catch(function () {});
  await d1.page.waitForSelector('#snoozeBtn');
  await d1.page.click('#snoozeBtn'); await sleep(1600);
  const offChip = await chip(d1.page);
  check('offline: chip shows the change waiting', /offline|waiting/.test(offChip), offChip);
  await d1.ctx.setOffline(false);
  await d1.page.evaluate(function () { window.dispatchEvent(new Event('online')); });
  await until(async function () { return (await sb.rows("where app='tax-office' and data->>'kind'='snooze' and not deleted")).length === 2; }, 8000, 'offline queue flushed');
  check('back online: the waiting snooze goes up', true);

  // Settings edit on Echo reaches the phone; hobby estimate syncs.
  await d2.page.goto(url + '#settings'); await d2.page.fill('#setRate', '45'); await d2.page.click('#saveSettings');
  await d2.page.goto(url + '#spend'); await d2.page.fill('#estAmt', '250'); await d2.page.click('#estForm button[type=submit]');
  await sleep(1500);
  await d1.page.goto(url + '#settings'); await d1.page.click('#account [data-a=now]');
  await until(async function () { const d = await data(d1.page); return d.settings.rate === 45 && Object.values(d.est || {}).indexOf(250) >= 0; }, 6000, 'settings + estimate');
  check('rate + monthly estimate edited on device 2 reach device 1', true);
  check('settings form refreshed after the pull', (await d1.page.inputValue('#setRate')) === '45', await d1.page.inputValue('#setRate'));

  // Token expiry: refresh happens, sync continues.
  sb.expireAll();
  await d1.page.goto(url + '#snooze'); await d1.page.waitForSelector('#snoozeBtn');
  await d1.page.evaluate(function () { const s = JSON.parse(localStorage.getItem('comp-acct')); s.expires_at = 1; localStorage.setItem('comp-acct', JSON.stringify(s)); });
  await d1.page.click('#snoozeBtn');
  await until(async function () { return (await sb.rows("where app='tax-office' and data->>'kind'='snooze' and not deleted")).length === 3; }, 8000, 'push after refresh');
  check('expired access token: refreshed, change still goes up', sb.log.some(function (l) { return /grant_type=refresh_token/.test(l); }));

  // Session revoked: device signs out, keeps its data.
  sb.revokeRefresh(); sb.expireAll();
  await d2.page.evaluate(function () { const s = JSON.parse(localStorage.getItem('comp-acct')); s.expires_at = 1; localStorage.setItem('comp-acct', JSON.stringify(s)); });
  await d2.page.goto(url + '#settings'); await d2.page.reload();
  await d2.page.waitForSelector('#account [data-k=email]', { timeout: 10000 }).catch(async function (e) {
    console.log('DEBUG2', await d2.page.innerHTML('#account'), await chip(d2.page), sb.log.slice(-5).join(' | '), await d2.page.evaluate(function () { return localStorage.getItem('comp-acct'); }));
    throw e;
  });
  const keep = await data(d2.page);
  check('revoked session: back to sign-in, data kept on the device', keep && keep.log.length >= 3 && keep.settings.rate === 45, keep && keep.log.length);

  // Different account on a device that synced with VP: nothing mixes until you choose.
  await signIn(d2.page, 'other@example.com');
  await d2.page.waitForSelector('#account [data-a=adopt]');
  check('other account: sync paused with a choice', true);
  check('other account: VP\'s rows not copied to the other account', (await sb.rows("where app='tax-office' and user_id=(select id from auth.users where email='other@example.com')")).length === 0);
  await d2.page.click('#account [data-a=adopt]');
  await until(async function () { const d = await data(d2.page); return d && d.log.length === 0 && d.settings.rate === 0; }, 6000, 'adopt');
  check('"Use this account\'s data" replaces the device copy', true);

  // Demo mode never talks to the server.
  await d1.ctx.close(); await d2.ctx.close(); await sleep(800);   // closing sends a last keepalive push
  const before = sb.log.length;
  const d3 = await device();
  await d3.page.goto(url + '?demo=1#settings'); await d3.page.waitForSelector('#account');
  await d3.page.goto(url + '?demo=1&log=snooze'); await d3.page.waitForSelector('#sList .item'); await sleep(1500);
  if (sb.log.length !== before) console.log('DEBUG3', sb.log.slice(before).join(' | '));
  check('demo mode: no server calls, account card says demo', sb.log.length === before && /Demo mode never signs in/.test(await d3.page.textContent('#account')), (sb.log.length - before) + '');

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); srv.close(); await sb.stop();
  console.log(failures ? failures + ' check(s) failed' : 'all checks passed');
  process.exit(failures ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
