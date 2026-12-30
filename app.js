// Tax Office: virtual "taxes" on habits. No real charges, no bank links.
// Every number is typed by you and stays in this browser (localStorage).
import { createStore } from './kit/store.js';
import { fmt } from './kit/fmt.js';
import { SUPABASE } from './config.js';
import { createAccount } from './kit/account.js';
import { createSync } from './kit/sync.js';

export const APP_VER = '0.6.0';
const DEFAULT_SETTINGS = { rate: 0, cap: 0, amberPct: 75, redPct: 100, snoozeMin: 9, countOver: false };
function defaults() { return { settings: Object.assign({}, DEFAULT_SETTINGS), log: [], est: {} }; }

export const KINDS = {
  snooze: { label: 'Snooze Meter', unit: 'min' },
  scroll: { label: 'Doom Scroll Tax', unit: 'min' },
  spend:  { label: 'Spend Gauge', unit: '$' }
};

export const store = createStore({
  app: 'tax-office',
  schema: 2,
  // settings; log: [{ id, at (ISO), day (YYYY-MM-DD local), kind, min?, amt? }];
  // est: hobby spend estimate per month { 'YYYY-MM': dollars } (v0.3)
  defaults: defaults(),
  optional: ['est'],          // backups from before v0.3 have no estimates
  migrate: {
    // v0.3: one scroll number per day with a fixed id `scroll-YYYY-MM-DD` (sync-ready).
    // Older saves could hold two scroll lines for one day (the form added); the newest one is kept.
    1: function (d) {
      const keep = {};
      (d.log || []).forEach(function (e) {
        if (e.kind !== 'scroll') return;
        const k = keep[e.day];
        if (!k || String(e.at) >= String(k.at)) keep[e.day] = e;
      });
      d.log = (d.log || []).filter(function (e) { return e.kind !== 'scroll' || keep[e.day] === e; });
      d.log.forEach(function (e) { if (e.kind === 'scroll') e.id = 'scroll-' + e.day; });
      return d;
    }
  },
  demoSeedUrl: new URL('./demo/seed.json', import.meta.url).href
});

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
export function monthOf(day) { return day.slice(0, 7); }
export function thisMonth() { return fmt.day().slice(0, 7); }

export function add(kind, value, day) {
  if (kind === 'scroll') { setScrollDay(day || fmt.day(), value); return null; }
  const e = { id: uid(), at: new Date().toISOString(), day: day || fmt.day(), kind: kind };
  if (kind === 'spend') e.amt = round2(value); else e.min = Math.round(value);
  store.update(function (d) { d.log.push(e); });
  return e;
}
export function remove(id) { store.update(function (d) { d.log = d.log.filter(function (e) { return e.id !== id; }); }); }
export function undoLast(kind) {
  const d = store.get();
  for (let i = d.log.length - 1; i >= 0; i--) {
    if (d.log[i].kind === kind) { const id = d.log[i].id; remove(id); return true; }
  }
  return false;
}
function round2(n) { return Math.round(Number(n) * 100) / 100; }

// Monthly bill. Snooze and scroll minutes are charged at the hourly rate.
// Hobby spend = the larger of what you logged and your monthly estimate (no double count).
// The part over the cap joins the total only when settings.countOver is on (default off, VP 12-18).
export function bill(data, month) {
  const s = data.settings, perMin = (Number(s.rate) || 0) / 60;
  const rows = data.log.filter(function (e) { return monthOf(e.day) === month; });
  const sum = function (k, f) { return rows.filter(function (e) { return e.kind === k; }).reduce(function (a, e) { return a + (Number(e[f]) || 0); }, 0); };
  const snoozeMin = sum('snooze', 'min'), scrollMin = sum('scroll', 'min'), logged = sum('spend', 'amt');
  const est = Math.max(0, Number(data.est && data.est[month]) || 0);
  const spend = Math.max(logged, est);
  const cap = Number(s.cap) || 0;
  const over = cap > 0 ? Math.max(0, spend - cap) : 0;
  const overInTotal = !!s.countOver;
  const snoozeTax = snoozeMin * perMin, scrollTax = scrollMin * perMin;
  return {
    month: month, rows: rows,
    snoozes: rows.filter(function (e) { return e.kind === 'snooze'; }).length,
    snoozeMin: snoozeMin, scrollMin: scrollMin, spend: spend, logged: logged, est: est,
    spendSrc: est > logged ? 'estimate' : 'logged', cap: cap, over: over, overInTotal: overInTotal,
    snoozeTax: snoozeTax, scrollTax: scrollTax,
    total: snoozeTax + scrollTax + (overInTotal ? over : 0),
    spendPct: cap > 0 ? spend / cap : 0,
    level: gaugeLevel(spend, cap, s)
  };
}
// Monthly hobby estimate: dollars for 'YYYY-MM'; 0 or blank clears it.
export function setEstimate(month, dollars) {
  const v = round2(dollars);
  store.update(function (d) {
    d.est = Object.assign({}, d.est);
    if (v > 0) d.est[month] = v; else delete d.est[month];
  });
}
export function gaugeLevel(spend, cap, s) {
  if (!(cap > 0)) return 'none';
  const p = spend / cap * 100;
  if (p >= (Number(s.redPct) || 100)) return 'red';
  if (p >= (Number(s.amberPct) || 75)) return 'amber';
  return 'green';
}

