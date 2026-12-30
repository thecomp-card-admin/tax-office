// Comp Kit storage adapter (v1.0).
// One saved value per app, `<app>:v2` = { data, hist }: your data and its sync history are written together or not at all.
//
// - update(fn) reloads first when another tab saved, runs fn on the newest data, then notes which records fn changed or
//   deleted. That note is the only way a delete is ever made. Anything that goes missing any other way is only missing.
// - Every save is first put in a small note of its own (`<app>:j:<tab>`), so two tabs that save in the same instant both
//   keep their entry even when one overwrites the other's main copy.
// - A failed save is undone on screen, said out loud (merge.js) and returned as false.
// - `<app>:data` stays behind as a readable copy for older versions of the app (an old tab, an offline copy, an undo).
//   What an older version writes there is read as edits. It can add or change, never delete.
// - Demo mode (?demo=1) lives in sessionStorage and never touches any of this.
import {
  DAMAGED, FULL, MOVED, NOSTORE, OLDCOPY, binAdd, clone, freshHist, hashText, index, keyOf, markDelete, markEdit, oldHist, ownU, saveFailed, saveProblem,
  saveWorked, sig, split, wasBefore
} from './merge.js';

export function isDemo() {
  try { return new URLSearchParams(location.search).get('demo') === '1'; }
  catch (e) { return false; }
}
// Full storage can still be read, so "can't write right now" is not "no storage".
function openStorage(kind) {
  try { const s = window[kind]; if (!s) return null; s.getItem('__ck_probe__'); return s; } catch (e) { return null; }
}
const SETTLE = 3000, STALE_NOTE = 15000;

/**
 * createStore({ app, schema, defaults, migrate, demoSeedUrl, toRecords, apply, optional })
 * - app: short id, used as the storage key prefix and checked on import
 * - schema: current schema number (int)
 * - defaults: object used when nothing is stored yet
 * - migrate: { [fromVersion]: (data) => dataAtFromVersionPlusOne }
 * - demoSeedUrl: JSON file loaded into the demo namespace when ?demo=1
 * - toRecords / apply: how the data splits into records. Apps with sync hand these to createSync. Without either, lists
 *   split by `id`, objects by key, and anything else counts as one record.
 * - optional: top-level parts a backup may lack because an older version of the app didn't have them yet
 */
