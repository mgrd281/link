---
name: linkyo-analytics
description: Linkyo's cookie-free page statistics (views, visitors and taps on creator pages, the beacon island, /api/collect, the page_stats tables, the dashboard's Stats, Home week and editor chip, the console's views30) and the loading times of real visits (web_vitals, "Wie schnell Seiten laden"). Use when touching features/analytics/**, features/vitals/**, app/api/collect, when a new page or folder under app/[locale] is made (its kind goes into a list), app/u/[username]/layout.tsx's island, features/app/{stats.ts,analytics-screen.tsx,home-screen.tsx,block-editor.tsx}, features/admin/live-customers.ts's page stats, the page_stats migration, or when adding a metric or dimension, or when the privacy wording about counting changes.
---

# Linkyo analytics (cookie-free, first-party)

Decision records: `docs/DECISIONS/*cookie-free-analytics*` (supersedes ADR 0008's beacon note), ADR 0141 (loading times). Data layer:
the `linkyo-supabase` skill. Dashboard screens: `linkyo-creator-dashboard`. Console: `linkyo-team-console`.

## The rules (never bend them)

- **No cookie, no device storage, no fingerprint.** The island reads and writes nothing on the visitor's device:
  no `document.cookie`, `localStorage`, `sessionStorage`, IndexedDB, canvas, screen size, language or user agent
  in the browser. `features/analytics/beacon.test.ts` runs the script in a fake browser, reads its text and fails
  otherwise.
- **No IP address or browser string is stored.** The server hashes (page, address, user agent) with the day's
  salt and drops both; the database has no column for either (pgTAP checks the schema).
- **Daily salted hash.** HMAC-SHA-256 under a random 32-byte salt per Berlin day (`page_stats_salt()`, its own
  service-only table, never next to the counts). Salts and visitor hashes of finished days are deleted every hour
  (`page_stats_purge`, cron `linkyo-purge-page-stats`). A visitor counts once a day.
- **Same origin only.** The beacon posts to `/api/collect` on the page's own origin; the route refuses other
  origins (`Sec-Fetch-Site`, `Origin`). No third-party script, pixel or host, ever (CLAUDE.md privacy).
- **A tap is a link or a button, never a tab.** `tap()` counts `a[href]`, `button:not([role=tab])` and `[role=button]` inside a block: a month tab only switches the dates an events block shows (ADR 0096), and a `<summary>` (a long list's fold) keeps its own role. A control that should or should not count changes this selector, `beacon.test.ts` (one case each) and ADR 0081 in the same commit.
- **GPC and DNT** stop counting twice: the island sends nothing, and the route ignores `Sec-GPC: 1` / `DNT: 1`.
- **At most 2 KB gzip** added to a page. The page carries the island twice (the script element and, escaped, the
  RSC payload of the server layout), so one copy must stay under 1 KB (the unit test); the e2e counts the copies
  in the page's HTML and checks copies × the island's gzip size. It is inline script, not a client component: Turbopack bundles a layout's client components into one chunk,
  so a component would ship with the switch off. Keep it plain ES2015, no imports.
- **Off in production behind `LINKYO_ANALYTICS`** (`lib/flags.ts`, server only, exactly `on`). Off: no island on
  `/u` (zero bytes), `/api/collect` answers 204 and stores nothing, Stats keep "coming soon". Tests set it on
  (`playwright.config.ts`). It goes on only after the migration is on the hosted project (F0) and the Datenschutz
  paragraph is published (on since 2026-11-25, ADR 0081, "Update"). The paragraph is `statistik()` in
  `features/legal/texts.ts`, shown only while the switch is on (`datenschutz({ statistics })`), worded from what the code
  does; a sentence the owner has not released carries `REVIEW.check` ([ADR 0142](../../../docs/DECISIONS/0142-owner-releases-legal-texts.md)). Change that
  text in the same commit as any change to what is counted, and keep ADR 0081's description in step with it.
- **Never fake.** The demo's numbers are samples, labelled "Beispieldaten" (also the CSV's file name). A real
  account sees measured numbers only: days before counting began (`since`) are gaps and empty CSV cells, never 0;
  a change against the period before shows only when that period was counted from its first day; a failure is a
  failure ("Zahlen nicht geladen" with "Noch einmal versuchen"), never zeros.
- **Hosted database without the statistics:** a missing function or table (`missingStats`: `PGRST202`,
  `PGRST205`, `42883`, `42P01`) means "not counting", in the route, the dashboard and the console.

## Map

| What | Where |
|---|---|
| Island (views, taps) | `features/analytics/beacon-script.ts` (`beaconScript(page)`), written as `<script data-beacon>` by `app/u/[username]/layout.tsx` when `found && analyticsEnabled()` |
| Route | `app/api/collect/route.ts` → `features/analytics/server/collect.ts` (`collect` POST, `ownerStats` GET) |
| Filters | `features/analytics/filter.ts` (`isBot`, `optedOut`, `isPrefetch`, `fromOwnPage`) |
| Referrer groups | `features/analytics/referrer.ts` (`REFERRER_GROUPS` mirrors the list in `page_stats_record`; a test compares) |
| Visitor hash, days | `features/analytics/visitor.ts` (server only), `features/analytics/days.ts` (Berlin days) |
| Shapes | `features/analytics/answer.ts` (`parseOwnerStats`, `parseConsoleStats`, `missingStats`) |
| Console data | `features/analytics/console.ts` (`withPageStats`, `measured`, `viewsPerDay`) used by `features/admin/live-customers.ts` (`viewsMeasured`, `pageViews`) |
| Dashboard | `features/app/stats.ts` (`useLiveStats(account, range)`, `fetchLiveStats`, `toLiveStats`, `statsCsv`), `analytics-screen.tsx`, `home-screen.tsx` (week card), `block-editor.tsx` (count chip) |
| Database | `supabase/migrations/20261125100000_page_stats.sql`, `supabase/tests/page_stats.test.sql` |
| Messages | `app.analytics.*`, `app.home.stats.*` |
| Tests | `features/analytics/*.test.ts`, `features/analytics/server/collect.test.ts`, `features/app/stats.test.ts`, `e2e/analytics-real.spec.ts` (`@real`) |

## How a view becomes a number

0. **Pages that count nothing.** The island stops at once on a page that carries `[data-page-paused]` (a paused
   page's offline view, `features/creator/paused-page.tsx`; no other file may name that attribute,
   `features/vitals/marks.test.ts`) or `[data-uncounted]` (anything served under `/u/<name>` that
   is not the page: the media kit's root, ADR 0095). The `/u` layout writes the island into every page it serves,
   so a new sub-page of a creator that must not count marks its root `data-uncounted`; `beacon.test.ts` covers both
   markers and a step from the kit to the page (that view is a step inside the page, `s: "page"`). The dashboard's
   previews draw the kit too: it carries the marker there as well, and nothing in the dashboard runs the island.
1. The page is seen (visible, not prerendered): `{ p: username, t: "v", r: referrer host, s?: "qr" }`.
   `s: "qr"` also comes from the desktop QR code of the page (ADR 0101): its `/u` codes carry `?src=qr`, so a scan is
   a view from "QR code" with no change here; `/p` codes and the dashboard's previews carry no marker.
2. `collect`: switch on, real accounts, same origin, no GPC/DNT, no prefetch, no bot, a valid body (≤ 1 KB).
3. Salt of the day (cached per process), visitor hash, referrer group, country (`x-vercel-ip-country`), device
   class (`parseUserAgent(ua).type`), then `page_stats_record` (service): public page and visible block only,
   capped at 30 views and 60 taps per visitor and day, upserts into `page_stats`.
4. The owner: `GET /api/collect?days=7|30|90` (bearer) → `my_page_stats(from, to)` as them → `{ counting, from,
   to, since, days, previous, blocks, referrers, countries, devices }`.
   A tap on the booking button a page gets by itself is counted under `booking-action`, which is no block of the page: Stats
   and Home's week name it through `clickedLabel()` (`features/app/clicked-label.ts`), else it reads "Entfernter Block".
5. The team: `admin_page_stats(30)` (`analytics.view`) → totals per day and per page → `views30`/`clicks30`.

## Add a metric or a dimension

1. **Database (new migration, never edit an old one):** a new `dimension` value means altering the
   `page_stats_dimension` check and recording it in `page_stats_record`; a new key list goes into the function,
   with anything outside it dropped or mapped to "other". Keep it an aggregate: no row may name a visitor.
   Return it from `my_page_stats` (and `admin_page_stats` only as a total). Extend `page_stats.test.sql`: owner
   reads own, anon nothing, the schema still has no IP or user-agent column, the console function totals only.
2. **Server:** derive the value in `recordArgs` from what the request already carries; never add a new thing the
   browser must read or send about the device. A new client field needs a reason in the ADR and the owner's yes.
3. **Shapes:** `parseOwnerStats` / `parseConsoleStats`, then `toLiveStats` in `stats.ts`.
4. **Stats UI:** a `Panel` with a `BarList` or a `KpiTile`; words in `app.analytics.*` in de, en and ar
   (Latin names and figures in Arabic inside `<bdi>`). Console: WP3.4's screens read `live-customers.ts`.
5. **Privacy text:** update the paragraph in `features/legal/texts.ts`; the owner releases it before the switch goes on
   with the new metric (ADR 0142).
6. **Tests:** unit (filter, grouping, parse, stats), pgTAP, and `e2e/analytics-real.spec.ts`.

## Loading times (ADR 0141)

A second kind of report on the same route. It shares the route's filters with the counter and nothing else: a switch, a
script and a table of its own.

- **Switch:** `LINKYO_WEB_VITALS=on` (`webVitalsEnabled()` in `lib/flags.ts`; server, exactly `on`, real accounts only, a new
  deployment). Off means not one byte in a page. In production it waits for `docs/drafts/datenschutz-ladezeiten.md`.
- **The script** (`features/vitals/script.ts`, inline) reads LCP, INP and CLS and sends one report when the page is left:
  `{ t: "w", p: kind, l?, i?, c? }`. No back-tick, no `${`, no backslash in it. The website has it twice in the HTML, and `/de`
  has about 400 B left under its 60 KB with the switch on: measure after every change.
- **Never a name in a route.** The kind of page comes from the closed list `features/vitals/routes.ts`, names and numbers are
  `*`. A new page needs its kind there; `routes.test.ts` compares the list with the folders of `app/[locale]`.
- **Pages that send nothing:** the checkout and booking pages (by address, in the script), a paused page
  (`[data-page-paused]`) and an address nobody has: a `not-found.tsx` of the website or of an example page wraps its screen
  in `MarkMissing` (`features/vitals/missing-mark.tsx`). Each mark belongs to one file (`marks.test.ts`); the same attribute
  on another component would silence its page and the one before it.
- **The figures come from browsers and prove nothing.** No alarm and no decision hangs on them. Under 20 measurements the
  panel shows a dash (`ENOUGH`, `features/admin/loading-times-answer.ts`; the panel is `loading-times.tsx`, in Analysen).
- **A new value or another rounding** changes together: `LIMITS` in `report.ts`, the script, the checks and
  `web_vitals_record()` in a migration, the panel, the privacy text.
- **Limits:** 30 reports a minute per address (`server/receive.ts`, in memory), 5,000 rows a day, 90 days, about 75 MB. No limit
  per kind of page: ordinary visits would meet it, and the rare slow values would be lost first.
- **Tests:** `features/vitals/*.test.*`, `features/admin/loading-times*.test.*`, `web_vitals.test.sql`, and
  `e2e/vitals-real-app.spec.ts` (`@real`; the switch in the build **and** in the server's environment).

## Bots

`isBot` drops empty or non-`Mozilla/` user agents and a list of crawlers, link previews (WhatsApp, Discord,
Facebook's fetcher), monitors, headless browsers (`HeadlessChrome`, Lighthouse) and HTTP libraries. Keep in-app
browsers (Instagram, `FBAN`, `LinkedInApp`, `BytedanceWebview`) out of the list; `filter.test.ts` holds both sides.
Playwright's devices send normal browser user agents, so e2e visits count.

## Checks

```bash
cd apps/web && npx vitest run src/features/analytics src/features/app/stats.test.ts
pnpm db:reset && pnpm db:test && pnpm db:lint      # only the WP that owns the database this stage
# real-mode build with the local keys, then (see linkyo-qa-release for the full variable set):
E2E_SUPABASE=1 SUPABASE_SECRET_KEY=… npx playwright test e2e/analytics-real.spec.ts --project desktop
LINKYO_ANALYTICS=off E2E_SUPABASE=1 SUPABASE_SECRET_KEY=… npx playwright test e2e/analytics-real.spec.ts --project desktop
```

The second run starts the server with the switch off and checks that `/u` ships no counting code and nothing is
stored. Screenshots: Stats at 1440 in de and at 390 in ar, Home at 1440 (black and grey, no shadow, no underline).
