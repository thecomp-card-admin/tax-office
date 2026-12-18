// Comp Kit number formatter. Intl-based, en-US by default.
const cache = {};
function nf(locale, opts) {
  const k = locale + JSON.stringify(opts);
  return cache[k] || (cache[k] = new Intl.NumberFormat(locale, opts));
}

export const fmt = {
  locale: 'en-US',
  num: function (n, d) { d = d == null ? 0 : d; return isFinite(n) ? nf(fmt.locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(n) : '—'; },
  int: function (n) { return fmt.num(Math.round(n), 0); },
  money: function (n, cur) { return isFinite(n) ? nf(fmt.locale, { style: 'currency', currency: cur || 'USD' }).format(n) : '—'; },
  pct: function (x, d) { return isFinite(x) ? nf(fmt.locale, { style: 'percent', maximumFractionDigits: d == null ? 0 : d }).format(x) : '—'; },
  compact: function (n) { return isFinite(n) ? nf(fmt.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n) : '—'; },
  signed: function (n, d) { return (n > 0 ? '+' : '') + fmt.num(n, d); },
  plural: function (n, one, many) { return fmt.int(n) + ' ' + (Math.abs(n) === 1 ? one : (many || one + 's')); },
  date: function (d) { return new Date(d).toLocaleDateString(fmt.locale, { month: 'short', day: 'numeric', year: 'numeric' }); },
  // Local calendar day as YYYY-MM-DD (not UTC, so "today" matches the wall clock).
  day: function (d) {
    const x = d ? new Date(d) : new Date();
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  },
  addDays: function (day, n) {
    const p = day.split('-').map(Number);
    const x = new Date(p[0], p[1] - 1, p[2] + n);
    return fmt.day(x);
  },
  daysBetween: function (a, b) {
    const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }
};