// ?log=snooze or ?log=scroll&min=N[&day=YYYY-MM-DD] (from iOS Shortcuts automations). Logs once,
// ?log=scroll&batch=YYYY-MM-DD:min,YYYY-MM-DD:min,... files many days at once (Backfill Shortcut).
// then strips the params so a reload or the back button never double-logs.
// Snooze: a second hit within 60 s is ignored. Scroll: one number per day, a new one replaces that day's.
export function handleLogParam() {
  let p;
  try { p = new URLSearchParams(location.search); } catch (e) { return null; }
  const kind = p.get('log');
  if (!kind) return null;
  // Raw activity list rides in the #fragment so app names are never sent to a server.
  const rawQ = location.hash.indexOf('#raw=') === 0 ? new URLSearchParams(location.hash.slice(1)).get('raw') : null;
  const minQ = p.get('min'), dayQ = p.get('day'), batchQ = p.get('batch');
  ['log', 'min', 'day', 'batch'].forEach(function (k) { p.delete(k); });
  const q = p.toString();
  history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + (rawQ == null ? location.hash : ''));
  const d = store.get();
  const dated = rawQ != null && /^\d{4}-\d{2}-\d{2}\s*$/m.test(rawQ);
  if (kind === 'scroll' && dated) {
    const r = importScroll(rawQ);
    if (!r.filed) return { ok: false, tab: 'scroll', msg: 'Backfill not filed: no readable days' };
    return { ok: true, tab: 'scroll', msg: 'Filed ' + r.filed + ' day' + (r.filed === 1 ? '' : 's') };
  }
  if (kind === 'scroll' && batchQ != null) {
    const r = importBatch(batchQ);
    if (!r.filed) return { ok: false, tab: 'scroll', msg: 'Backfill not filed: no readable days in the link' };
    return { ok: true, tab: 'scroll', msg: 'Filed ' + r.filed + ' day' + (r.filed === 1 ? '' : 's') + (r.skipped.length ? ' · skipped ' + r.skipped.length : '') };
  }
  if (kind === 'scroll') {
    const m = rawQ == null ? parseMinutes(minQ) : parseActivity(rawQ);
    if (!(m > 0 && m <= 1440)) return { ok: false, msg: 'Scroll not filed: no readable minutes in the link' };
    const day = /^\d{4}-\d{2}-\d{2}$/.test(dayQ || '') ? dayQ : fmt.day();
    setScrollDay(day, m);
    return { ok: true, tab: 'scroll', msg: 'Filed: ' + m + ' min scrolled (' + day + ')' };
  }
  if (kind !== 'snooze') return { ok: false, msg: 'Unknown log type "' + kind + '"' };
  const last = d.log.filter(function (e) { return e.kind === 'snooze'; }).pop();
  if (last && Date.now() - Date.parse(last.at) < 60000) return { ok: false, msg: 'Snooze already filed a moment ago' };
  const min = Number(minQ) || Number(d.settings.snoozeMin) || 9;
  add('snooze', min);
  return { ok: true, tab: 'snooze', msg: 'Filed: snooze, ' + min + ' min' };
}

// Lines from the iOS "Get App & Website Activity" action: "Name (1h 5m) | 3,917.097 sec".
// Adds up the apps; website rows (bare domains) are skipped because the browser already counts them.
export function parseActivity(text) {
  let sec = 0;
  String(text || '').split(/\r?\n/).forEach(function (line) {
    const m = /^(.*)\|\s*([\d,]+(?:\.\d+)?)\s*sec\s*$/.exec(line);
    if (!m) return;
    const name = m[1].replace(/\s*\([^()]*\)\s*$/, '').trim();
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return;
    sec += Number(m[2].replace(/,/g, ''));
  });
  return sec > 0 ? Math.round(sec / 60) : NaN;
}

