// Example app wiring for the template: a tiny tally counter.
// Replace this file (and index.html content) when starting a new app.
import { createStore } from './kit/store.js';
import { fmt } from './kit/fmt.js';

export const store = createStore({
  app: 'comp-kit-demo',        // change per app: it is the storage key + backup id
  schema: 2,
  defaults: { tallies: [{ id: 'a', name: 'Reps', n: 0 }, { id: 'b', name: 'Cards ripped', n: 0 }] },
  migrate: {
    // Example migration: schema 1 stored { counts: { name: n } }, schema 2 stores an array.
    1: function (d) {
      const t = Object.keys(d.counts || {}).map(function (k, i) { return { id: 'm' + i, name: k, n: d.counts[k] }; });
      return { tallies: t };
    }
  },
  demoSeedUrl: new URL('./demo/seed.json', import.meta.url).href
});

export function total(data) { return data.tallies.reduce(function (s, t) { return s + t.n; }, 0); }
export function bump(id, by) {
  store.update(function (d) { d.tallies.forEach(function (t) { if (t.id === id) t.n = Math.max(0, t.n + by); }); });
}
export { fmt };
