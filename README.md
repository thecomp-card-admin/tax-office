# Comp Kit

Static starter for small phone-first apps. Plain HTML/CSS/JS, no build step, no framework, no trackers, no external calls.

What you get:

- Installable PWA with a service worker, so it works offline on GitHub Pages
- `kit/store.js`: localStorage wrapper with a versioned schema, migrations, and JSON export/import
- `kit/backup.js`: Export / Import / Reset panel, plus a demo banner and toast
- `/echo/`: big-tap, high-contrast landscape layout for a 1280x800 Echo Show 8 in Silk
- Demo mode: `?demo=1` loads `demo/seed.json` into sessionStorage and never touches real data
- `kit/fmt.js`: number, percent, money, compact and local-date helpers
- `kit/kit.css`: dark theme, system fonts

## Start a new app from this template

1. On GitHub: **Use this template → Create a new repository**. Public repo if you want free Pages.
2. Clone it next to your other app repos (not inside OneDrive).
3. Rename the app:
   - `app.js`: set `app:` in `createStore` to a new short id (it is the storage key and the backup id). Set `schema: 1`, your `defaults`, and remove the example migration.
   - `manifest.webmanifest`: `name`, `short_name`, colors.
   - `index.html` / `echo/index.html`: title and content.
   - `sw.js`: set `VERSION` to `<app>-v0.1.0` and list every file in `ASSETS`.
   - `icons/`: replace the PNGs (192, 512, maskable 512) and `icon.svg`.
4. Replace `demo/seed.json` with fake data in the shape of your `defaults` (`{ "schema": 1, "data": { ... } }`).
5. Settings → Pages → Deploy from branch → `main` / root. URL: `https://<user>.github.io/<repo>/`.

## Rules that keep it working

- Use relative paths everywhere (`kit/kit.css`, `../sw.js`). Pages serves the app under `/<repo>/`.
- Every deploy: bump `VERSION` in `sw.js`. Phones keep the old cache until it changes.
- Add any new file to `ASSETS` in `sw.js`, or it will not load offline.
- Changing the shape of saved data: bump `schema` and add `migrate[oldSchema] = (data) => newData`. Never edit old migrations.
- Data lives on one device. Tell users to export backups.

## Storage API

```js
import { createStore } from './kit/store.js';
const store = createStore({ app: 'my-app', schema: 1, defaults: { items: [] }, migrate: {}, demoSeedUrl: 'demo/seed.json' });
await store.ready;            // demo seed loaded (no-op otherwise)
store.get();                  // current data
store.update(d => { d.items.push(x); });
store.subscribe(render);      // called after every save
store.download();             // backup file
store.importJSON(text);       // { ok, error }
store.demo;                   // true when ?demo=1
```

## Local test

```
python -m http.server 8000
```
Open `http://localhost:8000/`. Service workers need `localhost` or HTTPS.