// "95", "1h 35m", "1:35", "2h", "35m" -> minutes. Returns NaN if unreadable.
export function parseMinutes(s) {
  s = String(s == null ? '' : s).trim().toLowerCase();
  if (!s) return NaN;
  let m = /^(\d+):(\d{1,2})$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(?:(\d+(?:\.\d+)?)\s*h(?:rs?|ours?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/.exec(s);
  if (m && (m[1] || m[2])) return Math.round(Number(m[1] || 0) * 60 + Number(m[2] || 0));
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  return NaN;
}

// One Screen Time number per day: replaces any scroll entry already filed for that day.
export function setScrollDay(day, min) {
  store.update(function (d) {
    d.log = d.log.filter(function (e) { return !(e.kind === 'scroll' && e.day === day); });
    d.log.push({ id: 'scroll-' + day, at: new Date().toISOString(), day: day, kind: 'scroll', min: Math.round(min) });
    d.log.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
  });
}

// Backfill: one line per day, "YYYY-MM-DD, minutes" (comma, tab or space; minutes may be "3h 12m").
// Also accepts M/D/YYYY. Header lines and blanks are skipped. Returns { filed, skipped: [lines] }.
export function importScroll(text) {
  const out = { filed: 0, skipped: [] };
  // Activity backfill: a date on its own line, then that day's "Name | N sec" rows.
  if (/\|\s*[\d,.]+\s*sec\s*$/m.test(String(text || ''))) {
    String(text).split(/^(\d{4}-\d{2}-\d{2})\s*$/m).forEach(function (part, i, all) {
      if (i % 2 === 0) return;
      const min = parseActivity(all[i + 1]);
      if (min > 0 && min <= 1440) { setScrollDay(part, min); out.filed++; } else out.skipped.push(part);
    });
    return out;
  }
  String(text || '').split(/\r?\n/).forEach(function (line) {
    const t = line.trim(); if (!t || /^date\b/i.test(t)) return;
    const m = /^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})[\s,;\t]+(.+)$/.exec(t);
    if (!m) { out.skipped.push(t); return; }
    let day = m[1];
    if (day.indexOf('/') > 0) { const p = day.split('/'); day = p[2] + '-' + p[0].padStart(2, '0') + '-' + p[1].padStart(2, '0'); }
    const min = parseMinutes(m[2].replace(/^"|"$/g, ''));
    if (!(min > 0 && min <= 1440) || isNaN(Date.parse(day + 'T12:00:00'))) { out.skipped.push(t); return; }
    setScrollDay(day, min); out.filed++;
  });
  return out;
}

// "2026-12-01:145,2026-12-02:2h 10m,..." -> files each day (same rules as the Backfill box).
// Empty items (e.g. a trailing comma) are ignored. Max 62 days per link.
export function importBatch(text) {
  const out = { filed: 0, skipped: [] };
  String(text || '').split(/[,;\n]/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 62).forEach(function (it) {
    const m = /^(\d{4}-\d{2}-\d{2})\s*[:=]\s*(.+)$/.exec(it);
    const min = m ? parseMinutes(m[2]) : NaN;
    if (!m || !(min > 0 && min <= 1440) || isNaN(Date.parse(m[1] + 'T12:00:00'))) { out.skipped.push(it); return; }
    setScrollDay(m[1], min); out.filed++;
  });
  return out;
}

export function money(n) { return fmt.money(n); }
export function monthLabel(m) {
  const p = m.split('-').map(Number);
  return new Date(p[0], p[1] - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
export function shiftMonth(m, by) {
  const p = m.split('-').map(Number);
  const x = new Date(p[0], p[1] - 1 + by, 1);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0');
}
export { fmt };

// Demo seed entries carry `ago` (days before today) so the demo month is
// always the current one. Convert once after the seed loads.
export const ready = store.ready.then(function () {
  if (!store.demo) return;
  const d = store.get();
  if (!d.log.some(function (e) { return e.ago != null; })) return;
  store.update(function (x) {
    const today = fmt.day();
    x.log.forEach(function (e) {
      if (e.ago == null) return;
      e.day = fmt.addDays(today, -e.ago);
      if (e.day.slice(0, 7) !== today.slice(0, 7)) e.day = today.slice(0, 8) + '01';
      e.at = new Date(e.day + 'T07:30:00').toISOString();
      delete e.ago;
    });
    x.log.sort(function (a, b) { return a.day < b.day ? -1 : 1; });
  });
});

// ---- Accounts + sync (v0.4) ----------------------------------------------------------------------
// Records: set/main (settings), log/<entry id> (snooze, scroll-YYYY-MM-DD, spend), est/<YYYY-MM>.
// Newest edit wins per record; deletes travel as markers. Demo mode never syncs.
export function toRecords(d) {
  const out = [{ store: 'set', id: 'main', data: d.settings }];
  (d.log || []).forEach(function (e) { if (e && e.id) out.push({ store: 'log', id: String(e.id), data: e }); });
  Object.keys(d.est || {}).forEach(function (m) { out.push({ store: 'est', id: m, data: { v: d.est[m] } }); });
  return out;
}
export function applyRecord(d, st, id, v) {
  if (st === 'set') { if (v && typeof v === 'object') d.settings = Object.assign({}, DEFAULT_SETTINGS, v); return; }
  if (st === 'log') {
    d.log = (d.log || []).filter(function (e) { return e.id !== id; });
    if (v && v.kind && /^\d{4}-\d{2}-\d{2}$/.test(v.day || '')) d.log.push(Object.assign({}, v, { id: id }));
    d.log.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : String(a.at) < String(b.at) ? -1 : 1; });
    return;
  }
  if (st === 'est') {
    d.est = Object.assign({}, d.est);
    if (v && Number(v.v) > 0) d.est[id] = Number(v.v); else delete d.est[id];
  }
}
export const acct = createAccount(SUPABASE);
export const sync = createSync({ acct: acct, store: store, app: 'tax-office', appVer: APP_VER, toRecords: toRecords, apply: applyRecord, empty: defaults });
export function hasUserData() { const d = store.get(); return d.log.length > 0 || Number(d.settings.rate) > 0 || Number(d.settings.cap) > 0; }
