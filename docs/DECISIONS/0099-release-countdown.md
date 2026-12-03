# 0099 — A release countdown on the music block

**Status.** Accepted (2026-12-03) on lane A of the wave-1 build plan, where the feature "release-countdown" was built in
seven slices after past events ([0097](0097-past-events.md)); this file is written by the seventh. It takes effect when
the lane merges into the integration branch; that merge's gate adds its measured budgets and its run under "Budgets".
The migration keeps its reserved stamp `20261205100000` (build plan §4.1, after manual publishing's `20261204…`).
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
     `public.pages_due_refresh(timestamptz, timestamptz, text)` exist (build plan §4.2 rule 6).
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
- Hobby may run a daily entry at any minute of its hour. `5 23 * * *` therefore runs between **23:05 and 23:59 UTC**.
- That is still after Berlin's midnight in both seasons: midnight is 23:00 UTC in winter (CET) and 22:00 UTC in summer
  (CEST), so the run falls between 00:05 and 00:59 in winter and between 01:05 and 01:59 in summer. No change is
  needed.
- A 22:xx UTC entry would run before midnight in winter, so 23:05 is the one time that is always after it.
- `vercel-crons.test.ts` holds this: every minute from 23:05 to 23:59 UTC on a winter day and a summer day is already
  the next day in Berlin, and 22:05 UTC in winter is still the same day.
- Each run looks back 26 hours, so a late run still covers its day turn, and the 12:01 entry (also anywhere up to 12:59)
  covers it again. Overlaps only drop a page twice.
- How many entries the plan allows is the founder's confirmation (build plan OD-8, §4.3).

## Budgets

Expected, from the build plan's allowances (§3.3: release 0 B on creator pages and on `/app`). The base numbers are
those of manual publishing's merge ([0098](0098-manual-publishing.md)), the tree this lane started from.

| Budget | Base | Expected change | Why |
|---|---|---|---|
| Page code `/u/[username]` (35,000 B) | 32,461 B | **0 B** | `cards.tsx`, `poster/release.ts` and `@linkyo/blocks/release` are imported only by server components on these routes; `release-imports.test.ts` keeps them out of every client module the renderer reaches |
| Page code `/[locale]/p/[slug]` (35,000 B) | 34,226 B (774 B left) | **0 B** | the same; this feature uses none of the headroom |
| HTML of creator pages and `/de` (60,000 B) | 55,196 B on `/de` | **0 B** | `creator.release` is excluded from the creator and site groups, and `app.release` and `app.fields` are not in `SITE`; `client-messages.test.ts` checks that both groups ship byte-identical JSON to a catalogue without the release words, in de, en and ar |
| Website words in Arabic (`SITE`, 9,000 B) | 8,976 B | **0 B** | as above |
| First load `/[locale]/app` (350,000 B) | 334,339 B | **≈ 0 B** | the helpers come only from the `@linkyo/blocks/release` subpath, imported by the Page screen (its own route, through `release-badge.ts`), the lazy edit sheet and the lazy preview; Home imports none of them |
| Dashboard words (the `app` group takes every namespace) | — | **≈ +0.5 KB** gzip | `app.release`, the four `app.fields` keys, the keywords and the help paragraph; no budget |
| Lazy client chunks that hold the renderer (dashboard preview, team previews, AI draft phone, playground phone, sign-up thumbnail) | — | < +1 KB gzip each | the two helper modules; in no first load |
| Largest link preview card (300,000 B) | 233.1 KB | 0 | unchanged |

**Measured:** added by the merge gate. It runs `node scripts/check-route-budgets.mjs --json` on demo builds before and
after the merge: both creator routes byte-equal in page code, `/app`'s first load within +1 KB. Its numbers go here and
into [0008](0008-public-page-rendering.md)'s table of the build program.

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
- **The e2e on phones** checks the page through "View my page" after Save. On a phone the full-screen preview opened
  from inside a sheet ignores taps (its content has `pointer-events: none`, and Escape closes the sheet as well). That
  defect predates this feature and is named for a fix with its own test.
- **`ARCHITECTURE.md`** names 12:01 UTC, the entry's real minute, where the spec wrote 12:00.
