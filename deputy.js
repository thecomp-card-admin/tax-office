// Deputy Stamp, the clerk. Reads the bill and the snooze log; stores nothing.
import { fmt } from './kit/fmt.js';
const day = function (s) { return Date.parse(s + 'T12:00:00Z') / 864e5; };

// Days in a row without a snooze, up to and counting today. null until a snooze has ever been logged.
export function streak(log, today) {
  const d = Array.from(new Set(log.filter(function (e) { return e.kind === 'snooze' && e.day <= today; }).map(function (e) { return e.day; }))).sort();
  if (!d.length) return null;
  let best = 0; for (let i = 1; i < d.length; i++) best = Math.max(best, Math.round(day(d[i]) - day(d[i - 1])) - 1);
  return { days: Math.round(day(today) - day(d[d.length - 1])), best: best };
}
export function sealText(s) {
  if (!s) return null;
  if (!s.days) return { on: false, h: 'Snoozed today', p: 'A new gold seal starts tomorrow.' };
  return { on: true, h: 'Gold seal: ' + fmt.plural(s.days, 'day') + ', no snooze', p: s.days > s.best ? (s.best ? 'Your longest run yet.' : 'Every day adds to the run.') : fmt.plural(s.best - s.days + 1, 'more day', 'more days') + ' beats your record.' };
}
// stern: over the hobby cap. worry: close to it. proud: nothing owed, or 3+ days with no snooze. calm: otherwise.
export function mood(b, s) { return b.level === 'red' ? 'stern' : b.level === 'amber' ? 'worry' : (b.total === 0 || (s && s.days >= 3)) ? 'proud' : 'calm'; }
const E = '<ellipse cx="54" cy="64" rx="5.5" ry="7.5" fill="#1e3932"/><ellipse cx="82" cy="64" rx="5.5" ry="7.5" fill="#1e3932"/><circle cx="56" cy="61" r="2" fill="#fff"/><circle cx="84" cy="61" r="2" fill="#fff"/>';
const M = function (d) { return '<path d="' + d + '" fill="none" stroke="#1e3932" stroke-width="4" stroke-linecap="round"/>'; };
const FACE = {
  calm: E + M('M56 76 Q68 87 80 76'),
  proud: M('M47 66 Q54 56 61 66 M75 66 Q82 56 89 66') + '<path d="M54 74 Q68 94 82 74 Z" fill="#1e3932"/>',
  worry: E + M('M58 81 Q68 76 78 81'),
  stern: E + M('M45 55 L60 60 M91 55 L76 60 M56 83 Q68 74 80 83')
};
export function deputy(m) {
  return '<svg class="deputy" data-m="' + m + '" viewBox="0 0 136 156" aria-hidden="true"><ellipse cx="68" cy="148" rx="50" ry="6" fill="#0c1a16" opacity=".55"/><g class="body">' +
    '<rect x="18" y="122" width="100" height="22" rx="5" fill="#cba258"/><rect x="18" y="136" width="100" height="10" rx="4" fill="#9a7533"/><path d="M30 122 C30 104 46 102 46 88 H90 C90 102 106 104 106 122 Z" fill="#e8d3ac"/>' +
    '<path d="M46 88 C30 82 24 66 28 50 C32 30 50 22 68 22 C86 22 104 30 108 50 C112 66 106 82 90 88 Z" fill="#f2e3c6"/><path d="M24 46 C28 24 48 14 68 14 C88 14 108 24 112 46 C96 38 40 38 24 46 Z" fill="#00754a"/><path d="M14 52 C30 40 106 40 122 52 C106 50 30 50 14 52 Z" fill="#00a366"/>' +
    FACE[m] + '<circle cx="42" cy="74" r="5" fill="#f0b48c"/><circle cx="94" cy="74" r="5" fill="#f0b48c"/></g></svg>';
}
export const SEAL = '<svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#cba258"/><circle cx="24" cy="24" r="16" fill="none" stroke="#fffaf0" stroke-width="2.5"/><path d="M16 25 L22 31 L33 18" fill="none" stroke="#fffaf0" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function thump(el) { if (!el) return; el.classList.remove('thump'); void el.getBoundingClientRect(); el.classList.add('thump'); }
