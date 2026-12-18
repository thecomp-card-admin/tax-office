// Tax Office: virtual "taxes" on habits. No real charges, no bank links.
// Every number is typed by you and stays in this browser (localStorage).
import { createStore } from './kit/store.js';
import { fmt } from './kit/fmt.js';

export const KINDS = {
  snooze: { label: 'Snooze Meter', unit: 'min' },
  scroll: { label: 'Doom Scroll Tax', unit: 'min' },
  spend:  { label: 'Spend Gauge', unit: '$' }
};

export const store = createStore({
  app: 'tax-office',
  schema: 1,
  defaults: {
    settings: { rate: 0, cap: 0, amberPct: 75, redPct: 100, snoozeMin: 9 },
    log: []   // { id, at (ISO), day (YYYY-MM-DD local), kind, min?, amt? }
  },
  migrate: {},
  demoSeedUrl: new URL('./demo/seed.json', import.meta.url).href
});

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
export function monthOf(day) { return day.slice(0, 7); }
export function thisMonth() { return fmt.day().slice(0, 7); }

export function add(kind, value, day) {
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
// Spend is real money you logged; only the part over your cap is "tax".
export function bill(data, month) {
  const s = data.settings, perMin = (Number(s.rate) || 0) / 60;
  const rows = data.log.filter(function (e) { return monthOf(e.day) === month; });
  const sum = function (k, f) { return rows.filter(function (e) { return e.kind === k; }).reduce(function (a, e) { return a + (Number(e[f]) || 0); }, 0); };
  const snoozeMin = sum('snooze', 'min'), scrollMin = sum('scroll', 'min'), spend = sum('spend', 'amt');
  const cap = Number(s.cap) || 0;
  const over = cap > 0 ? Math.max(0, spend - cap) : 0;
  const snoozeTax = snoozeMin * perMin, scrollTax = scrollMin * perMin;
  return {
    month: month, rows: rows,
    snoozes: rows.filter(function (e) { return e.kind === 'snooze'; }).length,
    snoozeMin: snoozeMin, scrollMin: scrollMin, spend: spend, cap: cap, over: over,
    snoozeTax: snoozeTax, scrollTax: scrollTax,
    total: snoozeTax + scrollTax + over,
    spendPct: cap > 0 ? spend / cap : 0,
    level: gaugeLevel(spend, cap, s)
  };
}
export function gaugeLevel(spend, cap, s) {
  if (!(cap > 0)) return 'none';
  const p = spend / cap * 100;
  if (p >= (Number(s.redPct) || 100)) return 'red';
  if (p >= (Number(s.amberPct) || 75)) return 'amber';
  return 'green';
}

// ?log=snooze or ?log=scroll&min=N[&day=YYYY-MM-DD] (from iOS Shortcuts automations). Logs once,
// then strips the params so a reload or the back button never double-logs.
// Snooze: a second hit within 60 s is ignored. Scroll: one number per day, a new one replaces that day's.
export function handleLogParam() {
  let p;
  try { p = new URLSearchParams(location.search); } catch (e) { return null; }
  const kind = p.get('log');
  if (!kind) return null;
  const minQ = p.get('min'), dayQ = p.get('day');
  ['log', 'min', 'day'].forEach(function (k) { p.delete(k); });
  const q = p.toString();
  history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
  const d = store.get();
  if (kind === 'scroll') {
    const m = parseMinutes(minQ);
    if (!(m > 0)) return { ok: false, msg: 'Scroll not filed: no minutes in the link' };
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
    d.log.push({ id: uid(), at: new Date().toISOString(), day: day, kind: 'scroll', min: Math.round(min) });
    d.log.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
  });
}

// Backfill: one line per day, "YYYY-MM-DD, minutes" (comma, tab or space; minutes may be "3h 12m").
// Also accepts M/D/YYYY. Header lines and blanks are skipped. Returns { filed, skipped: [lines] }.
export function importScroll(text) {
  const out = { filed: 0, skipped: [] };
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
