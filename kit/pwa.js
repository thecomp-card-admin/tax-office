// Comp Kit PWA helpers: service worker registration, install button, online pill.
export function registerSW(swUrl, scope) {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register(swUrl, scope ? { scope: scope } : undefined)
    .then(function (reg) {
      // When a new SW takes over, reload once so the new shell is used: now if you are looking and not typing, else as soon
      // as that is true. Only on updates (first install has no previous controller).
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', function () { if (hadController) reloadWhenFree(); });
      // The new worker asks each open page whether it looks after its own reload. An older page can't answer.
      navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.type === 'comp-kit?' && e.ports && e.ports[0]) e.ports[0].postMessage('here'); });
      if (navigator.serviceWorker.startMessages) navigator.serviceWorker.startMessages();
      return reg;
    })
    .catch(function (e) { console.warn('[pwa] SW failed', e); return null; });
}

// Typing = the cursor is in a field, or a field holds something you typed that hasn't been submitted or saved yet.
const typed = new Set(); let waiting = false;
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('input', function (e) { const t = e.target; if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName) && !/^(range|checkbox|radio|file)$/.test(t.type)) typed.add(t); }, true);
  document.addEventListener('submit', function () { typed.clear(); }, true);
  if (typeof window !== 'undefined') window.addEventListener('comp:saved', function () { typed.clear(); });
}
export function isTyping() {
  const a = document.activeElement;
  if (a && (/TEXTAREA|SELECT/.test(a.tagName) || (a.tagName === 'INPUT' && !/^(button|submit|range|checkbox|radio|file)$/.test(a.type)) || a.isContentEditable)) return true;
  return Array.from(typed).some(function (t) { return t.isConnected && t.value !== ''; });
}
export function reloadWhenFree() {
  if (waiting) return; waiting = true;
  let iv = null;
  const go = function () { if (document.hidden || isTyping()) return; clearInterval(iv); document.removeEventListener('visibilitychange', go); location.reload(); };
  document.addEventListener('visibilitychange', go);
  iv = setInterval(go, 3000); go();
}

// Wires an install button: hidden until the browser offers install.
export function wireInstall(button) {
  if (!button) return;
  let deferred = null;
  button.hidden = true;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e; button.hidden = false;
  });
  button.addEventListener('click', function () {
    if (!deferred) return;
    deferred.prompt();
    deferred.userChoice.finally(function () { deferred = null; button.hidden = true; });
  });
  window.addEventListener('appinstalled', function () { button.hidden = true; });
}

export function isStandalone() {
  return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}

export function wireOnline(el) {
  if (!el) return;
  function paint() {
    el.textContent = navigator.onLine ? 'online' : 'offline';
    el.dataset.state = navigator.onLine ? 'on' : 'off';
  }
  window.addEventListener('online', paint);
  window.addEventListener('offline', paint);
  paint();
}