export function createStore(opts) {
  const app = opts.app;
  const schema = opts.schema || 1;
  const defaults = opts.defaults || {};
  const migrate = opts.migrate || {};
  const demo = isDemo();
  const backend = demo ? openStorage('sessionStorage') : openStorage('localStorage');
  const KEY = demo ? app + ':demo' : app + ':v2', REV = app + ':rev', OLD = app + ':data', OLDSYNC = app + ':sync', KEEP = app + ':before-v2';
  const NOTE = app + ':j:', tab = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const listeners = new Set();
  let data = null, hist = null, seen = new Map();     // seen: record -> its JSON, as last saved
  let lastRaw = null, lastRev = null, busy = false, blocked = '', notes = [], noteTimer = null, copyTimer = null, copyAt = 0;
  let bound = !!(opts.toRecords && opts.apply), who = null;
  let toRecords = opts.toRecords || autoRecords, apply = opts.apply || autoApply;

  // ---- Records without help from the app
  function autoRecords(d) {
    const out = [];
    Object.keys(d || {}).forEach(function (top) {
      const v = d[top], ids = {};
      if (Array.isArray(v) && v.length && v.every(function (x) { const ok = x && typeof x === 'object' && x.id != null && !ids[x.id]; if (ok) ids[x.id] = 1; return ok; })) v.forEach(function (x) { out.push({ store: top, id: String(x.id), data: x }); });
      else if (v && typeof v === 'object' && !Array.isArray(v)) Object.keys(v).forEach(function (id) { if (v[id] !== undefined) out.push({ store: top, id: id, data: v[id] }); });
      else if (!(Array.isArray(v) && !v.length) && v !== undefined) out.push({ store: '~', id: top, data: v });
    });
    return out;
  }
  function autoApply(d, st, id, v) {
    if (st === '~') { if (v == null) { if (defaults[id] !== undefined) d[id] = clone(defaults[id]); else delete d[id]; } else d[id] = v; return; }
    if (d[st] == null) d[st] = defaults[st] !== undefined ? clone(defaults[st]) : {};
    if (Array.isArray(d[st])) { const i = d[st].findIndex(function (x) { return x && String(x.id) === id; }); if (v == null) { if (i >= 0) d[st].splice(i, 1); } else if (i >= 0) d[st][i] = v; else d[st].push(v); }
    else if (v == null) delete d[st][id]; else d[st][id] = v;
  }

  // ---- Reading
  function get(k) { try { return backend ? backend.getItem(k) : null; } catch (e) { return null; } }
  function put(k, v) { try { backend.setItem(k, v); return true; } catch (e) { return false; } }
  function drop(k) { try { backend.removeItem(k); } catch (e) {} }
  function keys(prefix) { const out = []; try { for (let i = 0; i < backend.length; i++) { const k = backend.key(i); if (k && k.indexOf(prefix) === 0) out.push(k); } } catch (e) {} return out; }
  function signedIn() { return who ? !!who() : false; }

  function newer(v) { const e = new Error('Backup is from a newer app version (schema ' + v + ').'); e.newer = true; return e; }
  function upgrade(env) {
    let v = env.schema || 1, d = env.data;
    if (v > schema) throw newer(v);
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('There is no data in it.');
    while (v < schema) {
      const fn = migrate[v];
      if (!fn) throw new Error('No migration from schema ' + v);
      d = fn(d); v++;
    }
    return Object.assign(clone(defaults), d);
  }
  function reindex() { seen = new Map(); toRecords(data).forEach(function (r) { seen.set(keyOf(r), JSON.stringify(r.data)); }); }
  function parse(raw) {
    const env = JSON.parse(raw);
    if (!demo && env.v > 2) throw newer(env.v);
    const h = env.hist && env.hist.recs ? env.hist : freshHist();
    return { data: upgrade(env), hist: h, moved: (env.schema || 1) !== schema };
  }
  function keepDamaged(raw) {
    keys(app + ':corrupt:').sort().slice(0, -2).forEach(drop);
    put(app + ':corrupt:' + Date.now(), raw);
  }
  function start() {            // nothing usable stored
    data = clone(defaults); hist = freshHist(); hist.epoch = 'first';   // the same in every tab, so two tabs on an empty app trust each other's notes
  }

  function load() {
    const raw = get(KEY); let write = false;
    lastRaw = raw; lastRev = get(REV);
    if (raw) {
      try { const s = parse(raw); data = s.data; hist = s.hist; write = s.moved; }
      catch (e) {
        if (e.newer) { block(); return data; }
        console.warn('[store] damaged data, keeping a copy', e);
        if (demo) start(); else { keepDamaged(raw); lastRaw = null; start(); fromOld(true); saveFailed(DAMAGED); write = true; }
      }
    } else if (demo || !backend) start();
    else { start(); write = fromOld(false); }
    if (blocked) return data;
    reindex();
    if (!demo && backend) {
      if (takeNotes()) write = true;
      if (takeOld()) write = true;
      if (write) { if (save()) copySoon(); else if (!saveProblem()) saveFailed(FULL); }
      guardOld();
    }
    return data;
  }
  function block() { blocked = 'older-app'; start(); reindex(); saveFailed(OLDCOPY, true); }

  // First start after the update (or after the main copy was damaged): take over what the older version saved.
  function fromOld(damaged) {
    const raw = get(OLD); if (!raw) return false;
    let env;
    try { env = JSON.parse(raw); data = upgrade(env); }
    catch (e) {
      if (e.newer) { block(); return false; }
      console.warn('[store] damaged data, keeping a copy', e);
      keepDamaged(raw); start(); saveFailed(DAMAGED); return true;
    }
    hist.seen = hashText(raw);
    if (damaged || env.by) return true;                       // data only: the next sync asks the account for everything
    let m = null; try { m = JSON.parse(get(OLDSYNC) || 'null'); } catch (e) {}
    if (m && m.recs && m.linked && raw !== MOVED) hist.old = m;
    if (hist.old && bound) convertOld();
    if (!get(KEEP)) put(KEEP, raw);                           // a safety copy, when there is room
    return true;
  }
  function convertOld() {
    const m = hist.old; delete hist.old;
    binAdd(app, oldHist(m, hist, data, toRecords));
  }

  // ---- Notes: this tab's last few saves, until they are seen in the main copy
  function fold(list) {
    let n = 0;
    list.forEach(function (e) {
      const m = hist.recs[e.k];
      if (m && (m.u > e.m.u || (m.u === e.m.u && m.h >= e.m.h))) return;
      const p = split(e.k); try { apply(data, p.store, p.id, e.m.x ? null : clone(e.data)); } catch (x) { return; }
      hist.recs[e.k] = clone(e.m); n++;
    });
    if (n) reindex();
    return n;
  }
  function takeNotes() {
    let n = 0;
    keys(NOTE).forEach(function (k) {
      if (k === NOTE + tab) return;
      let j = null; try { j = JSON.parse(get(k)); } catch (e) {}
      if (!j || j.ep !== hist.epoch) { if (!j || Date.now() - j.at > STALE_NOTE) drop(k); return; }
      n += fold(j.e);
      if (Date.now() - j.at > STALE_NOTE) old.push(k);
    });
    if (!n) sweep();
    return n;
  }
  const old = [];
  function sweep() { old.splice(0).forEach(drop); }           // notes of closed tabs, once the main copy has them
  function writeNote(list) {
    if (list.length > 200) list = [];                          // a whole import: checked against the main copy instead
    notes = notes.filter(function (e) { return Date.now() - e.t < STALE_NOTE && !list.some(function (x) { return x.k === e.k; }); }).concat(list);
    if (!notes.length) return true;
    clearTimeout(noteTimer); noteTimer = setTimeout(settle, SETTLE);
    return keepNote();
  }
  function keepNote() { return put(NOTE + tab, JSON.stringify({ ep: hist.epoch, at: Date.now(), e: notes })); }
  // Is everything this tab saved still in the main copy? If another tab wrote over it, put it back.
  function settle() {
    if (blocked || !(notes.length || owed)) return true;
    refresh();
    const n = fold(notes) || (owed ? 1 : 0);
    if (n && !save()) { clearTimeout(noteTimer); noteTimer = setTimeout(settle, SETTLE); return false; }
    if (n) tell('other');
    if (!notes.some(function (e) { return Date.now() - e.t < SETTLE - 200; })) { notes = []; drop(NOTE + tab); }
    else { clearTimeout(noteTimer); noteTimer = setTimeout(settle, SETTLE); }
    return true;
  }

  // ---- The readable copy for older versions, and what they write into it
  function intact(env) { return !!env.by && env.by === 'v2:' + hashText(JSON.stringify(env.data)); }
  function copyOld() {
    clearTimeout(copyTimer); copyTimer = null;
    if (demo || !backend || blocked || !data) return;
    if (takeOld()) { if (!save()) return; tell('other'); }
    const d = JSON.stringify(data);
    put(OLD, '{"app":' + JSON.stringify(app) + ',"schema":' + schema + ',"updatedAt":"' + new Date().toISOString() + '","by":"v2:' + hashText(d) + '","data":' + d + '}');
    copyAt = Date.now();
  }
  function copySoon() {
    if (demo || !backend) return;
    if (lastRaw && lastRaw.length < 60000 || (!copyTimer && Date.now() - copyAt > 2000)) { copyOld(); return; }   // a big history waits a moment, so saving stays quick
    if (copyTimer && Date.now() - copyAt > 2000) return;       // a long burst still gets a copy every 2 s
    clearTimeout(copyTimer); copyTimer = setTimeout(copyOld, 250);
  }
  // An older version of the app saved something. New records and edits come in; what it lacks is not a delete.
  function takeOld() {
    const raw = get(OLD); if (!raw || !hist) return 0;
    let env; try { env = JSON.parse(raw); } catch (e) { return 0; }
    if (!env || env.app !== app || intact(env)) return 0;
    const sigNow = hashText(raw); if (sigNow === hist.seen) return 0;
    let recs; try { recs = index(toRecords(upgrade(env))); } catch (e) { return 0; }
    const mine = index(toRecords(data)), bin = []; let n = 0;
    recs.forEach(function (r, k) {
      const h = sig(r.data), m = hist.recs[k], l = mine.get(k);
      if (l && sig(l.data) === h) return;
      if (wasBefore(m, h) || (m && m.n)) return;               // an old value from an old tab, not an edit
      const own = ownU(r); if (own != null && m && own < m.u) return;
      const p = split(k); try { apply(data, p.store, p.id, clone(r.data)); } catch (e) { return; }
      if (l) bin.push({ k: k, data: clone(l.data), why: 'old-tab' });
      markEdit(hist, k, r, l && l.data, signedIn()); n++;
    });
    binAdd(app, bin);
    hist.seen = sigNow;
    if (n) reindex();
    return n || 1;
  }
  // The older version pauses its own sync when its history belongs to another account. Say that it does.
  function guardOld() {
    if (demo || !backend || !bound || blocked) return;
    if (hist && hist.old) return;
    if (get(OLDSYNC) !== MOVED) put(OLDSYNC, MOVED);
  }

  // ---- Writing
  function save(list) {
    const raw = demo
      ? JSON.stringify({ app: app, schema: schema, updatedAt: new Date().toISOString(), data: data })
      : JSON.stringify({ app: app, v: 2, schema: schema, updatedAt: new Date().toISOString(), data: data, hist: hist });
    if (!backend) return false;
    const before = notes, fits = !lastRaw || raw.length <= lastRaw.length;
    let noted = !(list && list.length && !demo) || writeNote(list), ok = (noted || fits) && put(KEY, raw);
    if (!demo && !(ok && noted)) {                             // make room: the copies for older versions go first, one by one
      const gone = [];
      [OLD, KEEP].forEach(function (k) {
        if (ok && noted) return;
        const v = get(k); if (!v) return;
        if (k === OLD) { let env = null; try { env = JSON.parse(v); } catch (e) {} if (env && !intact(env) && hashText(v) !== hist.seen) return; }   // an old tab's save, not read yet
        drop(k); gone.push([k, v]);
        noted = noted || keepNote();
        if (!ok && (noted || fits)) ok = put(KEY, raw);
      });
      if (ok && !noted) keepNote();                            // a delete can make room by itself
      if (!ok) gone.reverse().forEach(function (g) { put(g[0], g[1]); });   // no room, or none to protect it from another tab: not saved, and said so
    }
    if (!ok) { if (list && list.length) { notes = before; if (!notes.length || !keepNote()) drop(NOTE + tab); } return false; }
    lastRaw = raw; owed = false;
    if (!demo) { lastRev = tab + ':' + (++revs); put(REV, lastRev); sweep(); }
    saveWorked();
    try { window.dispatchEvent(new Event('comp:saved')); } catch (e) {}
    return true;
  }
  let revs = 0, turns = 0, owed = false;     // owed: this tab put entries back that another tab wrote over, and that still has to be saved
  function rollback() {
    if (!backend) return;
    try { if (lastRaw) { const s = parse(lastRaw); data = s.data; hist = s.hist; } else start(); } catch (e) { start(); }
    reindex();
    if (notes.length && fold(notes)) owed = true;
  }
  // Another tab saved: take its version. Changes made here outside update() are carried over as edits.
  function refresh(sure) {
    if (demo || !backend || busy || blocked || !data) return false;
    if (!sure) { const r = get(REV); if (r === lastRev) return false; }
    const raw = get(KEY);
    if (raw === lastRaw) { lastRev = get(REV); return false; }
    if (!raw) { lastRaw = null; return false; }                // storage was cleared under us: keep what is on screen
    let s; try { s = parse(raw); } catch (e) { if (e.newer) block(); return false; }
    const loose = []; toRecords(data).forEach(function (r) { const k = keyOf(r), j = JSON.stringify(r.data); if (seen.get(k) !== j) loose.push([k, j]); });
    if (s.hist.epoch !== hist.epoch) { notes = []; loose.length = 0; }   // this device was reset in another tab
    data = s.data; hist = s.hist; lastRaw = raw; lastRev = get(REV);
    reindex();
    turns++;                                                   // sync.js: what this tab downloaded may be gone again
    if (fold(notes) + takeNotes()) { owed = true; clearTimeout(noteTimer); noteTimer = setTimeout(settle, 0); }
    loose.forEach(function (x) { const p = split(x[0]); try { apply(data, p.store, p.id, JSON.parse(x[1])); } catch (e) {} });
    return true;
  }
  function tell(why) { listeners.forEach(function (fn) { try { fn(data, why); } catch (e) { console.warn('[store] a listener failed', e); } }); }

  // Compare with what was last saved and note each change under the record's own name.
  function note(deletes) {
    const next = new Map(), list = [], inside = signedIn(), t = Date.now(), blank = hist.linked ? null : index(toRecords(clone(defaults)));
    toRecords(data).forEach(function (r) {
      const k = keyOf(r), j = JSON.stringify(r.data); next.set(k, j);
      const was = seen.get(k); if (was === j) return;
      const m = markEdit(hist, k, r, was === undefined ? undefined : JSON.parse(was), inside, !!(blank && was !== undefined && blank.has(k) && sig(JSON.parse(was)) === sig(blank.get(k).data)));
      if (m) list.push({ k: k, m: m, data: r.data, t: t });
    });
    seen.forEach(function (was, k) {
      if (next.has(k)) return;
      if (deletes) { list.push({ k: k, m: markDelete(hist, k, JSON.parse(was), inside), t: t }); return; }
      const p = split(k); apply(data, p.store, p.id, JSON.parse(was)); next.set(k, was);
    });
    seen = next;
    return list;
  }
  function change(fn, deletes) {
    if (!data) load();
    if (blocked) { saveFailed(OLDCOPY, true); return false; }
    if (busy) { const r = fn(data); if (r && typeof r === 'object' && r !== data) data = r; return true; }
    refresh(true);
    let list;
    busy = true;
    try {
      const r = fn(data); if (r && typeof r === 'object') data = r;
      list = note(deletes);
    } catch (e) { busy = false; rollback(); throw e; }
    busy = false;
    const ok = save(list);
    if (!ok) { if (!demo) saveFailed(backend ? FULL : NOSTORE); rollback(); }
    else copySoon();
    tell('local');
    return ok;
  }

  // ---- Backups
  function readBackup(text) {
    let env;
    try { env = JSON.parse(text); } catch (e) { return { ok: false, error: 'Not valid JSON, or the file is cut off.' }; }
    if (!env || typeof env !== 'object' || env.app !== app) return { ok: false, error: 'Backup is for "' + (env && env.app) + '", not "' + app + '".' };
    if (env.demo && !demo) return { ok: false, error: 'This is a demo backup. It holds made-up data.' };
    if (!env.data || typeof env.data !== 'object' || Array.isArray(env.data)) return { ok: false, error: 'This backup has no data in it.' };
    let d; const was = env.schema || 1;
    try { d = upgrade({ schema: was, data: clone(env.data) }); } catch (e) { return { ok: false, error: e.newer ? e.message : 'This backup can\'t be read: ' + e.message }; }
    const may = opts.optional || [], raw = was === schema ? env.data : d;
    const need = (env.parts || Object.keys(defaults).filter(function (k) { return may.indexOf(k) < 0; }));
    const lost = need.filter(function (k) { const v = raw[k], w = defaults[k]; return v === undefined || (w && typeof w === 'object' && (!v || typeof v !== 'object' || Array.isArray(v) !== Array.isArray(w))); });
    if (lost.length) return { ok: false, error: 'This backup is missing a part: ' + lost.join(', ') + '. Nothing was changed.' };
    let recs; try { recs = index(toRecords(d)); } catch (e) { return { ok: false, error: 'This backup can\'t be read. Nothing was changed.' }; }
    if (env.records != null && recs.size < env.records) return { ok: false, error: 'This backup is missing ' + (env.records - recs.size) + ' of its ' + env.records + ' records. Nothing was changed.' };
    return { ok: true, data: d, recs: recs };
  }
  function compare(b) {
    if (!data) load(); refresh(true);
    const mine = index(toRecords(data)), blank = index(toRecords(clone(defaults))), out = { add: [], change: [], gone: [], empty: true };
    const untouched = function (k) { return !hist.recs[k] && blank.has(k) && mine.has(k) && sig(mine.get(k).data) === sig(blank.get(k).data); };
    mine.forEach(function (r, k) { if (!untouched(k)) out.empty = false; if (!b.recs.has(k)) { if (!untouched(k)) out.gone.push(k); } });
    b.recs.forEach(function (r, k) { const l = mine.get(k); if (!l || untouched(k)) out.add.push(k); else if (sig(l.data) !== sig(r.data)) out.change.push(k); });
    return out;
  }

  const store = {
    app: app, schema: schema, demo: demo,
    persistent: !!backend && !demo,
    get: function () { if (!data) load(); else if (!busy && refresh()) tell('other'); return data; },
    // Replaces values. Records the new object lacks are kept: only update() can delete.
    set: function (d) { return change(function () { return d; }, false); },
    update: function (fn) { return change(fn, true); },
    // fn(data, why): why = 'local' (saved here), 'other' (another tab), 'sync' (the account)
    subscribe: function (fn) { listeners.add(fn); return function () { listeners.delete(fn); }; },
    // This device only. Sync then stays off here until you turn it back on, so nothing in the account changes.
    reset: function () {
      if (!data) load();
      if (blocked) return false;
      const held = !!(hist.linked || hist.uid || hist.hold || signedIn());
      notes = []; clearTimeout(noteTimer);
      data = clone(defaults); hist = freshHist(); if (held) hist.hold = 1;
      if (!demo && backend) { keys(NOTE).concat(keys(app + ':corrupt:'), [KEEP, app + ':bin', app + ':before-switch']).forEach(drop); drop(OLD); }
      reindex();
      const ok = save(); if (!ok && !demo) { saveFailed(backend ? FULL : NOSTORE); rollback(); }
      if (ok) copyOld();
      tell('local'); return ok;
    },
    exportJSON: function () {
      const d = store.get();
      return JSON.stringify({ app: app, schema: schema, demo: demo, exportedAt: new Date().toISOString(), parts: Object.keys(d), records: index(toRecords(d)).size, data: d }, null, 2);
    },
    // What would this file do? { ok, error, add, change, gone }: counts of records. Nothing is changed.
    checkImport: function (text) {
      const b = readBackup(text); if (!b.ok) return b;
      const c = compare(b); return { ok: true, add: c.add.length, change: c.change.length, gone: c.gone.length };
    },
    // mode 'add' (the default): bring in what isn't here, change and delete nothing. 'replace': make this device match the
    // file; the caller has to show checkImport()'s counts first. What a replace takes away stays under Removed lately.
    importJSON: function (text, mode) {
      const b = readBackup(text); if (!b.ok) return { ok: false, error: b.error };
      if (blocked) return { ok: false, error: OLDCOPY };
      const c = compare(b), all = mode === 'replace' || c.empty;
      if (all && !demo) binAdd(app, c.gone.concat(c.change).map(function (k) { return { k: k, data: JSON.parse(seen.get(k)), why: 'import' }; }));
      const ok = change(function (d) {
        if (all) return clone(b.data);
        c.add.forEach(function (k) { const p = split(k); apply(d, p.store, p.id, clone(b.recs.get(k).data)); });
      }, all);
      if (!ok) return { ok: false, error: saveProblem() || 'It could not be saved.' };
      return { ok: true, added: c.add.length, changed: all ? c.change.length : 0, removed: all ? c.gone.length : 0, kept: all ? 0 : c.gone.length + c.change.length };
    },
    download: function (filename) {
      const stampDay = new Date().toISOString().slice(0, 10);
      const name = filename || (app + (demo ? '-DEMO' : '') + '-backup-' + stampDay + '.json');
      const blob = new Blob([store.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      return name;
    },

    // ---- For sync.js
    bind: function (map) {
      toRecords = map.toRecords; apply = map.apply; bound = true; who = map.signedIn || null;
      if (data && !blocked) { reindex(); if (hist.old) { convertOld(); save(); } guardOld(); }
    },
    blocked: function () { if (!data) load(); return blocked; },
    turns: function () { return turns; },
    peek: function () { if (!data) load(); refresh(); return { data: data, hist: hist }; },
    // fn(data, hist) -> 'data', 'hist' or falsy. All of it is saved, or none of it. Never makes a delete by itself.
    tx: function (fn) {
      if (!data) load();
      if (blocked) return false;
      refresh(true); if (!demo && backend && takeNotes()) owed = true;
      busy = true; let what;
      try { what = fn(data, hist); } catch (e) { busy = false; rollback(); throw e; }
      busy = false;
      if (!what && !owed) return true;
      reindex();
      if (!save()) { saveFailed(backend ? FULL : NOSTORE); rollback(); return false; }
      if (what === 'data') { copySoon(); tell('sync'); }
      return true;
    },
    // Another account's data takes this device over. The old copy is kept aside.
    swap: function (d, h) {
      if (!data) load();
      if (lastRaw) put(app + ':before-switch', lastRaw);
      return store.tx(function (cur, hi) { Object.keys(cur).forEach(function (k) { delete cur[k]; }); Object.assign(cur, d); Object.keys(hi).forEach(function (k) { delete hi[k]; }); Object.assign(hi, h || freshHist()); notes = []; return 'data'; });
    },
    guardOld: guardOld,
    ready: Promise.resolve()
  };

  // Demo: seed the session namespace once per tab from the seed file.
  if (demo && opts.demoSeedUrl && !get(KEY)) {
    store.ready = fetch(opts.demoSeedUrl, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (seed) {
        if (!seed) return;
        const env = seed.data ? seed : { schema: schema, data: seed };
        const d = upgrade(env); change(function () { return d; }, true);
      })
      .catch(function (e) { console.warn('[store] demo seed failed', e); });
  }

  if (!demo && backend && typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', function (e) {
      if (!data || blocked || !e || (e.key && e.key.indexOf(app + ':') !== 0)) return;
      let n = false;
      if (!e.key || e.key === KEY || e.key === REV) n = refresh(true);
      else if (e.key.indexOf(NOTE) === 0 && e.newValue) { n = refresh(true); if (takeNotes()) { n = true; owed = true; } if (owed) settle(); }
      else if (e.key === OLD) { refresh(true); n = takeOld() && save(); if (n) copySoon(); }
      else if (e.key === OLDSYNC) guardOld();
      if (n) tell('other');
    });
    const leave = function () { if (copyTimer) copyOld(); };
    window.addEventListener('pagehide', leave);
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') leave(); else if (data && !blocked) { const n = refresh(true), m = takeNotes(); if (m) owed = true; if (owed) settle(); if (n || m) tell('other'); }
    });
  }
  if (!demo && !backend) saveFailed(NOSTORE, true);

  // Ask the browser not to evict data (best effort, mostly Android Chrome).
  if (!demo && navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then(function (p) { if (!p) navigator.storage.persist(); }).catch(function () {});
  }

  return store;
}
