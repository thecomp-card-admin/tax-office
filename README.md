# Tax Office (Office of Habit Revenue)

One page, several meters, one monthly "total tax". It is a **virtual** tax: no real charges, no bank links, no accounts, no network calls. Built from [Comp Kit](https://github.com/thecomp-card-admin/comp-kit).

- **Snooze Meter**: an iOS Shortcuts automation (Alarm → Is Snoozed → Open URLs) opens `?log=snooze`. Tax = snooze minutes × your hourly rate. Setup steps are on the app's Help tab.
- **Doom Scroll Tax**: one Screen Time number per day, filed by an iOS Shortcut (`?log=scroll&day=D#raw=<activity list>`, or `&min=N`), typed in, or backfilled (paste or CSV, last ~4 weeks). Tax = minutes × hourly rate.
- **Spend Gauge**: hobby spend vs a monthly cap you set, amber/red thresholds. Only spend over the cap counts toward the tax. Big-tap Echo Show 8 layout at `/echo/`.

Your rate, cap and logs live in this browser's localStorage only. Nothing personal is in this repo. `?demo=1` loads fake data (demo rate $20/hr, cap $300) into sessionStorage for screen recordings.

## Run locally
```
python -m http.server 8000
```
Open `http://localhost:8000/`.

## Test
```
npm install
npx playwright install chromium
npm test
```
`tests/offline.js` serves the repo under `/tax-office/` (like GitHub Pages) and checks: every precached file exists, SW cache count equals `ASSETS`, `?log=snooze` logs once and strips the param, the tax math, offline reload of `/` and `/echo/`, `/echo/` fits 1280x800, demo isolation, and no console errors.

## Deploy rules (from Comp Kit)
- Bump `VERSION` in `sw.js` on every deploy and add any new file to `ASSETS`.
- Relative paths only.
