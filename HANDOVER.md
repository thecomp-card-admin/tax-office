# HANDOVER: Tax Office v0.2 (2026-12-18)

## Built
- From Comp Kit v0 (kit/ copied unchanged). Storage key `tax-office:data`, schema 1: `{ settings: {rate, cap, amberPct, redPct, snoozeMin}, log: [{id, at, day, kind: snooze|scroll|spend, min|amt}] }`.
- Tabs: Office (monthly bill, month picker), Snooze, Scroll, Spend, Settings (+ backup), Help (Shortcuts steps, math, privacy).
- `?log=snooze` (optional `&min=N`): logs once, strips the param with replaceState, ignores a repeat within 60 s. Works in demo mode too (`?demo=1&log=snooze`).
- Total tax = snooze min × rate/60 + scroll min × rate/60 + spend over cap. Spend under the cap is not taxed.
- `/echo/`: semicircle gauge (green/amber/red), +$5/10/20/25/50/100, Undo, Snooze, link to full app. Fits 1280x800.
- Demo seed uses `ago` (days before today) and is clamped to the current month, so demo footage always shows a full month.

## Tested (tests/offline.js, headless Chromium)
- 14/14 checks pass: precache 17/17, snooze dedupe, math, offline `/` and `/echo/`, echo fit, demo isolation, no console errors.

## Known gaps
- Not tested on a real iPhone Shortcut run or on the Echo's Silk yet.
- If the phone is locked when snooze fires, iOS may open the URL only after unlock; the entry is stamped at open time.
- v2 meters (Delivery, Bulk, Unspent, Paid Off, Cooldown Cart, Remorse Ghost) not started; slot 1/10–1/16.

## v0.2 (2026-12-18, VP picked identity B)
- Identity "City Hall": the Office of Habit Revenue. Manila forms on dark civic green, Georgia + Courier (system fonts), numbered LINE items, green-bar ledger lists, blue rubber stamps (Assessed / Nothing owed / Penalty; Echo: In order / Notice / Penalty), brass seal. All in `theme.css` (Comp Kit v0.2 hooks). Voice: File, Void, Form HB-1, Assessed, Hobby allowance. New icons + manifest colors.
- Screen Time: iOS keeps ~4 weeks and has no export or Shortcuts action. Two paths:
  - Nightly Shortcut (Time of Day automation, Run After Confirmation, Ask for Input number, Open URLs `?log=scroll&min=<input>`). One number per day; filing a day again replaces it. Optional `&day=YYYY-MM-DD`.
  - Backfill box + CSV import on the Scroll tab: `YYYY-MM-DD, minutes` (or `M/D/YYYY`; minutes as `145`, `2h 25m`, `2:25`).
- Tests: 20+ checks incl. ?log=scroll, same-day replace, backfill parse.

## Open
- Hobby allowance (Spend Gauge) purpose under review with VP: manual logging duplicates Monarch/Viceroy. Options in the 12-18 brain note.
- Nightly Shortcut and Silk not yet tested on device (HQ ask ops-device-checks-slate).

## v0.3 (2026-12-18, VP decisions 16:20 + 16:24)
- Hobby allowance optional: Settings "Count hobby spend over the cap in the total" (`settings.countOver`, default **off**). Office meter says "not in total" when off.
- Monthly estimate: Spend tab, per month (`est['YYYY-MM']`). Gauge spend = the larger of logged spend and the estimate (never added).
- `?log=scroll&batch=YYYY-MM-DD:min,...` files many days in one link (max 62; junk and 0 skipped; same day replaces).
- Scroll entries are one per day with a fixed id `scroll-YYYY-MM-DD` (schema 2; migration keeps the newest line when a day had two). The Scroll form now replaces the day too.
- Help: 6 copy-ins for the iOS 27 "Describe a Shortcut" builder, two per Shortcut (File Snooze, File Screen Time nightly, Backfill: prompt loop / screenshots → Extract Text → Use Model). `copyins.js`; URL filled at runtime.
- Swipe: Comp Kit v0.3 `kit/swipe.js` (left = next tab).
- Tests: 42/42 (`CHROME=/usr/bin/google-chrome node tests/offline.js` in the cloud workspace).

## v0.4 (2026-12-18, accounts + sync; VP approved the Phase 0 design A-D at 16:36)
- Comp Kit v0.4 files: `kit/account.js` (email-code sign-in, shared session `comp-acct` on the origin), `kit/sync.js` (offline queue, newest-wins merge, markers), `kit/account-ui.js` (Settings card "Records office" + header chip), `supabase/slate.sql` (copy of comp-kit's).
- `config.js`: Supabase URL + publishable key (same project as Habits, public by design). No secret key anywhere.
- Records: `set/main`, `log/<id>` (scroll = `scroll-YYYY-MM-DD`), `est/<YYYY-MM>`. First sign-in on a device: pull (account wins), then upload what only this device has; backup offered first.
- Echo `/echo/` uses the same session as the full app in that browser (sign in once in Silk).
- Tests: `npm test` (offline, 42) + `npm run test:sync` (24; real Postgres 16 + slate.sql through tests/supa-standin.js: first upload, fresh-device download, Echo tap reaches the phone, same-day convergence, delete markers, offline queue, token refresh, revoked session keeps data, other-account pause + adopt, demo never calls out).
- Needs VP's one-time Supabase steps before sync works live (SQL, email template with the code).

## 29 Dec 2026: working rules and the offline copy
- `AGENTS.md` (and `CLAUDE.md`, which points to it): goal, finish line, outside judge, what never to do.
- `sw.js`: an update deletes only this app's own old copy, a new version stores fresh files, and a server error is never saved over a good page. Before, an update also wiped the other apps' saved copies in the same browser, and could store files up to 10 minutes old.
- `tests/sw-cache.js` checks all three on every `npm test`. It fails on the old `sw.js`.
- Reviewed by ChatGPT and Gemini from a written description, not from the code. Not checked on a real iPhone or the Echo.

## 30 Dec 2026: Comp Kit 1.0 core (v0.6.0)
- New `kit/merge.js`, `store.js`, `sync.js`, `account.js`, `account-ui.js`, `backup.js`, `pwa.js`. Only something you delete is ever deleted in the account. Two tabs, Reset, an old backup, full storage or a damaged copy no longer can. What changed and why: comp-kit HANDOVER.md, v1.0.
- Saved data moved to `tax-office:v2` by itself on first open. `tax-office:data` stays as a copy for older versions.
- A failed save shows a red "NOT SAVED" bar, and the "filed" or "saved" message says so too.
- Undo: branch `backup/before-sync-core`.
