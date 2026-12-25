# 0097 — Past event dates leave the page by themselves

**Status.** Accepted (2026-12-03). Built in eight slices (`0f3fdd8` to the end-to-end and documentation commits of the
last one), and merged into the integration branch on 2026-12-03, after long lists
([0096](0096-bigger-galleries-and-date-lists.md)) and before manual publishing. The migration keeps its stamp
`20261203100000`: it sorts after every migration on the branch (the newest there is `20261201100000_media_kit.sql`)
and replaces no function. Builds on [0008](0008-public-page-rendering.md) (budgets), [0066](0066-selling-in-germany.md) (what a plan
includes, unchanged), [0067](0067-going-live.md) (blocks filtered twice, ISR on `/u`), [0087](0087-app-mode.md)
(`?edit=` opens a block's sheet) and [0096](0096-bigger-galleries-and-date-lists.md) (100 dates, folded rows, Sort by
date).

**Context.**

- An events block kept every show on the page until its owner removed it. A creator who toured in spring still
  showed spring's dates, with their ticket buttons, in autumn.
- Creators coming from other link-in-bio products expect past dates to go by themselves (the feature's research; not
  checked again here).
- What makes it hard:
  - Linkyo stores no venue time zone, and a show's optional time names no instant without one;
  - creator pages are cached (ISR: 60 s on `/u`, 300 s on `/p`), so "now" is the moment of the last render;
  - the examples, the `/directions` sample and the prototype dashboards carry fictional dates that would all run out;
  - a section title over nothing but past shows would be left as a heading without content;
  - the creator must not lose the shows: they reuse them for the next tour.

## Decisions

### 1. The rule

- A show has **ended** once its date is over everywhere on Earth: 36 hours after the date's UTC midnight (the end of
  that day in UTC−12). In numbers: `ended ⇔ now ≥ Date.UTC(date) + 36 h`, `EVENT_END_HOURS = 36`.
- The optional `time` is ignored; no venue time zone is stored or guessed from the city.
- A string that is not a real `YYYY-MM-DD` day has not ended.
- The first open day is the UTC date of `now − 12 h`.
- This is the one exception to "today is Europe/Berlin" (skill `linkyo-supabase`): a 20:00 show in New York on 5 Dec
  starts at 02:00 Berlin on 6 Dec and must not vanish before doors.
- The cost: a show in Berlin stays on the page, with its ticket button, until 13:00 the next day (14:00 in summer).
  The dashboard says when it leaves ("Verschwindet heute um 13:00", `app.fields.dateLeavesAt`), and the help article
  names the Central European times.
