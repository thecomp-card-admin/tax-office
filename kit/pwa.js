// Comp Kit PWA helpers: service worker registration, install button, online pill.
export function registerSW(swUrl, scope) {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register(swUrl, scope ? { scope: scope } : undefined)
    .then(function (reg) {
      // When a new SW takes over, reload once so the new shell is used.
      // Only reload on updates (first install has no previous controller).
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (reloaded || !hadController) return;
        reloaded = true;
        if (!document.hidden) location.reload();
      });
      return reg;
    })
    .catch(function (e) { console.warn('[pwa] SW failed', e); return null; });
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
