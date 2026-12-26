---
name: linkyo-qa-release
description: How to verify, commit, push and check a Linkyo change end to end (lint, types, unit, Playwright e2e and axe, commit rules, branch, live check). Use before saying any change in this repo is done, when tests fail, or when committing and deploying.
---

# Linkyo QA and release

Nothing is done until it is verified, committed, pushed and live. Report the real numbers (for
example "344 passed"), never "should work".

## Verify (apps/web)

From the repo root, then in `apps/web`:

```bash
export PORT=3100 MOCK_ANTHROPIC_PORT=54399 MOCK_STRIPE_PORT=54398   # one set per worktree (below)
unset PW_REUSE_SERVER ANTHROPIC_BASE_URL                             # container notes (below)
pnpm lint && pnpm typecheck && pnpm test                             # lint includes the token guard
pnpm --filter @linkyo/blocks test && pnpm --filter @linkyo/tokens test
cd apps/web
fuser -k "$PORT/tcp"; npx next build                                 # stop only your own server
grep -rE "sk-ant-|api\.anthropic\.com|sk_test_|whsec_" .next/static && echo "SECRET IN BUNDLE"
PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --project desktop --project mobile --trace off --reporter=line
```

- **Ports per worktree.** `PORT` (the app, default 3100), `MOCK_ANTHROPIC_PORT` (default 54399) and
  `MOCK_STRIPE_PORT` (default 54398) are read by `playwright.config.ts` and the mocks; nothing else
  hard-codes a port. When several worktrees test at once, give each its own set (for example work
  package N: `3100+N`, `55100+N`, `55200+N`).
- **Never test someone else's server.** `reuseExistingServer` is true only with `PW_REUSE_SERVER=1`;
  leave it unset in every gate and in CI (a developer may set it by hand while iterating).

### Container notes

- **Stop servers by port, not by name:** `fuser -k "$PORT/tcp"` (or `lsof -ti tcp:$PORT | xargs -r
  kill`). Never `pkill -f next-server` or `pkill -f "next start"`: it kills other worktrees' servers.
- **`unset ANTHROPIC_BASE_URL`** before building, starting or testing: agent containers set it for
  their own use, and the app refuses any base URL that is not Anthropic's host or a local mock
  (`features/ai/server/config.ts`). Real-mode runs set it to the mock explicitly.
- Clean up afterwards: `rm -rf apps/web/.next apps/web/.next-production apps/web/test-results apps/web/.mail`.

- **Packages:**
  - `pnpm --filter @linkyo/blocks test`;
  - `pnpm --filter @linkyo/tokens test`;
  - lint inside `packages/blocks` with `npx eslint src test`.
- **Long e2e runs:** run them in the background and wait. The full suite takes about 11 minutes.
- **axe:** `e2e/a11y.spec.ts` and the specs assert zero axe violations. Fix the cause (contrast,
  names, a focusable scroller) and never weaken the test.
- **Look at it:** take Playwright screenshots at 390 × 844 for the changed pages, in each language
  that changed. Check RTL on Arabic pages.
