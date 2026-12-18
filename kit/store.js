// Comp Kit storage adapter.
// Versioned localStorage envelope + JSON export/import + demo isolation.
// Demo mode (?demo=1) reads/writes sessionStorage under a separate key and
// never touches the real data key.

export function isDemo() {
  try { return new URLSearchParams(location.search).get('demo') === '1'; }
  catch (e) { return false; }
}

function tryStorage(kind) {
  try {
    const s = window[kind];
    const k = '__ck_probe__';
    s.setItem(k, '1'); s.removeItem(k);
    return s;
  } catch (e) { return null; }
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }

/**
 * createStore({ app, schema, defaults, migrate, demoSeedUrl })
 * - app: short id, used as the storage key prefix and checked on import
 * - schema: current schema number (int)
 * - defaults: object used when nothing is stored yet
 * - migrate: { [fromVersion]: (data) => dataAtFromVersionPlusOne }
 * - demoSeedUrl: JSON file loaded into the demo namespace when ?demo=1
 */
export function createStore(opts) {
  const app = opts.app;
  const schema = opts.schema || 1;
  const defaults = opts.defaults || {};
  const migrate = opts.migrate || {};
  const demo = isDemo();
  const backend = demo ? tryStorage('sessionStorage') : tryStorage('localStorage');
  const key = demo ? app + ':demo' : app + ':data';
  let memory = null;   // fallback if storage is blocked
  let cache = null;
  const listeners = new Set();

  function readRaw() {
    if (!backend) return memory;
    try { return backend.getItem(key); } catch (e) { return memory; }
  }
  function writeRaw(str) {
    memory = str;
    if (!backend) return false;
    try { backend.setItem(key, str); return true; }
    catch (e) { console.warn('[store] write failed', e); return false; }
  }

  function upgrade(env) {
    let v = env.schema || 1;
    let data = env.data;
    if (v > schema) throw new Error('Backup is from a newer app version (schema ' + v + ').');
    while (v < schema) {
      const fn = migrate[v];
      if (!fn) throw new Error('No migration from schema ' + v);
      data = fn(data);
      v++;
    }
    return Object.assign(clone(defaults), data);
  }

  function load() {
    const raw = readRaw();
    if (!raw) { cache = clone(defaults); return cache; }
    try {
      const env = JSON.parse(raw);
      cache = upgrade(env);
      if ((env.schema || 1) !== schema) save(cache);
    } catch (e) {
      console.warn('[store] corrupt data, keeping a copy and resetting', e);
      try { backend && backend.setItem(key + ':corrupt:' + Date.now(), raw); } catch (_) {}
      cache = clone(defaults);
    }
    return cache;
  }

  function save(data) {
    cache = data;
    const ok = writeRaw(JSON.stringify({ app: app, schema: schema, updatedAt: new Date().toISOString(), data: data }));
    listeners.forEach(function (fn) { try { fn(cache); } catch (e) {} });
    return ok;
  }

  const store = {
    app: app, schema: schema, demo: demo,
    persistent: !!backend && !demo,
    get: function () { return cache || load(); },
    set: function (data) { return save(data); },
    update: function (fn) {
      const cur = store.get();
      const next = fn(cur);
      return save(next === undefined ? cur : next);
    },
    subscribe: function (fn) { listeners.add(fn); return function () { listeners.delete(fn); }; },
    reset: function () { return save(clone(defaults)); },
    exportJSON: function () {
      return JSON.stringify({ app: app, schema: schema, demo: demo, exportedAt: new Date().toISOString(), data: store.get() }, null, 2);
    },
    importJSON: function (text) {
      let env;
      try { env = JSON.parse(text); } catch (e) { return { ok: false, error: 'Not valid JSON.' }; }
      if (!env || env.app !== app) return { ok: false, error: 'Backup is for "' + (env && env.app) + '", not "' + app + '".' };
      try { save(upgrade(env)); return { ok: true }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
    download: function (filename) {
      const stamp = new Date().toISOString().slice(0, 10);
      const name = filename || (app + (demo ? '-DEMO' : '') + '-backup-' + stamp + '.json');
      const blob = new Blob([store.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      return name;
    },
    ready: Promise.resolve()
  };

  // Demo: seed the session namespace once per tab from the seed file.
  if (demo && opts.demoSeedUrl && !readRaw()) {
    store.ready = fetch(opts.demoSeedUrl, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (seed) {
        if (!seed) return;
        const env = seed.data ? seed : { schema: schema, data: seed };
        save(upgrade(env));
      })
      .catch(function (e) { console.warn('[store] demo seed failed', e); });
  }

  // Ask the browser not to evict data (best effort, mostly Android Chrome).
  if (!demo && navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then(function (p) { if (!p) navigator.storage.persist(); }).catch(function () {});
  }

  return store;
}
