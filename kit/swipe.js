// Comp Kit swipe navigation (v0.3).
// A horizontal swipe moves to the next / previous tab in nav order.
// Swipe left = next tab, swipe right = previous tab. Touch and pen only (mouse drags select text).
//
// Ignored when the swipe starts on:
//   - form controls (input, select, textarea, contenteditable) and sliders
//   - the tab bar itself and any element that scrolls sideways
//   - anything matching opts.ignore (game areas: Avalanche field, Port Defense lane, Recall stage...)
//   - anything inside [data-noswipe]
//   - the outer 24 px of the screen (iOS uses edge swipes for Back/Forward)
// A swipe counts when it moves >= threshold px (default 60) and is mostly horizontal
// (|dx| >= 2 x |dy|, about 27 degrees) within 800 ms, with one finger.
// Reduced motion: no slide animation, the tab just changes.
//
// Usage:
//   import { wireSwipe } from './kit/swipe.js';
//   wireSwipe({ ignore: '.av, .rc, .pd-run' });
// Options:
//   nav:       selector for the tab links (default 'nav.tabs a[href^="#"]')
//   area:      element that listens (default document)
//   main:      element that gets the slide-in animation (default 'main')
//   ignore:    extra CSS selector of areas that keep their own gestures
//   threshold: px (default 60)
//   go:        function (href, dir) to navigate; default sets location.hash
//   current:   function (links) -> index; default = the link with aria-current="page", else the hash match
// Returns an unwire() function.

const BASE_IGNORE = 'input, select, textarea, [contenteditable=""], [contenteditable="true"], [role="slider"], nav, .tabs, [data-noswipe]';
const EDGE = 24;

function scrollsSideways(el, stop) {
  for (let n = el; n && n !== stop && n.nodeType === 1; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

export function reducedMotion() {
  try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  catch (e) { return false; }
}

// Pure decision, exported for tests: does this gesture count, and which way?
// Returns 1 (next), -1 (previous) or 0 (not a swipe).
export function swipeDir(dx, dy, ms, threshold) {
  const t = threshold || 60;
  if (ms > 800) return 0;
  if (Math.abs(dx) < t) return 0;
  if (Math.abs(dx) < 2 * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

export function wireSwipe(opts) {
  const o = opts || {};
  const navSel = o.nav || 'nav.tabs a[href^="#"]';
  const area = o.area || document;
  const ignore = BASE_IGNORE + (o.ignore ? ', ' + o.ignore : '');
  const threshold = o.threshold || 60;
  let start = null;

  function links() { return Array.prototype.slice.call(document.querySelectorAll(navSel)).filter(function (a) { return !a.hidden && a.offsetParent !== null; }); }
  function current(ls) {
    if (o.current) return o.current(ls);
    let i = ls.findIndex(function (a) { return a.getAttribute('aria-current') === 'page'; });
    if (i < 0) i = ls.findIndex(function (a) { return a.getAttribute('href') === location.hash; });
    return i < 0 ? 0 : i;
  }
  function go(href, dir) {
    if (o.go) { o.go(href, dir); return; }
    location.hash = href.replace(/^#/, '');
  }
  function animate(dir) {
    if (reducedMotion()) return;
    const m = typeof o.main === 'string' || !o.main ? document.querySelector(o.main || 'main') : o.main;
    if (!m || !m.animate) return;
    try { m.animate([{ transform: 'translateX(' + (dir > 0 ? 24 : -24) + 'px)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'ease-out' }); }
    catch (e) {}
  }

  function onStart(e) {
    start = null;
    if (!e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const w = window.innerWidth || document.documentElement.clientWidth;
    if (t.clientX < EDGE || t.clientX > w - EDGE) return;
    const el = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
    if (!el || el.closest(ignore)) return;
    if (scrollsSideways(el, document.body)) return;
    start = { x: t.clientX, y: t.clientY, at: Date.now() };
  }
  function onMove(e) {
    if (start && e.touches && e.touches.length > 1) start = null;
  }
  function onEnd(e) {
    if (!start) return;
    const t = e.changedTouches && e.changedTouches[0];
    const s = start; start = null;
    if (!t) return;
    const sel = window.getSelection && window.getSelection();
    if (sel && String(sel).length) return;
    const dir = swipeDir(t.clientX - s.x, t.clientY - s.y, Date.now() - s.at, threshold);
    if (!dir) return;
    const ls = links();
    if (ls.length < 2) return;
    const i = current(ls) + dir;
    if (i < 0 || i >= ls.length) return;
    go(ls[i].getAttribute('href'), dir);
    try { ls[i].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) {}
    animate(dir);
  }
  function onCancel() { start = null; }

  area.addEventListener('touchstart', onStart, { passive: true });
  area.addEventListener('touchmove', onMove, { passive: true });
  area.addEventListener('touchend', onEnd, { passive: true });
  area.addEventListener('touchcancel', onCancel, { passive: true });
  return function unwire() {
    area.removeEventListener('touchstart', onStart);
    area.removeEventListener('touchmove', onMove);
    area.removeEventListener('touchend', onEnd);
    area.removeEventListener('touchcancel', onCancel);
  };
}