- **Media kit (ADR 0095, skill `linkyo-media-kit`):** `e2e/media-kit-app.spec.ts` (the public kit: first screen, axe,
  no outside request, the in-app PDF fallback, print emulation and `page.pdf` with at most two A4 pages for Elijah in
  de, en and ar, counted as `/Type /Page`) and `e2e/media-kit-editor-app.spec.ts` (the dashboard's editor). Before a
  release a person makes one PDF through the real Chrome print dialog with the default margins and "Headers and
  footers" on, in en and ar, and checks that the browser's own header and footer do not run over the kit's address and
  page count (ADR 0095, "Before real accounts go live").
- **Long lists (ADR 0096):** `e2e/long-lists-app.spec.ts`, desktop and mobile: the sample page
  `/<locale>/directions/poster?chrome=0&page=long-lists` (50 lazy photos, ten dates and "Show all 100 dates", the
  same without JavaScript, the document's weight, axe light and dark), the gallery and events Edit sheets at the caps
  (counters, the full note, folded rows, focus, Sort by date, 44 px rows on a phone), the Add sheet's capped picks
  and pasted ticket links, pictures prepared three at a time, and `@measure` (only with `MEASURE=1`). Its one `@real`
  case lives in `e2e/public-page-app.spec.ts` (50 Storage pictures and 100 dates).
- **Past events (ADR 0097):** `e2e/past-events-app.spec.ts`, desktop and mobile: shows added through the Add sheet
  (the page draws only the upcoming one, the row says "1 show over"), the events sheet (badge, note, date hint,
  Remove past shows with its status line and focus, Copy as a new show), a block whose shows have all ended (the toast
  only after a change, the rows' marks, section titles with and without an action), no ended
  `[data-events] time[datetime]` on the Poster sample, the `/directions` overview, the prototype dashboard (no
  hydration error) and an example per language, axe on the open sheet in en and ar, light and dark, and the wave-1
  cross-feature case with limits (ADR 0096): 50 dates of which 8 ended, marked inside the folded rows' toggles, gone
  in one tap with the open show kept open, the page drawing the 42 ahead. Its `@real` cases seed a page (only the
  upcoming show, no orphan title; the same 50 dates folding as "Show all 42 dates") and call
  `/api/maintenance/refresh-pages`: 404 without a
  secret, 200 with `MAINTENANCE_SECRET` (POST) and with `CRON_SECRET` (GET, skipped while unset). Real-mode runs set
  both as local dummies (`local-maint`, `local-cron`), as CI does.
- **Release countdown (ADR 0099):** `e2e/release-countdown-app.spec.ts`. Demo, desktop and mobile, with the browser's
  clock installed at 2 February 2027, 10:00 in Berlin, before the first navigation:
  - the music sheet's hint and pre-save switch, the preview's `time[data-release][datetime]` words and the Spotify
    button's name, and the row's badge with its description, from three days out to tomorrow, today, a date with its
    year and none (on a phone through "View my page" after Save);
  - no ticking after 25 h with and without reduced motion, and the words in ar (no Arabic-Indic digits) and en;
  - the row at 320 and 390 px in de and ar (every mark inside the meta line, which ends before the switch; the badge's
    words never cut);
  - axe on the open sheet, the Page screen and "View my page" in en and ar, light and dark.

  Its `@real` cases seed three releases with dates from Berlin's calendar now. Without JavaScript `/<username>` shows
  the countdown, the pre-save names and no `<time>` for the released one, with no cookie and nothing from another
  origin. With JavaScript, 25 h on the clock change no word. The refresh route answers 200 to `CRON_SECRET`, and
  `pages_due_refresh` lists the page around Berlin's last midnight. Real-mode runs set `CRON_SECRET` as a local dummy.
- **Desktop QR (ADR 0101):** `e2e/desktop-qr-app.spec.ts` (demo build, desktop and mobile, A.1 to A.12: where the box
  stands for each fit and width, Arabic, a touch screen, short windows, print, reduced motion, the privacy settings,
  the Visibility pane, ⌘K), the stub section of `e2e/visibility-app.spec.ts` (`E2E_STUB=1`: `/u` codes with
  `?src=qr`, switched off, paused, a project, Werkbogen, "View my page") and the QR cases of
  `e2e/analytics-real.spec.ts` (`@real`, also with `LINKYO_ANALYTICS=off`). A spec that measures a creator page's
  end at desktop widths meets the box's band on `work` and `full` pages, and the 1440 baseline captures of the three
  `/p` pages include the box.
- **Versions (ADR 0120):** `e2e/versions-app.spec.ts` (demo build, desktop and mobile, de and ar; it seeds versions
  into `linkyo.demo.v1`): the list, the sheet's preview, the question and restore, Undo, axe on the screen, the sheet
  and the alertdialog. Real accounts: `supabase/tests/version_history.test.sql` and the store's unit tests.
- **AI assistants over MCP (ADR 0126):** `e2e/assistants-app.spec.ts` (demo build, desktop and mobile, de and ar:
  the pane, the copied address, the sample assistant, the consent and review screens' demo state and their
  `frame-ancestors 'none'`, the endpoint's and metadata's 503, no help article or Datenschutz passage; axe light and
  dark; `MCP_SHOTS=<dir>` saves screenshots) and `e2e/mcp-real.spec.ts` (`@real`, desktop only by the mobile project's
  `testMatch`: discovery, registration, consent with PKCE and a loopback callback, the code exchange with hashes only,
  `tools/list`, `get_page` without contacts, a suggestion in the dashboard and not public until applied, the same
  under manual publishing until published, refresh rotation and reuse, Trennen, Ablehnen, the Datenschutz passage, and the
  way of someone without an account through sign-up, Pro, `propose_page` and the review to the public page, ADR 0144).
  Playwright's web server sets `LINKYO_MCP=on` unless the run sets it; the real build needs `LINKYO_MCP=on` too (the
  help and the Datenschutz are built with it; CI's `real-e2e` build sets it) and no `NEXT_PUBLIC_SITE_URL` other than
  the server under test (the issuer and the consent address follow it).
- **Hiding the credit (ADR 0121):** the "Footer on Free" block of `e2e/visibility-app.spec.ts` (demo: always Free, the
  switch locked) and the credit case in `e2e/stub-app.spec.ts`'s "public creator pages (stub)" (`E2E_STUB=1`: Pro
  with the switch off has no credit and keeps Datenschutz and "Melden"); `supabase/tests/hide_credit.test.sql`.
- **Tour dates (ADR 0104):** `e2e/event-feeds-app.spec.ts` (demo, desktop and mobile) with the extra cases in
  `icons-rtl-app` and `console-theme-app`: every state of the events sheet's panel with axe in en and ar, light and
  dark, nothing sideways at 390 px, and no request to any host but the app's. `e2e/event-feeds-real.spec.ts`
  (`@real`) runs against the stand-in, whose artists follow the test's `tag`, and reads only the test's own
  `event_feeds` row. The stub suite (`stub-app.spec.ts`, a build without the key) checks merged dates with the
  attribution and the "Bald" panel; the stub's `missing` list can name one page with
  `"public_event_feeds@<username>"`, so a missing function never leaks into another worker's pages (prefer that form
  over a bare function name whenever the spec runs in parallel).
- **Fan list (ADR 0122):** `e2e/fans-app.spec.ts` (demo, desktop and mobile): the sample form without JavaScript
  (`javaScriptEnabled: false`: the post carries `sample=1` and no address, the result page `/<locale>/fans/sent`, no
  cookie, axe) in de and ar, with JavaScript (no non-GET request), and the Fans screen (samples, CSV, delete, axe light
  and dark, nothing sideways). `e2e/fans-real.spec.ts` (`@real`, desktop only) subscribes, reads the captured e-mail
  (`readCapturedMail`), confirms, finds the fan in `/app/fans`, exports the CSV and unsubscribes through the e-mail's
  link; it skips unless `LINKYO_FANS` is on (the default `playwright.config.ts` gives `next start`) and
  `EMAIL_TRANSPORT=capture`. `public-page-app.spec.ts`'s Add-sheet case follows the same switch. The consent sentence's
  hash is pinned (`features/fans/consent.test.ts`): a wording change in any language needs a new `CONSENT_VERSION`.
- **Dates in tests never expire.** Shows leave the page 36 h after their date's UTC midnight, so a literal show date
  is a time bomb. A synced show with its venue's zone leaves earlier, at local midnight there (ADR 0104): a stand-in or
  stub show dated today in Europe/Berlin is gone from 22:00 or 23:00 UTC, so seed synced shows at least a day ahead,
  or use the fixed cases (`-10 / 24` days in Pacific/Kiritimati has always ended, in Pacific/Pago_Pago never). Unit tests pass an explicit `now` (renderers, `blockSummary`, `blocksShownNow`, the golden and
  `block-marks.test.ts` do); e2e specs compute dates from the clock (`dayFromNow(30)` for an upcoming show,
  `dayFromNow(-3)` for an ended one). `grep -rnE '"20[0-9]{2}-[0-9]{2}-[0-9]{2}"|Date.UTC\(20' apps/web/e2e` must list
  only the media kit's `asOf` dates. A spec that pins the browser's clock before its first navigation
  (`page.clock.install`) may use literal dates relative to that pinned day: `release-countdown-app.spec.ts`'s demo
  cases are the only ones the grep lists besides the media kit's; its `@real` cases compute theirs from the clock.
  Sample pages roll their dates (weeks for examples, months for `/directions`):
  a spec that reads the sample's months mirrors the roll (`long-lists-app.spec.ts`, `sampleMonthsRolled`).
- **Several lanes at once (the 2026-12 build program).** Lane N uses `PORT=3100+N`, `MOCK_ANTHROPIC_PORT=55100+N`,
  `MOCK_STRIPE_PORT=55200+N`, `MOCK_TICKETMASTER_PORT=55300+N`, `MOCK_INSTAGRAM_PORT=55400+N`, `MOCK_VERCEL_PORT=55600+N`
  (custom domains' Vercel and DNS stand-in, default 54395), `MOCK_MUSIC_PORT=55700+N` (the music stores' stand-in,
  default 54394) and, for the specs of connected calendars, `MOCK_CALENDAR_PORT=55500+N` with
  `BOOKING_CALENDAR_TEST_PORT` set to the same port and `E2E_MOCKS=1`; the defaults stay for CI. No two stand-ins share
  a default (`src/lib/stub-specs.test.ts`): `E2E_MOCKS=1` starts them all at once. The local Supabase stack is one per machine: wrap every `pnpm db:*` command
  and every `@real`/`@global` run in `flock /tmp/linkyo-db.lock -c '<command>'`. A Playwright filter is a regular
  expression over file paths, so `app.spec` also matches every `*-app.spec.ts`; name a single file as
  `e2e/app.spec.ts`.

## Programme gates (phase G of docs/PROGRAMME.md)

- **Route budgets and ratchets.** `node scripts/check-route-budgets.mjs` reads a finished build and fails on any limit; its head
  says what is counted, ADR 0008 which limits there are and why. In short:
  - a page's code (creator pages, the booking flow) and first load (`FIRST_LOAD_BUDGETS`), gzip;
  - ratchets: `FIRST_LOAD_RATCHETS` stand 2 % and `PAGE_CODE_RATCHETS` 100 B over what was measured, never above the route's own
    limit. `/[locale]/p/[slug]` has none, its code grows with the pages the team prepares;
  - `RAW_BUDGETS`: the first load before compression, which a weak phone has to read (`/melden`, the team area's overview and lists);
  - **no Zod in any route's first load**; the row names the routes that carry it;
  - the style sheets of `/u/…` and `/b/…`, in brotli (`STYLE_PAGES`);
  - the HTML of `/de` and `/de/preise`, a Laufbahn page's scripts, no Supabase code in the demo.

  A limit counts for both builds CI makes, the demo and the one with real accounts: measure both (`--json <file>`) and take the
  larger. Lower a ratchet when a route gets lighter; never raise one without an ADR. Lint keeps the dashboard's code out of the pages
  strangers open (`packages/config/eslint/visitor-imports.js`: `features/moderation`, `features/legal`, `features/bookings/visitor`).
- **The stand-in for Supabase has a CI job** (`e2e-stub`): `pnpm --filter @linkyo/web e2e:stub` runs the list in
  `e2e/stub/specs.json` on a build with real accounts, test payments and bookings on; the build's values stand in `ci.yml`,
  dummies all of them. A new spec that reads `E2E_STUB` goes on the list, and every switch its cases ask for into the job:
  `src/lib/stub-specs.test.ts` fails otherwise. Payment cases need `E2E_MOCKS=1`.
- **What loads when (ADR 0137).** Demo build unless said otherwise, desktop and mobile:
  - `e2e/home-speed-app.spec.ts`: the JavaScript `/de` fetches in its first 5 s, no page fetched ahead for a click nobody made
    while nobody scrolls (some links further down are plain ones on purpose, ADR 0137, item 11), and the interaction probe of
    `e2e/perf.ts` (an INP proxy from Event Timing). `/templates` and `/melden` too; `/kuendigen` and `/widerruf` stand in
    `stub-app.spec.ts`, since they need payments;
  - `e2e/auth-speed-app.spec.ts`: sign-up and login under 200,000 B in 5 s and without the account library (its cases with accounts:
    the stub build);
  - `e2e/clips-phone-app.spec.ts`: a phone plays the small clip, after the page has loaded;
  - `e2e/home-steady-app.spec.ts` (build and run with `NEXT_PUBLIC_BOOKINGS=1`): Home stands still while the bookings' answer comes;
  - `e2e/creator-css-app.spec.ts` and `e2e/console-once-stub-app.spec.ts` (stub build): a creator page asks for its own sheet alone, its
    error page too; the team area asks who somebody is once.
  - `keepBack(page, /words/, "hold" | "refuse")` in `e2e/late-files.ts` holds back or refuses the script that has these words.
    Every part that loads later gets such a case: its file is late, and its file never comes (`late-sheets-app`,
    `late-preview-app`).
  - Two rules for the website: a new link is an `IntentLink` (`features/marketing/intent-link.tsx`: fetched on hover, focus or the
    first touch), unless most people who see it press it; and the server draws a picture as markup (`PictureMarkup`) only when it
    loads lazily, because React leaves a preload for every other one in the page's data and whoever fetches the page ahead
    downloads them.
- **The screen matrix.** `e2e/matrix.ts` is the one helper for SA-2 to SA-4: widths 320 to 1920, de/en/ar, light and
  dark, motion both ways, forced colours and the 360 × 640 "keyboard open" cell; captures go to
  `test-results/matrix/<phase>/`. `e2e/a11y.spec.ts` runs through it: the reduced-motion pass and the motion pass,
  which scrolls each section into the lower third and runs axe once the animations have settled (`settle()` waits for
  what ends within 5 s and finishes what cannot, such as the hero deck's 9 s pages, with `animation.finish()`, so axe
  always meets the same state; what it finished is a "brought to rest" annotation, and one that was fading text fails
  the test). It also covers the Aura and Signal example pages and `/app`, `/app/editor`, `/app/settings` (de, ar), and
  with reduced motion asserts that no time-based animation runs once a page has loaded (`runningAnimations()`).
- **KNOWN lists** name today's failures and the phase that empties them. D3 emptied the logo line in
  `header-alignment.spec.ts`. D1 emptied the motion pass of `a11y.spec.ts` and the 320 px reflow test in `dashboard-polish.spec.ts`; L
  emptied the client-closure import guard `features/directions/poster/client-imports.test.ts` (Laufbahn is server
  components, its four islands behind `signposted-bar.tsx`). A KNOWN entry that starts
  passing fails its test (axe's motion pass excepted: a KNOWN page there would fail in some runs only, so it records
  what axe finds as an annotation), so the lists only shrink.
- **Readable at rest (phase D1).** `src/app/motion-at-rest.test.ts` reads the style sheets and the creator renderers: no
  `infinite` and no endless utility (`animate-pulse`, `-spin`, `-ping`, `-bounce`) on creator pages; the templates'
  time-based motion is over within 5 s (duration × iterations + delay: settle, aurora, halo, grid, caret, live dot); nothing the scroll
  drives into view fades (only a hero's `exit`), no keyframes animate a `filter`, and the hero's entrance is over
  within 400 ms. `e2e/field-contrast-app.spec.ts` measures every field frame (TextField outline and filled, Select,
  the claim form) at 3:1 or more in light and dark; `e2e/focus-in-view.spec.ts` tabs through `/de` and `/ar` at 1024
  and 1440 px with motion on and fails on a focused element outside the window or cut by a scroller.
- **The website and its way in (phase D3).** Demo build, desktop and mobile unless said otherwise:
  - `e2e/localized-slugs-app.spec.ts` (ADR 0129): the addresses per language, the 308 of the old words, canonical and language
    links, the sitemap crawled. Specs write such an address with `sitePath(locale, "/hilfe")`, never by hand.
  - `e2e/pricing.spec.ts` (desktop) and `e2e/pricing-app.spec.ts` (ADR 0132): one card while nothing can be bought, `/preise`, its
    structured data. With payments on: `checkout-app`, `stub-app`.
  - `e2e/site-frame.spec.ts` (desktop) and `e2e/site-frame-app.spec.ts`: footer, phone menu, language and look; the header and
    every website page at twice the text size (`Page.setFontSizes`, which a rem in a media query follows and a larger root font does not).
  - `e2e/home.spec.ts`: the strip starts at its first card and moves on; a typed name or a pasted Linkyo address claims the address
    it stands for. `src/app/motion-at-rest.test.ts` also fails on an `animation-range` that ends at 100 % (the build minifies the
    CSS twice and turns it into 0 %).
  - `e2e/early-input-app.spec.ts` (ADR 0130, item 10): fields filled in and forms sent before the page's scripts arrive. On such a
    busy page an IntersectionObserver call can carry several entries, oldest first: `([entry]) =>` reads the old one. Something that
    starts once takes any entry (`entries.some`), something that follows a state takes the last; `e2e/home.spec.ts` replays it.
  - `e2e/claim-stub-app.spec.ts` (ADR 0130): what the form says while typing (stub build).
  - `e2e/contact-real-app.spec.ts` (ADR 0131): the bookings job, the only build with a transport (`EMAIL_TRANSPORT=capture` for the
    build and the run). It skips itself where the page has no form.
- **Production shape (SA-7).** A build made the way production is made today (no `NEXT_PUBLIC_*` flag; Supabase
  variables as production has them, since production's client carries its hosted project's URL and publishable key
  (live check of 2026-12-20): dummies that point at nothing, `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:9` and
  well-formed keys of no project, never the hosted project; `VERCEL=1` and `VERCEL_ENV=production`, so the code's
  production guards hold; dummy values for production's secrets and analytics on, `PRODUCTION_SETTINGS`) goes into its
  own folder, `.next-production`, so the e2e build in `.next` stays. A row that asks the database meets a refused
  connection (a 500), with or without a flag, so it cannot be a row: prove it against the local stack instead. `scripts/serve-production-shape.mjs` serves it with the same environment (Playwright merges the shell's
  variables into a web server's; the script takes the test switches out again). Both refuse to run while apps/web holds
  a `.env*` file (Next would refill dropped variables from it):

  ```bash
  cd apps/web && unset ANTHROPIC_BASE_URL PW_REUSE_SERVER
  node scripts/build-production-shape.mjs                       # NEXT_DIST_DIR=.next-production, restores next-env.d.ts
  E2E_PRODUCTION_SHAPE=1 PW_CHROMIUM_PATH=/opt/pw-browsers/chromium \
    npx playwright test --project production-shape --trace off --reporter=line
  NEXT_DIST_DIR=.next-production node scripts/check-route-budgets.mjs   # the same budgets on it, if wanted
  ```

  The project exists only with `E2E_PRODUCTION_SHAPE=1`, which also serves `.next-production` through the script;
  the desktop project leaves the spec out. Every row must be able to fail: `node scripts/check-production-shape-forced.mjs`
  (CI job "Production shape catches a forced flag") first proves the bookings build guard stops a production build
  with the flag alone and with the flag and everything but `BOOKING_TOKEN_SECRET`, then builds with payments (test),
  manual publishing and bookings (`NEXT_PUBLIC_BOOKINGS=1`, with `EMAIL_TRANSPORT=tem` and dummy booking secrets so its
  build guard lets the build through) forced on and fails unless every row but the build check fails (21 Dec 2026,
  after plan B4 items 2, 3 and 6: 78 of 79; after plan B5's job route row: 79 of 80; after plan B7: 94 of 95; with ADR 0128's row, 23 Dec 2026: 95 of 96; the flow's pages add no row, they read the creator's page first, but the
  manage page, the example flows, their slots route and the example pages' links into them do; after plan B8, 23 Dec 2026:
  105 of 106. Its ten: the team's two addresses and the gallery in three languages, and the team's route. The website's
  booking lines add no row, they need the migration, which the forced run has not: they stand among the words of the
  payments' rows, and `e2e/bookings-site-real-app.spec.ts` proves them on and off). The words
  column takes its words from the messages, per locale (what the pages render only with payments on). Every phase that
  ships something behind a flag adds its rows to the spec's tables and to the forced run's flags. ADR 0128 added a
  row (no failure reports: the route) and `NEXT_PUBLIC_ERROR_REPORTS=1` to the forced flags. The forced run
  overwrites `.next-production`; clean up with `rm -rf apps/web/.next-production`.
- **Lighthouse.** `lighthouserc.json` (mobile) also measures `/de/p/taylor-swift` (a concept page: errors on accessibility and
  best practices at 1.0 and on performance at 0.75, its value on 2026-12-19: 0.76, 0.91 and 0.85 in three local runs; raise it as
  the page gets faster) and `/de/p/jonas-brandt` (Laufbahn, an error since phase L at 0.9 performance and 1.0 accessibility and
  best practices, 0.91–0.94 on 2026-12-20; a warning at 0.70–0.77 before) and `/de/p/moritz-albrecht/termin` (the example flow,
  plan B4 item 6: errors at 0.9 performance, 1.0 accessibility, LCP 1.8 s and CLS 0, on mobile and desktop; it needs a build with
  `NEXT_PUBLIC_BOOKINGS=1`, else it is a 404. On 2026-12-21 CLS was 0.0025 mobile and 0.0009 desktop, so that assertion fails
  until the fonts stop swapping there); `/de` and `/de/preise` (phase D3): accessibility and best practices are errors at 1.0,
  speed is an error at 0.9 on the prices and since H1 at 0.84 on `/de` (88 in the median, 78 to 90, on a machine that did nothing
  else; 300 ms of blocking time are a warning). `/de/templates` stays a warning at 0.9 (77; why, in ADR 0137, "Lighthouse"),
  accessibility and best practices are errors there too. The simulation draws the largest picture late, a real slow line does not:
  PageSpeed Insights gives the live pages 97 and 100, so judge them there, never on a busy machine; `lhci` takes the best of its
  three runs; `lighthouserc.desktop.json` measures `/de` with the desktop preset (an error at 0.9 since H1; 0.99):
  `CHROME_PATH=/opt/pw-browsers/chromium pnpm exec lhci autorun --config=lighthouserc.desktop.json --collect.settings.chromeFlags="--headless=new --no-sandbox"`.
- **Creator pages and the gallery (phase D4).** `e2e/first-view-desktop.spec.ts` (the first button at 700 px or higher at
  1366 × 768 and 1440 × 900), `e2e/event-time.spec.ts` (a show's hour is never cut), `e2e/auto-mode.spec.ts` (light and dark with axe;
  `e2e/creator-ground.ts` compares every themed box with the palette), `e2e/creator-fonts.spec.ts` (Lou's example at most 160,000 B of
  fonts, no Geist Mono), `e2e/templates.spec.ts` (`/de/templates` at most 200,000 B before the first move),
  `e2e/booking-block.spec.ts` (the opening line; a build with bookings) and `e2e/creator-live-real.spec.ts` (`@real`: the opening line,
  a day off that closes the page at once, dark mode on a real page and its flow, at most 120,000 B of fonts). All run in the
  desktop project; the last one is in CI's booking job.
- **The creator dashboard (phase D5, ADR 0135).** `e2e/home-notices-app.spec.ts` (one notice, its order, the next step's button on
  a phone's first screen), `e2e/tablet-app.spec.ts` (768 × 1024: the page beside Page, Arbeiten and Design),
  `e2e/settings-panes-app.spec.ts` (one order, nothing twice, the publishing pane), `e2e/media-kit-overview-app.spec.ts`,
  `e2e/save-pill-app.spec.ts`, `e2e/stats-bookings-app.spec.ts` and `e2e/dashboard-strangers-app.spec.ts` (typed values, focus,
  small phones) run on desktop and mobile; those about bookings need a build **and** a run with `NEXT_PUBLIC_BOOKINGS=1`.
  `e2e/dashboard-matrix-app.spec.ts` opens eight screens in every cell of the matrix, with forced colours; its pictures are in
  `test-results/matrix/d5/`: look at them, Arabic above all.
- **Lanes.** The rules for parallel lanes (integration branch, `flock` for the local stack, ports) are in
  `docs/LANES.md`.

- **Failure reports (ADR 0128).** CI builds and runs with `NEXT_PUBLIC_ERROR_REPORTS=1`; export it for every gate build
  and for Playwright (the first load of `/app` is measured with the listener in it), and leave it out of the production
  shape, which drops every `NEXT_PUBLIC_*` flag itself.
- **Loading times (ADR 0141).** `LINKYO_WEB_VITALS=on` belongs in the build **and** the run with real accounts, as CI's
  `real-e2e` job has it: `e2e/vitals-real-app.spec.ts` skips itself without, and the budgets are then measured with the script
  in the pages. Leave it out everywhere else. The production shape drops it and has a row that no page carries the
  script; the forced run sets it.
- **Prepared pages (ADR 0141).** `e2e/prepared-pages-real.spec.ts` (`@real`, one case `@global`) and
  `e2e/storage-upkeep-real.spec.ts` (`@real`: the upkeep's sweep with files in Storage) run in `real-e2e`.
  `e2e/admin-prepared-app.spec.ts`, `e2e/admin-prepared-states.spec.ts` (desktop alone: it sets its own widths) and
  `e2e/prepared-pages-app.spec.ts` need the stub build and no CI job runs them: by hand (head of `stub-app.spec.ts`)
  after a change to `features/admin/prepared`, `features/previews/server` or `/p`. `ADMIN_SHOTS=<folder>` keeps the pictures of
  the states.

## The enforced policy (ADR 0138)

- `src/lib/csp-areas.ts` says where the site's Content-Security-Policy blocks: one word per area, all `true`.
  **A new page of the website goes into its list** (`PAGES`; `csp-areas.test.ts` names one that is missing).
- A page under the enforced policy keeps it while people go on inside the site; what a page needs from another host must
  be allowed where they came from, too, or the page loads itself anew (`OwnDocument`). So a walk about the dashboard
  begins on the website as well as at the log-in: `page.goto` alone never shows what the way there brings along.
  `OwnDocument` needs a `fallback` with the page's shape and a `role="status"`: on a slow line it stands for seconds.
- **The walks:** `e2e/csp-enforced-app.spec.ts` (demo build, desktop and mobile), `e2e/csp-enforced-stub-app.spec.ts` (the till,
  stub build) and `e2e/csp-enforced-real-app.spec.ts` (`@real`), with `e2e/csp.ts`: `collectViolations` and `expectNone` see what
  the policy would block in every state of the words, `isEnforced(page)` proves that it does block, `mark` and `sameDocument` say
  whether a way kept the document. A new screen of the team area, a new state of a form or a new host gets a step in the first
  one.
- **Safari's and Firefox' engines** have a workflow of their own, `.github/workflows/browsers.yml`; no other job runs
  them, and this container has Chromium only. Start it by hand ("Run workflow" in Actions) or with a push to
  `claude/gate-…` whose last commit message says `[browsers]`; only such a start ends a walk that is running.
  `E2E_OTHER_BROWSERS=1` adds its three projects to `playwright.config.ts` (`webkit`, `webkit-phone`, `firefox`), for
  `csp-enforced-app.spec.ts` alone; never install an engine here. It must be green on the commit that switches an area
  on. A case one engine cannot run for a reason that is not the policy is skipped by name with the reason beside it.
- **Releasing a switch:** the word, and nothing else in that release. Then the look: Vercel's live log for `csp-report`
  during the first hour (our plan keeps no longer log), and the walk by hand with the console open, on a laptop and a
  real iPhone: `/de`, `/en/pricing`, `/ar`, `/de/login`, `/de/signup`, `/de/admin`. Lines with `mode=enforce` **or**
  `mode=unknown` count (an older Safari does not say); browser extensions do not, nor does `media-src` on a page of
  `/app` (a creator's own clip in a preview, reported only); and a line is a hint, since anybody can send one.
- **The way back:**
  1. Nothing else is released before the look has ended.
  2. "Instant Rollback" in Vercel only while that release is the newest production deployment; otherwise go to step 3.
  3. The word to `false`, and release.
  4. Promote that deployment in Vercel by hand: after a rollback Vercel gives new deployments no production domain by
     itself.
  5. `curl -sI https://link-web-one.vercel.app/de/login | grep -i content-security` shows the report-only header alone.
     A tab that is open keeps its policy until its next full load.
- A test that logs out waits for `#login-email`, not for the address: with sign-in enforced the login loads itself anew.
- **One spelling per address:** `src/proxy.ts` answers any other spelling with one 308 (`src/lib/plain-path.ts`). A new
  kind of address (a segment with signs of its own, a file with an encoded name) goes into the table of
  `plain-path.test.ts`.

## Picture baselines (existing pages never change)

`e2e/portfolio-baseline.review.spec.ts` compares full-page captures byte for byte with a stored set
(same machine, same browser). Three sets, chosen with `BASELINE_SET`:

| Set | Folder | Captures |
|---|---|---|
| unset or `v8` (the default) | `/root/linkyo-v8-baseline` | 50: eleven templates, de and ar, three `/p` pages; 390 and 1440 wide |
| `s2` | `/root/linkyo-s2-baseline` | 78: all fourteen templates, de and ar; the four portfolio templates also on the portfolio sample; the same three `/p` pages; 390 and 1440 wide |
| `s3` | `/root/linkyo-s3-baseline` (written at S3.Z) | 102: the s2 set plus Leuchttisch, Grundriss and Logbuch on both samples, de and ar, 390 and 1440 wide; same names as s2, so an s3 run can be compared with the s2 folder |
| `s3` with `/root/linkyo-s3p-baseline` | written after the polish pass (`8de70f7`); Stage 4 step 1 compared against it | the s3 list; the two Leuchttisch phone captures differ from the s3 folder on purpose (one picture height in the strip), the other 100 are byte-equal (its README) |
| `s3` with `/root/linkyo-s4m-baseline` | SA-8's set (`docs/PROGRAMME.md`). Written first after Stage 4 step 1 and the new sample portrait; that set was not on the machine of 2026-12-20, and since then the folder holds the s3 set written from `eada1ac` (the head before phase B1), demo build | the s3 list; against later heads every difference is named in ADR 0127 ("SA-8 rerun": 48 of 102 byte-equal at `c4739ff`) and in its README |

Run on the demo build (no Supabase variables), from `apps/web`, on your own port. Compare against a
copy: a difference writes `<name>.actual.png` into the folder.

```bash
unset ANTHROPIC_BASE_URL ANTHROPIC_API_KEY PW_REUSE_SERVER
cp -r /root/linkyo-s2-baseline "$SCRATCH/s2-copy"
PORT=$PORT BASELINE_SET=s2 V8_BASELINE_DIR="$SCRATCH/s2-copy" PW_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test e2e/portfolio-baseline.review.spec.ts --project review --trace off --reporter=line
```

- Look at both pictures of every difference (`<name>.png` and `<name>.actual.png`) and name the change
  that intends it; anything else is a defect.
- `V8_BASELINE=write` stores a set. Write only into a new folder, from an integrated tree, never over a
  stored baseline; then add a `README.md` (tree, commit, runs) and `SHA256SUMS` next to the pictures.
- **Masks for dates that roll (ADR 0097).** `MASKS` in the spec paints over `[data-events] time` (show dates roll
  forward with the calendar) and `[data-events] div:has(> [role=tablist])` (the month tabs follow the rolled dates; the
  tab list's scroller row is full width and of a fixed height, so the mask's box does not move when the month words
  change width). A set written after ADR 0097 is written with these masks, and its `README.md` names them with these
  reasons; a set written before them differs from a masked capture wherever a page draws shows, so compare such a set
  only with the masks named as the cause.
- Without `V8_BASELINE_DIR` every capture is skipped, so `pnpm review` is unaffected.
- The `s2` and `s3` sets hold IntersectionObserver callbacks once a page is at rest at the top: a full-page
  capture itself made Laufbahn's app bar appear in one of two captures. The `v8` set is captured as it
  was written.
- **Laufbahn's own set (phase L):** `e2e/laufbahn-baseline.review.spec.ts`, 120 captures: the Jonas Brandt pages (de,
  en), Karim Nasser (ar), Sevag's prepared page and the Laufbahn portfolio and application samples, at 320, 390, 768,
  1024 and 1440 px, full page at the top and the window past the name (the app bar's two states), each taken on two
  loads that must be byte-equal. Same `V8_BASELINE` and `V8_BASELINE_DIR` switches, `review` project; write it into a
  new folder with a README and `SHA256SUMS` before a change to Laufbahn, compare after. The cover letter's miniature
  greeks today's date (Berlin), so 35 top captures follow the calendar day: compare on the day the set was written, or
  build and serve under that day's clock with `faketime` (the spec's header has the commands).

## Lighthouse (mobile)

On the demo build, with your own `next start -p $PORT` running (Lighthouse is not a dependency; npx
fetches a pinned version into its cache):

```bash
CHROME_PATH=/opt/pw-browsers/chromium npx -y lighthouse@13.6.0 "http://localhost:$PORT/de/p/ronja-feldkamp" \
  --only-categories=performance,accessibility --output=json --output-path=lh-de.json \
  --chrome-flags="--headless=new --no-sandbox" --quiet
```

Report performance, accessibility, `total-byte-weight` and the font requests from `network-requests`
(resource type Font). A German page must request no Arabic face. `/ar/p/<german example>` answers 308
to the German page, so measure an Arabic example (for example `/ar/p/elena-novak`) for Arabic fonts.

## Database changes (supabase/)

When migrations, the account store, the console's data layer, AI, payments, e-mail or public pages
changed, also run the database and the real-mode suites (only one worktree at a time may use the
local stack):

```bash
pnpm db:start && pnpm db:reset && pnpm db:test && pnpm db:lint
cd apps/web && fuser -k "$PORT/tcp"
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<local> \
  SUPABASE_SECRET_KEY=<local> NEXT_PUBLIC_PAYMENTS=test NEXT_PUBLIC_MANUAL_PUBLISHING=1 \
  TICKETMASTER_API_KEY=tm-local-test NEXT_PUBLIC_ERROR_REPORTS=1 LINKYO_WEB_VITALS=on LINKYO_MCP=on \
  npx next build                                     # keep NEXT_PUBLIC_CREATOR_DOMAIN unset
mkdir -p .mail

# 1. sign-up and sign-in by e-mail code, AI off (Mailpit)
E2E_SUPABASE=1 SUPABASE_SECRET_KEY=<local> npx playwright test supabase.spec.ts --project desktop

# 2. and 3. need every real-mode variable and start the mocks (E2E_MOCKS=1)
REAL="E2E_SUPABASE=1 E2E_MOCKS=1 SUPABASE_SECRET_KEY=<local> AI_ENABLED=1 ANTHROPIC_API_KEY=sk-ant-local-test \
  ANTHROPIC_BASE_URL=http://127.0.0.1:$MOCK_ANTHROPIC_PORT AI_IP_SALT_SECRET=local-test AI_ENRICH_OFF=1 \
  STRIPE_SECRET_KEY=sk_test_local STRIPE_WEBHOOK_SECRET=whsec_local_test STRIPE_API_HOST=127.0.0.1 \
  STRIPE_API_PORT=$MOCK_STRIPE_PORT STRIPE_API_PROTOCOL=http EMAIL_TRANSPORT=capture EMAIL_CAPTURE_DIR=$PWD/.mail \
  MAINTENANCE_SECRET=local-maint CRON_SECRET=local-cron LINKYO_WEB_VITALS=on LINKYO_ADMIN_CODE_SHA256=<sha256 of a local-only team code> \
  TICKETMASTER_API_KEY=tm-local-test MOCK_TICKETMASTER_PORT=$MOCK_TICKETMASTER_PORT \
  TICKETMASTER_API_BASE=http://127.0.0.1:$MOCK_TICKETMASTER_PORT/discovery/v2"
env $REAL npx playwright test --grep @real --grep-invert @global --project desktop --project mobile
env $REAL npx playwright test --grep @global --workers=1 --project desktop   # global state: the AI switch, the team's second step
```

- **A migration that adds an extension or a role** also runs `pnpm db:drill` (a copy of the local database brought back
  and compared, 20 seconds, docker; no CI job runs it) and gets a line in the table of `docs/BACKUPS.md`.
- `<local>` keys come from `db:start` (or `npx supabase status -o env`); they are the CLI's fixed
  development keys. The team-code hash is of a local-only code (CI uses `linkyo-team-local-e2e`),
  never the demo code's: with real accounts the demo code must fail.
- **The build needs `SUPABASE_SECRET_KEY` too.** `/[locale]/melden` is prerendered while building (`revalidate = 300`)
  and offers the report form only when `reportsAccepting()` sees the secret key; a build without it serves "not yet"
  until its first revalidation after 300 s, and `reports-app`'s `@real` footer case fails on both projects. Pass it to
  `next build` as above. CI's `real-e2e` build step does not set it today, and Turborepo's strict env mode would hide
  it from `pnpm build` unless `turbo.json` declared it.
- **Tour dates (ADR 0104) need `TICKETMASTER_API_KEY=tm-local-test` in the build and the run.** The privacy policy,
  pricing and help read `eventFeedsEnabled()` while building, and the routes and the job read it at run time; the
  suite also needs `TICKETMASTER_API_BASE` on the stand-in's loopback port (`e2e/mocks/ticketmaster.handler.mjs`,
  `MOCK_TICKETMASTER_PORT`, default 54397), which `config.ts` takes only off Vercel. CI sets the same values in the
  `real-e2e` build step and the real-mode suite; the e-mail step, the `@global` step and the stub build get none.
  This is a test key for the local stand-in: never set `TICKETMASTER_API_KEY` anywhere real while E7 is open (skill
  `linkyo-event-feeds`). `e2e/event-feeds-real.spec.ts` runs on desktop only (the mobile project's `testMatch`).
- **The fan list (ADR 0122) runs wherever `EMAIL_TRANSPORT=capture` is set off Vercel.** `fanListEnabled()` needs
  `LINKYO_FANS=on` (`playwright.config.ts` passes it to `next start` unless the run sets it) and a delivering transport,
  read at run time for pages, routes and the dashboard; the Datenschutz is static, so a build that should show its fan
  list section needs `LINKYO_FANS=on` and `EMAIL_TRANSPORT=capture` too (no spec reads that section in a real build
  today). A run that checks the off state sets `LINKYO_FANS=off`. Never set `LINKYO_FANS` on Vercel before the sending
  domain works (`docs/SUPABASE_SETUP.md`, go-live step 8f).
- **Custom domains (ADR 0125)** have their own `@real` run: the build and the run need `VERCEL_API_TOKEN=vercel-local-test
  VERCEL_PROJECT_ID=prj_local VERCEL_API_BASE=http://127.0.0.1:$MOCK_VERCEL_PORT
  LINKYO_FAKE_DNS=http://127.0.0.1:$MOCK_VERCEL_PORT/__dns` (and `MOCK_VERCEL_PORT`), never `LINKYO_DOMAIN_CNAME`;
  `e2e/domains-real.spec.ts` skips itself without them and runs on desktop only. It sends requests with another
  `Host` header to the app (node:http), so keep `NEXT_PUBLIC_CREATOR_DOMAIN` unset. The demo spec
  `e2e/domains-app.spec.ts` runs on the plain demo build, desktop and mobile (`DOMAINS_SHOTS=<dir>` for pictures).
  Every other `@real` run leaves the Vercel variables unset: the proxy then answers every host as before custom
  domains (`proxy.test.ts` checks that). After a change to `proxy.ts`, run `proxy.test.ts`, `creator-path.test.ts`
  (the matcher, unchanged: the API stays outside it) and the `@real` suites that read public pages.
- `@real` specs import `test` from `e2e/real.ts` (a per-test `x-forwarded-for` and mock tag);
  `@global` tests change shared state and run alone with one worker. Use `--workers=2` if the machine
  swaps.
- **The team's second step (ADR 0128).** A member made with `addTeamMember` has none, which is fine while the switch is
  off. For one with an authenticator app use `createTeamMember` and `signInTeam`, `teamClientAs` or `teamTokenOf`
  (`e2e/real.ts`; `totp` makes the code, `minutesAgo` an older one for the fresh-code checks). Every typed code ends the
  member's sessions without one, so never mix `clientAs` and `teamClientAs` of one member. `setMfaRequired(true)` is for
  the whole team: `@global` specs only, off again in `afterAll`. A key or a code never goes into an assertion's
  message. The local Auth needs `[auth.mfa.totp]` from `supabase/config.toml`: after pulling that change, run
  `pnpm db:stop && pnpm db:start` from a checkout that has it.
- All test values above are dummies: the app only ever talks to the local mocks, and no e-mail leaves
  the machine (`EMAIL_TRANSPORT=capture` writes JSON files to `.mail`).
- Then stop your server, rebuild **without** the Supabase variables and run the regular suite: the
  demo must keep working too. CI runs the same three invocations in the `real-e2e` job.
- **Manual publishing (ADR 0098).** The real-account build needs `NEXT_PUBLIC_MANUAL_PUBLISHING=1` (CI's
  `real-e2e` build sets it; the demo always has the feature). With it, accounts that finish the welcome flow publish
  by hand: a `@real` spec that edits after the welcome flow and then reads the public page must publish first, or
  start from `createRealAccount` (no release) or `seedRelease`. After a change to publishing, the dashboard shell,
  Settings › Veröffentlichen or Sichtbarkeit, "View my page" or a reader of the public page, run on the demo build
  `publishing-app visibility-app console-theme-app icons-rtl-app compact-bar-app nav-panel-app dashboard-layout-app
  nav-fixes-app app ui-fixes-app` (desktop and mobile), and on the real build `publishing-app app-sync-app
  past-events-app` with `--grep @real` (past-events' daily refresh reads the published copy), plus the welcome-flow
  specs you touched (`ai-build-app`, `plan-app`, `reports-app`). A new demo account has the mode on, so its preview
  column and full-screen preview are called `app.preview.labelManual` ("Preview of your changes"), not "Live
  preview". Record `/[locale]/app`'s first load from both builds in the ADR. A check that the team's decision reached the public page polls the visitor's
  GET for a few seconds: the decision's route drops the cache as it ends.

## Product rules to keep

- **Privacy:**
  - no third-party requests before consent;
  - players are click-to-load (YouTube privacy mode);
  - our own media is self-hosted (Storage pictures through `/_next/image`);
  - Stripe.js only on `/checkout/*`; no secret in `.next/static` (the grep above);
  - the AI provider gets no photos, and e-mail addresses and phone numbers are removed first.
- **No real outbound call in tests:** no request to `api.anthropic.com`, `api.stripe.com`,
  `js.stripe.com`, `api.scaleway.com`, `app.ticketmaster.com` or a platform oEmbed host (e2e stubs
  `**/api/link-metadata**`, `AI_ENRICH_OFF=1`; tour dates go to the local stand-in through `TICKETMASTER_API_BASE`).
- **Languages:** de, en and ar for every user-facing text, in `src/messages/*.json`.
- **Message forms (ADR 0137):** the browser formats messages with Linkyo's own small reader
  (`src/i18n/format-message-browser.ts`; the server keeps next-intl's). It knows text, `{name}`, `<tag>…</tag>`,
  `{n, plural, =0 {…} one {…} other {# …}}` and `{x, select, … other {…}}`, nested. It does not know quoted signs (`'{'`,
  `''`), `{n, number}`, dates or times inside a message, `selectordinal`, `offset`, `<br/>` or a choice without `other`:
  format a number or a date first and hand it over as text. `src/i18n/format-message-browser.test.ts` reads the whole
  catalogue through both and names the key of a message one of them cannot read.
- **Zod in the browser (ADR 0137):** never in a first load, and where a sheet needs it, `import * as z from "zod"`: `import { z }`,
  a default import, the same from `zod/v4` and `import("zod")` bring all of it (`src/lib/zod-import.test.ts`). A check while
  somebody types is a plain function (`features/app/page-rules.ts`, `isEmail` in `src/lib/is-email.ts`). `firstLoad(page)`
  (`src/lib/client-closure.ts`, for tests) says what a page's first load reaches, and by which imports.
- **HTML without handlers:** no event-handler attribute, no `javascript:` address and no base element in what we write
  (`src/lib/csp-html.test.ts`); the policy refuses them.
- **Accessibility:** WCAG 2.2 AA. Moving content can be paused, and reduced motion is respected.
- **Decisions:** big decisions get an ADR in `docs/DECISIONS/` plus a row in its `README.md`.
- **Scheduled jobs:** every `crons` entry in `apps/web/vercel.json` runs at most once a day while the Vercel plan is
  Hobby (`PLAN = "hobby"` in `lib/server/vercel-crons.test.ts`, ADR 0097): a more frequent one fails every deployment.
  Each entry calls a GET route behind `maintenanceAllowed` (`CRON_SECRET` or `MAINTENANCE_SECRET`); sub-daily work
  goes through pg_cron. Never set `CRON_SECRET` or any other variable on Vercel from a session.

## Commit and push

- **Commitlint:** `type(scope): subject`, header at most 100 characters.
  - Scopes: web, ios, tokens, ui, blocks, api-client, config, supabase, docs, ci, deps, repo.
- **Message file:** write the message to a file and run `git commit -F <file>`.
- **Trailers:** end the message with the session's attribution trailers. No model names in commits.
- **Push:** `git push -u origin <branch>` on the session's branch. Retry network errors with
  backoff. No pull request unless asked.

## Live check

Production is https://link-web-one.vercel.app. Vercel deploys each push in about two to six minutes. Poll with
curl until the new content appears, then check the changed URLs return 200. A commit that was pushed to the work branch
as well gets two deployments and one shared "Vercel" status: the first "success" may be the preview's (23 Dec 2026: three
minutes before the live one). `gh api repos/mgrd281/link/commits/<sha>/statuses` lists both; wait for the second.

- **Where a creator page leads (release check, ADR 0094).** "Made with Linkyo" and the address printed on the
  link preview card (`pageAddress`: the creator domain, `NEXT_PUBLIC_CREATOR_DOMAIN` or linkyo.app, then the
  slug) must answer a HEAD request with 2xx or 3xx. Anything else (no DNS, 4xx, 5xx, a timeout) fails the
  release; it fails today for linkyo.app until its DNS is set:

  ```bash
  check() { code=$(curl -sI -o /dev/null -w '%{http_code}' --max-time 15 "$1"); case "$code" in 2??|3??) echo "ok   $code $1" ;; *) echo "FAIL $code $1"; return 1 ;; esac; }
  PAGE=https://link-web-one.vercel.app/en/p/elijahbuchan
  BADGE=$(curl -s "$PAGE" | grep -oE 'data-credit[^>]*href="[^"]+"' | sed -E 's/.*href="([^"]+)"/\1/; s/&amp;/\&/g')
  check "$BADGE"; check "https://${NEXT_PUBLIC_CREATOR_DOMAIN:-linkyo.app}/elijahbuchan"
  QR=$(curl -s "$PAGE" | grep -oE 'aria-label="QR code for [^"]+"' | head -1 | sed -E 's/.*for ([^"]+)"/\1/')
  check "https://$QR"
  ```

  The second pair reads the address of the desktop QR box (ADR 0101), which must answer too: on `/p` the page's own
  address, on `/u` the served origin until `NEXT_PUBLIC_CREATOR_DOMAIN` is set, then the creator domain. When a team
  account's `/u` page is public, check its box the same way (`PAGE` set to that page; the label is in the page's
  language: "QR-Code zu", "QR code for", "رمز QR للعنوان"). An empty `QR` fails the check.

  Never fix a failure by pointing the badge back at the creator domain or by changing Vercel or DNS settings from
  a session: the DNS is the founder's step.
- **Canonical addresses.** Indexable pages (the site, `lib/seo.ts`) and creators' own pages on `/u` (`pageUrl()`)
  carry one. The example and concept pages (`/[locale]/p/…`) are `noindex, nofollow` and carry none by decision
  (ADR 0053, update of 2026-12-21): a missing canonical there is no finding.

- **Launch:** the launch build sets `LAUNCH=1` (with `LEGAL_REVIEWED=1` once the lawyer has
  reviewed the texts); it fails while the legal texts are drafts (ADR 0074).
- **Build-time variables** (`LAUNCH`, `LEGAL_REVIEWED`, `EMAIL_TRANSPORT`, `LINKYO_FANS`) must be listed under
  `tasks.build.env` in `turbo.json`, or Turborepo's strict env mode hides them from `next build`.
