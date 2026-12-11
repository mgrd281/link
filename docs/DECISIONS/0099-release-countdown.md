# 0099 — A release countdown on the music block

**Status.** Accepted (2026-12-03) on lane A of the wave-1 build plan, where the feature "release-countdown" was built in
seven slices after past events ([0097](0097-past-events.md)); this file is written by the seventh and completed by the
review's fixes (budgets measured on the lane, screenshots, the preview inside a sheet). It took effect on 2026-12-03,
when the lane merged into the integration branch; that gate measured the budgets again on the merged tree (see "Merge
gate" below). The migration keeps its reserved stamp `20261205100000` (build plan §4.1): it sorts after every migration
on the branch, manual publishing's `20261204…` being the newest there.
Builds on [0008](0008-public-page-rendering.md) (budgets), [0062](0062-black-and-grey-dashboard.md) (the dashboard's
palette), [0067](0067-going-live.md) (ISR on `/u`), [0097](0097-past-events.md) (the daily refresh, the row marks that
are never cut) and [0098](0098-manual-publishing.md) (the published copy).

## Context

- The music block stored an optional `releaseDate` (`YYYY-MM-DD`), but no renderer read it: every highlighted release
  said "Out now" (`creator.outNow`), even a week before its date.
- Musicians announce releases weeks ahead and often send fans to pre-save pages first. A page that says "Out now"
  before the date is wrong, and links that say "Listen on Spotify" while they lead to a pre-save page are too.
- Creator pages render on the server with ISR (60 s on `/u`, 300 s on `/p`) and carry no clock except the live
  block's island. The owner asked for plain text without JavaScript, "Out now" after the release, pre-save kept
  optional and no ticking for reduced motion.
- The budgets are tight: `/[locale]/p/[slug]` is at 34,226 of 35,000 B of page code, and the website's Arabic client
  words at 8,976 of 9,000 B.

## Decision

1. **The date drives the words.** `music.releaseDate` (unchanged) gives a phase from whole calendar days:

   | Days to the date | Phase | German | English | Arabic |
   |---|---|---|---|---|
   | no date, not a real day, < 0 | out | Jetzt erhältlich (markup as before) | Out now | متاح الآن |
   | 0 | `today` | Ab heute erhältlich | Out today | متاح اليوم |
   | 1 | `tomorrow` | Erscheint morgen | Out tomorrow | الإصدار غدًا |
   | 2 … 99 | `soon` | Erscheint am 5. Feb. · noch 3 Tage | Out on Feb 5 · 3 days to go | الإصدار في 5 فبراير · بعد 3 أيام |
   | ≥ 100 | `later` | Erscheint am 5. Feb. 2028 | Out on Feb 5, 2028 | الإصدار في 5 فبراير 2028 |

   - Pure helpers: `@linkyo/blocks/release` (`RELEASE_COUNT_MAX_DAYS = 99`, `releaseDaysLeft`, `releasePhase`,
     `isUpcoming`; no Zod, no React; published only under that subpath, never re-exported from the package index,
     which `/app`'s first load imports) and `poster/release.ts` (`releaseStatus`, `releaseDateText`, `platformLabel`;
     no `"use client"`, no React). `rules.ts` exports its `berlinDay` for it, body unchanged.
   - A date that is not a real day (`2027-02-30`, `2027-2-5`) counts as no date; the round trip through
     `toISOString` catches what `Date.parse` rolls over.
2. **Berlin calendar days**, like every other "today" in Linkyo (the server does not know the visitor's zone).
   - Arabic writes Latin digits (`ar-u-nu-latn`) and its six plural forms. The count is passed pre-formatted (`count`)
     next to the plural selector (`days`), and `#` is never used, so one line never mixes `٣` with `5`.
   - The dashboard's `app.release` words carry `zero` and `one` next to `=0` and `=1`, so the six-forms rule holds there
     too.
   - The status is a `<time datetime="YYYY-MM-DD" data-release="today|tomorrow|soon|later">` in all three shapes: the
     highlighted caption (`{kind} · {status}`), a third line inside the short list's `<summary>`, and a line of its own
     under a rail card's subtitle (`MediaRow`'s new `status` slot, outside the two-line clamp), so a long artist name
     never clips the count.
3. **Server-rendered, no script, no motion.**
   - The renderer's `now` (`portfolio.now`) decides the words; `cards.tsx` stays a server component on public pages.
     There is no island, no inline script, no timer and no live region, so there is nothing for reduced motion to stop.
   - The words change only when the page is rendered again.
   - The release words are excluded from the creator and website message groups: `"!creator.release"` sits directly
     after `"!creator.events"` in `CREATOR_ISLANDS` (`i18n/client-messages.ts`).
   - A static guard (`poster/release-imports.test.ts`, its own walker beside `renderer-imports.test.ts`, which is
     unchanged) fails when a `"use client"` module reached from the renderer has `cards.tsx`, either release module,
     or any module importing `@linkyo/blocks/release` in its own static closure.
   - The prototypes' renderers (gallery, stage) draw the same words in place of "Out now"; mosaic shows only the kind.
4. **Existing pages do not change.** A release that is out or undated renders byte for byte as before: the caption keeps
   its three JSX children, and the markup golden holds without `GOLDEN=write`. Only an upcoming release gains its
   status. No example or sample has an upcoming release or sets `presave`.
5. **Pre-save is opt-in.**
   - A per-block switch `presave` (`z.boolean().optional()`, off by default, stored only when on) makes the links
     pre-save links until release day.
   - Their accessible names read "Auf {platform} vorab speichern" / "Pre-save on {platform}" for every platform,
     `website` included, so the name always contains the visible platform name (WCAG 2.5.3). The short list's open
     caption reads "Wo möchtest du vorab speichern?".
   - On release day, after it and without a date the switch has no effect, and the links are "Listen on …" again.
   - No native pre-save: Linkyo never sees a fan's account or token.
   - **Content under manual publishing.** `presave` and `releaseDate` are content, like the rest of the block: with
     manual publishing on ([0098](0098-manual-publishing.md)) they reach visitors only with "Veröffentlichen".
     `features/publishing/*` is unchanged. The refresh reads the published copy (drafts' `pages_due_refresh`), so a
     release that only the private working copy holds never makes a page due (a pgTAP case, both ways).
6. **Day turns refresh the cache.**
   - A music block joins the shared daily refresh of [0097](0097-past-events.md). The new
     `public.release_turns_between(block, since, until)` (plpgsql, `stable`, `search_path = ''`, revoked from every
     client role) is true when a Berlin midnight inside `[since, until)` starts a day 99 days before the release to
     one day after it (`released - day between -1 and 99`).
   - The series runs over Berlin wall-clock days: the bounds are cast `::date::timestamp` before `generate_series`,
     because two `date` bounds would take its `timestamptz` overload and count UTC midnights.
   - No `exception` block: the regex and `pg_input_is_valid` guard the only cast, and an exception clause would open a
     subtransaction on every call of the daily scan.
   - `block_turns_between` is copied whole from `20261203100000_past_events.sql` plus one call of
     `release_turns_between` right after its object check (same signature, `stable`, `search_path` and revoke).
     `pages_due_refresh` (drafts' version) and `public_page()` are not changed; there is no table, column, policy,
     trigger or grant.
   - **Precondition block.** The migration's first statement refuses to run unless
     `public.block_turns_between(jsonb, timestamptz, timestamptz)` and
     `public.pages_due_refresh(timestamptz, timestamptz, text)` exist (build plan §4.2 rule 6), and unless
     `pg_catalog.pg_input_is_valid(text, text)` exists: the guard needs **Postgres 16 or later**. A plpgsql body is
     resolved only when it first runs, so an older server would take the migration and then fail every daily refresh
     (past shows and schedules included). `release-turn-sql.test.ts` checks that this refusal comes before the
     function; `SUPABASE_SETUP.md` step 6 checks the hosted server's version before go-live.
   - **Mirror test.** `features/creator/release-turn-sql.test.ts` finds the newest migration that defines each function
     by file-name order (build plan §4.2 rule 2) and checks that nothing later redefines it. It compares
     `between -1 and 99` with `RELEASE_COUNT_MAX_DAYS`, cross-checks in TypeScript that the page's words change on
     exactly those days, and finds `'Europe/Berlin'`, both `::date::timestamp` casts and the guard. It also asserts that
     the newest `block_turns_between` contains the `public.release_turns_between(block, since, until)` call it guards,
     so a later migration that copies an older body fails it.
   - **pgTAP** (`supabase/tests/release_countdown.test.sql`, 172 assertions): every case runs under the session zones UTC
     and America/Los_Angeles, so the function cannot depend on the session's zone. An uncast `generate_series` failed 24
     cases in both zones.
   - **The second schedule.** The refresh route also runs at 23:05 UTC, the first run after midnight in Berlin in both
     seasons (D4, agreed with past events in the build plan, I-11). `apps/web/vercel.json` has two entries on the plain
     path: `{ "path": "/api/maintenance/refresh-pages", "schedule": "1 12 * * *" }` and the same path with
     `"5 23 * * *"`.
   - **The cron path takes no query.** The spec's fallback `?turn=berlin` is not used: `vercel-crons.test.ts` refuses
     a path with a query and keys entries by path and schedule, so two schedules on one path are not a repeat.
   - The route is unchanged. ISR stays at 60 s and 300 s.
7. **Free for everyone.** No plan gate, no pricing line, no upsell.
8. **Dashboard** (black and grey, no new screen, route, sheet, toast or palette entry).
   - **Music sheet.** "Art" and "Erscheinungsdatum" stand one under the other at every width. The date's hint is
     `releaseDateUpcomingHint` from tomorrow on and `releaseDateHint` otherwise (the field's own hint, a polite live
     region tied to it).
   - **The switch.** Only while the date is upcoming, "Links führen zu Pre-Save-Seiten" (`SwitchRow`) appears under the
     date, writing `presave: on || undefined`. A stored `true` just hides when the date passes or is cleared; it is not
     cleared.
   - **The row's badge.** A music block whose release is not out carries a neutral badge on the Page screen, after
     "Hervorgehoben" and before the schedule icon, made by `releaseBadge()` (`features/app/release-badge.ts`):
     - a decorative hourglass and the compact words: "Heute", "Morgen", "In 3 Tagen", or from 100 days out the date
       with its year;
     - the full words for screen readers in an `sr-only` span ("Erscheint in 3 Tagen"), which the meta line, the row's
       description, reads out after the title;
     - **never cut**, in [0097](0097-past-events.md)'s `ShowsMark` shape (`min-w-0 max-w-full whitespace-normal`): where
       the line is narrower than the badge (a `later` date at 320 px), its words wrap inside it.
   - **The meta line is not rewritten.** It already wraps since [0097](0097-past-events.md), so its classes stay; the
     badge only joins it.
   - **Help and search.** The help article "Inhalte hinzufügen" gains one paragraph right after the past-shows one
     (`help.articles.bloecke.body`, index 5). The Add sheet finds the music block under "Countdown" and "Pre-Save".

## Hobby cron precision

- The Vercel plan counts as **Hobby** until the founder confirms Pro (`PLAN = "hobby"` in `vercel-crons.test.ts`,
  [0097](0097-past-events.md) §11). The spec assumed Pro. Both entries run once a day, so Hobby accepts them.
- Hobby promises only the hour of a daily entry: it may run at any minute of it, the configured one included or not.
  `5 23 * * *` therefore runs **anywhere from 23:00 to 23:59 UTC**.
- That is never before Berlin's midnight: 23:00 UTC is already Berlin midnight in winter (CET), and midnight is 22:00
  UTC in summer (CEST). So the run falls between 00:00 and 00:59 in winter and between 01:00 and 01:59 in summer. No
  change is needed.
- A 22:xx UTC entry would run before midnight in winter, so the 23 o'clock hour is the one that is always after it.
- `vercel-crons.test.ts` holds this: every minute of the entry's hour, 23:00 to 23:59 UTC, on a winter day and a summer
  day is already the next day in Berlin, and every minute of 22:xx UTC in winter is still the same day.
- Each run looks back 26 hours, so a late run still covers its day turn, and the 12:01 entry (also anywhere up to 12:59)
  covers it again. Overlaps only drop a page twice.
- **Tour dates depend on the 23:05 entry too** ([0104](0104-event-feeds.md), "Follow-up: a show's own time zone",
  2026-12-11). A synced show with its venue's zone ends at local midnight after its date there (Berlin in winter:
  23:00 UTC on the date; Tokyo: 15:00 UTC; New York: 05:00 UTC the next day). The 23:05 run drops the cached copies of
  pages whose show ends between about 12:01 and 23:05 UTC: venues whose clocks are at UTC+1 to UTC+11 that night
  (Berlin in either season, Moscow, Tokyo, Sydney). At the configured minute that is 5 minutes after a Berlin show's
  end in winter (23:00 UTC), 65 in summer (22:00 UTC), and about 10 hours at UTC+11 (13:00 UTC). Venues at UTC+12 to
  UTC+14 (New Zealand, Fiji, Kiritimati) end by 12:00 UTC on the date and the same day's 12:01 run drops them; venues
  at UTC+0 and west of it end at or after midnight UTC and the next day's 12:01 run drops them. Removing this entry
  leaves only the 12:01 run for the UTC+1 to UTC+11 band and widens their gap to about 13 hours for Berlin in winter
  (14 in summer) and up to about 23 hours at UTC+11 (a cached page showing a show that is over, once, to its first
  visitor). Keep it while tour dates can be on.
- How many entries the plan allows is the founder's confirmation (build plan OD-8, §4.3).

## Budgets

Measured with `node scripts/check-route-budgets.mjs --json` on demo builds (gzip, 1 KB = 1,000 B); the website's words
with `gzipSync(JSON.stringify(clientMessages(catalogue, "site")))`. **Base** is `03967a4`, manual publishing's merge
([0098](0098-manual-publishing.md)), the tree this lane started from. **After** is the lane with the review's fixes.
The build plan's allowances (§3.3) are 0 B on creator pages and on `/app`.

| Budget | Base | After | Change | Why |
|---|---|---|---|---|
| Page code `/u/[username]` (35,000 B) | 32,461 B | 32,459 B | −2 B | `cards.tsx`, `poster/release.ts` and `@linkyo/blocks/release` are imported only by server components on these routes; `release-imports.test.ts` keeps them out of every client module the renderer reaches |
| Page code `/u/[username]/[project]`, `/u/[username]/media-kit` | 24,369 B, 29,247 B | 24,369 B, 29,247 B | 0 B | the same |
| Page code `/[locale]/p/[slug]` (35,000 B) | 34,226 B (774 B left) | 34,226 B (774 B left) | **0 B** | the same; this feature uses none of the headroom |
| Page code `/[locale]/p/[slug]/[project]`, `/[locale]/p/[slug]/media-kit` | 27,451 B, 30,684 B | 27,451 B, 30,684 B | 0 B | the same |
| HTML `/de` (60,000 B) | 55,196 B | 55,196 B | 0 B | `creator.release` is excluded from the creator and site groups, and `app.release` and `app.fields` are not in `SITE`; `client-messages.test.ts` checks that both groups ship byte-identical JSON to a catalogue without the release words, in de, en and ar |
| Website words `SITE` (9,000 B): ar, de, en | 8,976 B, 7,946 B, 7,199 B | 8,976 B, 7,946 B, 7,199 B | **0 B** | as above; Arabic keeps its 24 B |
| First load `/[locale]/app` (350,000 B) | 334,339 B (page 198,086 B) | 334,368 B (page 198,115 B) | +29 B | +4 B from the feature (the lane before review, `70205fa`: 334,343 B): the helpers come only from the `@linkyo/blocks/release` subpath, imported by the Page screen (through `release-badge.ts`), the lazy edit sheet and the lazy preview; Home imports none of them. +25 B is the review's `Suspense` boundary in `PreviewButton`, a fix for every sheet's preview (see Deviations) |
| Largest link preview card (300,000 B) | 233,116 B | 233,116 B | 0 B | unchanged (`/en/portfolio/opengraph-image`) |
| Dashboard words (the `app` group takes every namespace) | — | — | ≈ +0.5 KB gzip | `app.release`, the four `app.fields` keys, the keywords and the help paragraph; no budget |
| Lazy client chunks that hold the renderer (dashboard preview, team previews, AI draft phone, playground phone, sign-up thumbnail) | — | — | < +1 KB gzip each | the two helper modules; in no first load |

Its row is in [0008](0008-public-page-rendering.md)'s table of the build program. `/app` is 29 B over the build plan's
0 B allowance there: 4 B are the feature's, 25 B the preview fix every sheet needed; 15,632 B are left. The merge gate
measured again on the merged tree and found the same numbers to the byte, but `/de`'s HTML at 55,194 B (−2 B, see
"Merge gate"), so neither table changed.

### Screenshots (review)

Taken on the lane's demo build with the browser's clock at 2 February 2027, 10:00 in Berlin, and looked at one by one
(local review files, not committed): the highlighted card in all five states (soon "noch 3 Tage", tomorrow, today, later
with the year, out) in de at 390 px light and ar at 390 px dark, en at 390 px light (soon, tomorrow, later), ar at 390
px light (soon, today), de at 1440 px dark (soon, out) and ar at 1440 px light (soon, later); "View my page" whole and
the short list's release row opened with pre-save ("Wo möchtest du vorab speichern?") in each of those sets but ar at
390 px light; the Page screen with the badges at 390 and 320 px (de light, ar dark, en light), 1440 and 1920 px (de
dark, ar light); the music sheet with the upcoming hint and the switch at 390 px (de, ar, en), 1440 and 1920 px; and the
sheet's own full-screen preview opened on a phone and closed with a tap on its X (de, ar, en). 49 pictures; none showed
a defect. The card's words, the pre-save line, the badge's wrapped date at 320 px and the mirrored Arabic rows read as
intended; in the card crops "View my page"'s own floating bar (Fertig, Bearbeiten) sits over the buttons, as it does on
that screen.

## Merge gate (2026-12-03)

The lane went into `claude/amazing-ptolemy-yo5wp5` on top of `10ebcd1`. The sync merged three commits without a
conflict: the specs that count Free's publishing line, the "Manuell veröffentlichen" article and the newest changelog
entry, BUCHAN's clips row, and the real-mode build note in the qa-release skill. None of them touches this feature's
code, so the merged tree builds the same app as the lane. The changelog spec's comment now names both entries of
3 December; its assertion (the newest date) holds with this feature's entry on top.

- **Migrations.** `20261205100000_release_countdown.sql` sorts after every migration on the branch (manual
  publishing's `20261204100000` is the newest), so it keeps its stamp. Its `block_turns_between` differs from
  `20261203100000_past_events.sql`'s only by `create or replace` and the `release_turns_between` call; no later
  migration redefines it. `pages_due_refresh` and `public_page` stay drafts' newest bodies, which read the published
  copy through `shown_page`.
- **Static checks.** `pnpm lint` (with the token guard), `pnpm typecheck` and `pnpm test` pass: web 3,496 passed and 3
  skipped (297 files), `@linkyo/blocks` 506, `@linkyo/tokens` 87, `@linkyo/ui` 51, `@linkyo/config` 84. The markup
  golden, written again with `GOLDEN=write`, is unchanged.
- **Database**, under `flock /tmp/linkyo-db.lock`: `db:reset`, `db:test` (14 files, 1,391 tests,
  `release_countdown.test.sql` with its drafts case among them), `db:lint` (no schema error) and `db:types` (the
  generated types unchanged).
- **Budgets**, demo build with no Supabase variable: page code `/u/[username]` 32,459 B, `/[locale]/p/[slug]` 34,226 B
  (774 B left), the four project and media-kit routes as in the table above; `/[locale]/app` first load 334,368 B
  (page 198,115 B; 15,632 B left); no Supabase chunk in `/app`; HTML `/de` 55,194 B (2 B less than the lane's
  55,196 B with no code change between them, the build's own variation); largest link card 233,116 B. Website words
  (`SITE`, gzip): ar 8,976 B, de 7,946 B, en 7,199 B. Against the wave-0 scaffold (`9e9472a`, 330,752 B), `/app` has
  used 3,616 B of its 19,248 B so far, this feature 29 B of them.
- **Secrets.** No `sk-ant-`, `sk_test_`, `whsec_`, `CRON_SECRET`, `MAINTENANCE_SECRET` or `SUPABASE_SECRET_KEY` in the
  demo build's `.next/static`; the one `sb_secret_` there is supabase-js's own prefix check (`startsWith`), not a key.
  The real-mode build, made with the local secret key, has neither the patterns nor that key's value.
- **e2e, demo build, desktop and mobile** (port 3101, the lane's mock ports): this feature's spec, every spec its §10
  names (`dashboard-layout-app`, `nav-panel-app`, `nav-fixes-app`, `app.spec`, `visibility-app`, `palette-app`,
  `app-mode-app`, `editor`, `dashboard-polish`, `console-theme-app`, `poster`, `public-page-app`,
  `portfolio-perf-app`, `a11y`, `touch-targets`), round 1's `publishing-app`, `past-events-app` and `long-lists-app`,
  the smoke set (`creator-privacy-app`, `security-headers-app`, `stub-app`) and the four specs the sync changed
  (`site-pages-app`, `home`, `cards-rails-app`, `canvas-desktop`): 1,088 passed, 210 skipped (`@real` and stub cases),
  none failed. The stub build's `stub-app`: 46 passed.
- **Real mode** (local stack, the build with `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_PAYMENTS=test` and
  `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, the dummies `local-maint` and `local-cron`, the mocks on 55101 to 55401): every
  `@real` case, desktop and mobile, 221 passed and 1 skipped, this feature's six among them (the JavaScript-free page,
  25 h on the clock, the refresh route and `pages_due_refresh` around Berlin's last midnight); `@global` 2 passed.
- **Screenshots** (demo build, the browser's clock at 2 February 2027, 10:00 in Berlin; local files, not committed):
  the Page screen with the badges at 320, 390, 1440 and 1920 px and the music sheet with its hint and switch at 390,
  1440 and 1920 px, in de and ar, light and dark; "View my page" whole, the highlighted card in its five states and the
  short list's row opened with pre-save at 390 px (de and ar, light, and dark for "soon"), at 320 px (soon, later) and
  at 1440 px (soon, out). Arabic mirrored with Latin digits, no shadow, no underline, the dashboard black and grey, the
  badges' words never cut. Two things seen at 320 px are older than this feature and left as they are (the markup of
  out and undated releases must not change, decision 4): a one-word title too long for the display font
  ("MITTERNACHTSBLAU") runs past a highlighted card's edge and widens its button row, the same with the old "Jetzt
  erhältlich" caption, without a date or with the countdown (the card measures 285 px of content in 280 px all three
  ways); and in Arabic a platform button whose name does not fit is cut at the start of its Latin name ("…ple Music"),
  as `PlatformLinks`' visible name was before.

## Consequences

- Fans see the right day without script, in every shape a release takes, in de, en and ar.
- **Stale first visit (R1).** Until `CRON_SECRET` is set on Vercel and the migration is on the hosted project, a quiet
  page can show yesterday's count once, to its first visitor after midnight. The date itself is never wrong, and the
  next visitor gets a fresh render within 60 s.
- **One clock for the world (R2).** Visitors far from Berlin can see the day turn a few hours early or late (New York
  reads "Out today" from 18:00 the evening before). The printed date is always right; a release time zone (D2) is a
  later decision.
- **A switch used for other links (R3).** A creator who switches pre-save on for links that are not pre-save pages
  mislabels them. That is their choice: the switch is off by default, shown only for an upcoming date, explained in its
  hint, and inert from release day.
- **Message payload (R4).** The dashboard's HTML carries about 0.5 KB more. A future client renderer on the website
  that meets an upcoming release would need `creator.release` back in `SITE` and would cost Arabic its last bytes.
- **The daily scan (R5).** `pages_due_refresh` walks every page's blocks twice a day, which is fine at today's scale. A
  stored "next change" column is the later fix.
- **Row layout (R8).** A row whose marks do not fit grows a line on a phone (hidden, highlighted and upcoming at once at
  320 px). Rows that fit look as before. Checked at 320 and 390 px in de and ar.
- **Example cards (R7).** The two examples with typed pre-save cards ("jetzt vorab speichern") go stale on their own
  after their date. That is pre-existing, and the examples are not touched (D7).
- **Gallery prototype.** Its glyph-only platform buttons keep their "Listen on …" label; only its caption reads the
  status. Switching them to `platformLabel` would be a one-line change.
- **Pre-save, seen.** A button's name is not seen, so while pre-save is on the highlighted card writes "Wo möchtest du
  vorab speichern?" (`creator.release.choosePresave`) over its buttons, as the short list did already; without
  pre-save the card's markup is unchanged. **Rail cards** stay as they are: they name no platform and no action
  ("Listen" or "Pre-save"), only the title and the countdown line, which is the same for every visitor, so their link's
  name is its visible text and nothing on them says what the link does once there. `release-render.test.ts` holds both.
- **Not built.** Release time zones, a calendar file and native pre-save are later decisions; so is a "release day"
  trigger for mail or DMs, which can reuse `releaseDaysLeft`/`releasePhase` and the daily refresh as its clock.
- **Arabic wording** follows MSA grammar and the six plural forms; a native speaker reviews it before it is final.

### The spec's open decisions, answered

| # | Question | Answer |
|---|---|---|
| D1 | How to announce the links before release | Opt-in per block (`presave`, off by default) |
| D2 | A release time and time zone | Not now: Berlin days, the date printed |
| D3 | Count window | 99 days, then the date with its year |
| D4 | Second cron time | Both schedules, `1 12 * * *` and `5 23 * * *`, on the one route |
| D5 | An inline script to correct a stale count | No: the owner asked for no JavaScript, and the refresh closes the gap |
| D6 | Ship `creator.release` to the browser | No: excluded, and the badge's words live in `app.release` |
| D7 | Turn the examples' typed pre-save cards into dated releases | Not in this feature |
| D8 | "Out now" forever, or the year after a while | "Out now" forever (existing markup unchanged) |
| D9 | "Add to calendar" for a release | Follow-up |
| D10 | Native pre-save (fans sign in with a platform) | Out of scope |
| D11 | The row's status: a badge, or words in the summary | A compact badge, in the never-cut `ShowsMark` shape |

## How it was built

| Slice | Commit | What |
|---|---|---|
| 1 | `8bcbc28` | `@linkyo/blocks/release`, `berlinDay` exported, `presave` in the schema; `release.test.ts` (both clock changes, unreal days, the same counts under UTC, Pacific/Kiritimati and America/Adak) and `schema-release.test.ts` |
| 2 | `d24bb24` | `poster/release.ts`, `creator.release` in three languages, `"!creator.release"` in `CREATOR_ISLANDS`; `release.test.ts` (literal strings, Label in Name for every platform) and a `client-messages.test.ts` case |
| 3 | `316ea14`, `fbc4ec8` | The migration, its pgTAP file, the generated types and `release-turn-sql.test.ts`; the 23:05 UTC entry and its `vercel-crons.test.ts` case |
| 4 | `e919abd` | `cards.tsx` (highlighted, short list, rail, platform names), the Poster renderer's `now`, gallery and stage; `release-render.test.ts` and `release-imports.test.ts` |
| 5 | `cf2e24b` | The music sheet's hint and switch, the row's badge (`release-badge.ts`), `app.release`, `app.fields`, the keywords and the help paragraph; `release-badge.test.ts` and rendered `block-form.test.ts` cases |
| 6 | `8af81b8` | `e2e/release-countdown-app.spec.ts`: demo cases on desktop and mobile (the sheet, no ticking, ar and en, the row at 320 and 390 px, axe in en and ar, light and dark) and `@real` (a JavaScript-free page, 25 h on the clock, the refresh route) |
| 7 | this one | This ADR and its row, `ARCHITECTURE.md`, `SUPABASE_SETUP.md`, four skills and the changelog entry |
| Review | the commits after it | The Postgres 16 precondition, the cron test over the whole hour, the preview's `Suspense` boundary with e2e case 6, "Wo möchtest du vorab speichern?" on the highlighted card, the measured budgets and the screenshots |

## Deviations from the specification

- **The client-messages exclusion** follows `"!creator.events"`, not `"!creator.portfolio"`: the build plan appends
  exclusions in feature order (§3.2).
- **The row's meta line** keeps its classes: it already wraps since [0097](0097-past-events.md). The badge takes
  `ShowsMark`'s never-cut shape instead of the spec's inner `truncate`, so its words are never cut, and the full words
  stay in `sr-only` either way.
- **The badge's numbers** come from `releaseBadge()` in their own module (with its own test), not from inline calls in
  `BlockRow`.
- **The help paragraph** comes after the past-shows paragraph, which past events had put right after the ticket
  paragraph first.
- **The migration** starts with a precondition block, which the spec did not ask for.
- **The mirror test** reads the newest definitions by name order and also guards the call in `block_turns_between`.
- **`vercel.json`** uses the plain path for both entries, not the spec's fallback with a query.
- **The Vercel plan** counts as Hobby, not Pro (hence the Hobby cron precision note).
- **Manual publishing** landed after the spec was written: the date and the switch are content and wait for Publish.
- **The six Arabic forms** are checked in `release.test.ts` and `release-badge.test.ts`; `parity.test.ts` is
  unchanged.
- **Arabic wording.** The pre-save hint writes Spotify in Latin like Apple Music, and the help paragraph says "إذا كان
  لإصدارك…".
- **The full-screen preview inside a sheet** (found in review, older than this feature). Below the desk width the
  sheet's "Vorschau" opened a dialog that took no taps on a phone (its X could not be pressed) and whose Escape closed
  the sheet too. The page's renderer is a lazy chunk; its first load suspended up to a boundary outside the sheet, so
  React hid the sheet and showed it again after the dialog had opened, which moved the sheet above the dialog in
  Radix's layer stack. `PreviewButton` now holds that first load in its own `Suspense` boundary inside the dialog. The
  e2e reads the page on a phone through the sheet's own preview again (case 1), and case 6 opens it first on a fresh
  load at 390 px with taps and at 1024 px with the mouse: the X is on top and takes the tap, and Escape closes the
  preview only (the next one closes the tooltip its button shows on focus, the one after it the sheet).
- **`ARCHITECTURE.md`** names 12:01 UTC, the entry's real minute, where the spec wrote 12:00.