- **Owner decision OD-1.** The options were everywhere on Earth (AoE), end of day Europe/Berlin and end of day in the
  venue's zone. Recorded here as the build plan's recommended answer, AoE (`build/PLAN.md`, OD-1, 2026-12-02); the
  owner's own confirmation and its date are to be added to this line. A per-show IANA time zone is the named
  follow-up (with Ticketmaster, which sends one); a show with a zone would then end at the end of its local day.
  - **Built for synced shows, awaiting the same confirmation** ([0104](0104-event-feeds.md), "Follow-up: a show's own
    time zone", 2026-12-11): a show from a ticket provider that names its venue's IANA zone ends at local midnight
    after its date there, with no grace, never later than this rule's 36 hours and never earlier than the end of the
    day in UTC+14. Recorded as the build's recommendation; the owner's confirmation and its date are to be added here
    and in 0104. Typed shows, and synced shows without a zone the rule trusts, keep this rule unchanged. It ships
    switched off with tour dates (0104's E7).

### 2. One implementation

- `@linkyo/blocks/events`, Zod-free and published only under that path (never from the package index):
  `eventDayEnd`, `eventEnded`, `firstOpenDay`, `upcomingShows`, `endedShowCount`, `withUpcomingShows` (the same
  object when nothing ended) and `blocksShownNow`.
- `blocksShownNow` drops inactive and scheduled-out blocks, events blocks without an upcoming show, and a header whose
  section held only such blocks (decision 3).
- Every renderer (Poster, Gallery, Stage, Mosaic) and `filterPublic` read blocks through `blocksShownNow`; no renderer
  tests `item.date` itself and none uses `isBlockActive` alone.
- A route computes one `now` and passes it to the sample loader and to the renderer, so the two always agree. Client
  components that are server-rendered (the prototype dashboards) receive it as an ISO string prop, so hydration draws
  the same rows.
- The tests run every case under UTC, Pacific/Kiritimati and America/Adak; no local-time API is used in the rule.
- SQL has the same instant in `event_day_end(day)`; `event-end-sql.test.ts` compares the newest migration that
  defines it with `EVENT_END_HOURS`.
- The exception for synced shows with a venue zone ([0104](0104-event-feeds.md)) lives beside the only code that holds
  zones, `@linkyo/blocks/event-feeds` (`feedShowEnd`, which takes its upper bound from `eventDayEnd`), not in
  `events.ts`, which the dashboard loads first. It reads the zone's clock through `Intl` with an explicit zone, so the
  host's zone and language play no part; its SQL twin is `feed_show_end(day, zone)`, compared by
  `feed-end-sql.test.ts`. Server, browser and SQL agree to the millisecond on every typed show; on a synced one they
  agree while their zone data agree (0104 measures where they do not).

### 3. Nothing left

- An events block without an upcoming show is not rendered. If it had its own title, its whole section is gone.
- A header whose section held nothing but such blocks goes with it (no heading without content).
- A header with its own section action (`header.action`, [0094](0094-creator-page-conversion.md)) counts as content
  and stays, with its button.
- A header left empty by its owner stays (the creator just added it).
- Newsletter blocks are dropped first on real accounts, so a header is judged on what visitors really get.
- The dashboard says so on the header's row (`app.shows.headerShowsPast`, decision 5).
- Accepted side effect: when a titled events block leaves, untitled blocks after it join the section before it,
  exactly as they do when a titled block is switched off or scheduled out.
- No "no upcoming shows" placeholder is drawn; an events block without any show cannot be saved (`min(1)`).

### 4. Not in SQL

- `public_page()` keeps returning stored shows: ended shows are not restricted content.
- The "filtered twice" rule of [0067](0067-going-live.md) stays for access (hidden, scheduled, moderated);
  presentation stays in TypeScript, where the header rule can see the section.
- Revisit if a non-web consumer of `public_page` appears.

### 5. Stored, never deleted by Linkyo

- Past shows stay in `sites.page` until the creator removes them or deletes the account.
- The Page list marks them: "1 show over" / "All shows over" on the events row (`app.shows.showsPast`,
  `showsAllPast`), and "Not on your page: all shows over" on a header that left (`headerShowsPast`, outlined). The
  row's summary names the cities of upcoming shows (all of them once none is upcoming).
- A mark is never cut. It takes a line of its own when it does not fit beside the type, and where even that line is
  too narrow (German "Alle Shows vorbei" beside the switch at 320 px, the team area's nested rows) its words wrap
  inside the mark; only the summary truncates (WCAG 1.4.10).
- The events sheet:
  - a note (`pastShowsNote`, or `allShowsPastNote` when every show has ended);
  - "Remove past shows" in one tap, shown while some but not all have ended (a block keeps one show); it is
    announced in a status line and hands focus to "Add show";
  - a "Past" badge on each ended show's row; the show's name beside it keeps its own direction (`dir="auto"`), so a
    Latin name in an Arabic row is cut at its own end ("Release n…"), not at its first letters;
  - "Copy as a new show" on an ended show: the copy is added at the end, opens at its date and starts without date and
    ticket link (D11: a past event's ticket page never goes out with a new date; Save asks for both);
  - date hints: "This date has passed" (`datePast`), and for a show whose day is over in the browser's time zone but
    which is still on the page, when it leaves (`dateLeavesAt`).
- After a save that dispatched a change (`creating || dirty`, read before saving) of an events block with no upcoming
  show, a toast says the block is not on the page (`savedAllPast`). It never says "saved"; a Save with nothing changed
  says nothing.
- Nothing is deleted automatically (D9).

### 6. Freshness

- ISR as before: 60 s on `/u`, 300 s on `/p`. New: `export const revalidate = 300` on `/[locale]/directions` and
  `/[locale]/directions/[direction]/dashboard`, so they are no longer frozen at the deploy's date.
- The one gap: a cached copy rendered before a show ended is served once to the first visitor after it went stale.
- A daily refresh closes it: `/api/maintenance/refresh-pages`, scheduled `1 12 * * *` (12:01 UTC, right after every
  show of the previous day has ended) in `apps/web/vercel.json`.
  - GET (Vercel Cron) and POST (by hand); a bearer token equal to `MAINTENANCE_SECRET` or `CRON_SECRET`, each only
    when set, compared in constant time over SHA-256 digests (`lib/server/maintenance.ts`, `maintenanceAllowed`).
    Anything else: 404, empty body, `no-store`.
  - It drops the example pages and the `/directions` routes as pages, then pages through `pages_due_refresh(since,
    until, after)` over the last 26 hours, 1000 names at a time after the last name, within a 45-second budget
    (`capped: true`), and drops one `/u/<name>` per valid address.
  - `pages_due_refresh` returns active, onboarded pages whose show ended or whose block schedule turned in the
    window (at most 7 days); security definer, executable by the service role only. Since
    `20261210100000_feed_show_zones.sql` it also returns a page when a feed it names has a synced show that ended at
    its venue in the window (`feeds_turn_between`, [0104](0104-event-feeds.md)); before, it did not look at synced
    shows at all. The 23:05 UTC run drops a page for a synced show at a venue from UTC+1 to about UTC+11 (Berlin in
    either season, Tokyo, Sydney) the day it ends; venues at UTC+12 to UTC+14 end by 12:00 UTC on the date and the
    same day's 12:01 run drops them; venues at UTC+0 and west of it wait for the next day's 12:01 run
    ([0099](0099-release-countdown.md), the 23:05 entry).
  - A database without the function answers 200 with `creators: "skipped"`; any other error 500. Demo mode skips the
    database (`pages: 0`).
  - Answer: `200 { ok: true, pages, capped }`, `no-store`. Usernames are not logged.
- Inert until the secret is set: without `CRON_SECRET` on Vercel the cron call answers 404 daily (harmless), and pages
  are still correct after their next re-render.
- Migration `supabase/migrations/20261203100000_past_events.sql` (three functions, nothing else). Nothing is applied to
  the hosted project; it joins the go-live order in `docs/SUPABASE_SETUP.md`.

### 7. Fictional dates roll

- `features/examples/rolling-dates.ts` moves each events block of a fictional page by the fewest whole units that
  bring its earliest show to a day that has not ended, every show of the block by the same amount (order, time and
  status kept; the same objects when nothing moves).
- **D5, recorded:** whole **weeks** for the gallery examples, the journalist and the Laufbahn applicants
  (`previewPage(slug, locale, now)`), so every weekday stays true; whole **months** for the `/directions` sample and
  its long-lists prototype (`loadSamplePage(locale, direction?, now)`), so its month tabs stay as authored.
- Real people's pages (Elijah, hand-made, prepared and concept pages) never roll.
- Event titles and show names in samples carry no year, relative time, holiday or season; the month-rolled sample
  also no weekday. `rolling-dates.test.ts` guards it in de, en and ar. Nine examples were retitled for it.

### 8. Free for every plan

No gate and no UI for one. It is a correctness rule of the events block, which is free; `pricing.ts` is unchanged. The
claim lives in the story step and the help article.

### 9. Budgets

Planned: creator page code unchanged (the rule runs in server modules; `events-island.tsx` is untouched and receives
rows already trimmed), `/app` first load within +1.8 KB gzip, Home `/de` HTML from 55,074 B by about one clause per
language.

Measured at the merge gate on the tree the feature landed on (PLAN §3.3; demo builds without Supabase variables,
`node scripts/check-route-budgets.mjs --json`, gzip, 1 KB = 1,000 B). "Before" is `c44c2d2`, the integration branch
with long lists ([0096](0096-bigger-galleries-and-date-lists.md)) merged, as measured at that merge; "after" is the
integrated tree of this merge (the lane's code on `c44c2d2`, which needed no conflict resolution). The lane gate had
measured the same page code and first load.

| Route | Before | After | Budget |
|---|---|---|---|
| `/u/[username]` page code | 32,461 B | 32,461 B (+0 B) | 35,000 B |
| `/[locale]/p/[slug]` page code | 34,226 B | 34,226 B (+0 B; 774 B left) | 35,000 B |
| project and media kit pages (`/u` and `/p`) | 24,369 / 27,451 / 29,247 / 30,684 B | unchanged | 35,000 B |
| `/[locale]/app` first load | 330,780 B | 331,130 B (+350 B of the 1.8 KB allowed; 18,870 B left) | 350,000 B |
| `/app` routes with Supabase code (demo) | 0 | 0 | 0 |
| `/de` HTML | 55,078 B | 55,082 B (+4 B) | 60,000 B |
| largest link preview card | 233,116 B | 233,116 B | 300,000 B |

The story step's extra clause added 4 B to the gzip size of `/de` (the lane gate's two builds had measured 55,080 B
for both; the HTML moves by a few bytes between builds of the same code). Every route is inside its budget; the row is
in [0008](0008-public-page-rendering.md)'s table of the build program.

### 10. Consequences

- Goldens changed once, on purpose: `markup-golden.json` (the `<time>` date chip and the `data-events` wrapper, the 51
  `music/<template>/<locale>` entries for the renamed open-air show, and the example and preview entries of the nine
  retitled examples). The golden and `block-marks.test.ts` pass a fixed `now`.
- Picture baselines: `portfolio-baseline.review.spec.ts` masks `[data-events] time` (show dates roll forward with the
  calendar) and `[data-events] div:has(> [role=tablist])` (the month tabs follow the rolled dates; the tab list's
  scroller row is full width and of a fixed height, so the mask's box does not move when the month words change
  width).
- Tests pass an explicit `now` (unit) or compute dates from the clock (e2e, `dayFromNow`). No literal show date stays
  in `apps/web/e2e`: `grep -rnE '"20[0-9]{2}-[0-9]{2}-[0-9]{2}"|Date.UTC\(20' apps/web/e2e` lists only the media
  kit's `asOf` dates. The long-lists spec mirrors the sample's month roll with a local helper.
- `e2e/past-events-app.spec.ts` covers the dashboard (both projects, axe in en and ar, light and dark; at 320 px the
  German marks keep every word and an Arabic row keeps a Latin name's first letters), the fictional routes (one example
  per language), and with `@real` a seeded page and the refresh route.
- Limits × past events (the wave-1 cross-feature scenario of the build plan, §9.3): 50 dates of which some have
  ended fold as the dates still ahead. `poster/events.test.ts` renders 50 dates with 16 ended (34 drawn, the months
  still ahead as tabs, ten and then the rest from 11 behind "Show all 34 dates") and with 40 ended (ten left, no
  fold); `past-events-app.spec.ts` case 9 opens a folded sheet of 50 shows with 8 ended (the "Past" mark inside each
  folded row's toggle; "Remove past shows" keeps the open show open where it moved to) and checks the 42 dates the
  page draws, and its `@real` twin checks `/<username>` ("Show all 42 dates", ten visible, none ended).
- The same route is the place for the release countdown's refresh (its own daily entry `5 23 * * *`, added by that
  feature), and `maintenanceAllowed` is shared with the later scheduled jobs.
- Named follow-ups: an end date for multi-day shows (D7), sorting upcoming shows by date (D6), a Home nudge when every
  show has ended (D10). A per-show time zone is built for synced shows ([0104](0104-event-feeds.md), awaiting the
  owner's confirmation with OD-1); typed shows have no zone field.

### 11. Scheduled jobs and the Vercel plan

- The plan is not recorded elsewhere in the repository; until the founder confirms Pro it is treated as **Hobby**
  (`PLAN = "hobby"` in `vercel-crons.test.ts`).
- On Hobby every `crons` entry must run at most once a day, or Vercel fails the **deployment** (every feature's
  deploy), not only the job; Hobby may also run a daily job anywhere within its hour, which only delays the drop.
- `vercel-crons.test.ts` keeps every entry at most daily while `PLAN = "hobby"`, on a GET route behind
  `maintenanceAllowed`. Sub-daily schedules wait for Pro (then the constant flips, with a note here) or run through
  pg_cron.
- `CRON_SECRET` (server only; it may equal `MAINTENANCE_SECRET`) is in the static guard's secrets and `.env.example`;
  CI's real-mode steps use the dummy `local-cron`. Nothing is set on Vercel by this change.

## Merge gate (2026-12-03)

The lane went into `claude/amazing-ptolemy-yo5wp5` as a fast-forward: the branch was still at `c44c2d2` (long lists
merged), so the sync merged nothing and the migration kept its stamp. The gate ran on the final tree: a demo build with
no Supabase variable, served on the lane's port 3101 with the lane's mock ports.

- **Static checks.** `pnpm lint` (with the token guard), `pnpm typecheck` and `pnpm test` pass: 3,222 web tests
  (3 skipped), 484 in `@linkyo/blocks`, 87 in `@linkyo/tokens`, 48 in `@linkyo/ui`, 84 in `@linkyo/config`. The markup
  golden, written again, is unchanged.
- **Database.** `db:reset`, `db:test` (12 files, 1,069 checks, `past_events.test.sql` among them), `db:lint` and
  `db:types` pass under `flock /tmp/linkyo-db.lock`. The generated types are unchanged.
- **Budgets.** See §9 and [0008](0008-public-page-rendering.md). There is no Supabase chunk in the `/app` routes and no
  secret in `.next/static`.
- **e2e, desktop and mobile, demo build.** The feature's spec, the specs that open the Page list, the sheets and the
  creator page (`dashboard-fixes-app`, `dashboard-layout-app`, `dashboard-polish`, `long-lists-app`, `nav-fixes-app`,
  `visibility-app`, `app-mode-app`, `touch-targets`, the poster specs) and the smoke set (`app.spec`,
  `public-page-app`, `creator-privacy-app`, `security-headers-app`, `console-theme-app`, `nav-panel-app`,
  `palette-app`): 377 passed, 126 skipped (`@real` and the stub cases). `stub-app`: 46 passed.
- **Real mode.** On a build against the local stack with the lane's mocks and the dummies `local-maint` and
  `local-cron`, the `@real` cases (not `@global`) of `past-events-app`, `public-page-app`, `long-lists-app`,
  `creator-trust-app`, `not-found-app` and `analytics-real` pass: 57 passed, 1 skipped (the case for a route with no
  secret set). `@global` (the AI switch) does not touch this feature and did not run.
- **Screenshots**, de and ar, 320 to 1920 px, light and dark: the Page list's marks, the events sheet (its "Past" date
  hint and Copy), the folded sheet of 50 shows, the toast after a save, and the sample and example creator pages
  (only upcoming dates, Arabic mirrored). No shadow, no underline, nothing clipped, `/app` in black and grey.
