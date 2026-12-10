# 0104 — Tour dates from ticket providers

**Status.** Accepted (2026-12-03) for the build; **switched off until E7 is closed** (no `TICKETMASTER_API_KEY` is set
anywhere real). Built in eight slices on lane W1-events, after limits ([0096](0096-bigger-galleries-and-date-lists.md)),
past events ([0097](0097-past-events.md)) and the release countdown ([0099](0099-release-countdown.md)): `3552a8b`
(blocks), `ee31ae3` (SQL), `68f623a` (server), `3a2a0de` (creator pages), `3c65651` (dashboard data), `be319f2` (the
events sheet), `68e7970` (legal, pricing, help) and the tests and documentation of slice 8. The migration
`20261207100000_event_feeds.sql` sorts after every migration on the branch (drafts' `20261204100000` and the release
countdown's `20261205100000` are older) and replaces no function. Builds on [0008](0008-public-page-rendering.md)
(budgets), [0062](0062-black-and-grey-dashboard.md) (the dashboard's palette), [0067](0067-going-live.md) (ISR on `/u`,
blocks filtered twice), [0088](0088-app-sync.md) (the save guard) and [0098](0098-manual-publishing.md) (the published
copy).

**Context.**

- Musicians and comedians keep their dates on a ticket provider already. Typing each one again into an events block
  is the chore creators coming from other link-in-bio products expect to skip. One competitor syncs Ticketmaster dates
  on every plan (its pricing and app code; read as a reference for what exists, nothing taken from it).
- What makes it hard:
  - the page is one JSON document that the editor autosaves; a server job that writes it would be refused by the save
    guard (ADR 0088) or would replace a creator's open edits;
  - creator pages are cached (ISR, 60 s on `/u`) and load nothing from third parties;
  - the provider's quota is shared by every account, and its terms (cache age, attribution, commercial use) are not
    answered yet (E7);
  - Vercel Hobby refuses a deployment whose cron runs more than once a day, and the plan is not confirmed (OD-8);
  - a show the provider lists must end on the page by the same rule as a typed one (ADR 0097).

## Decisions

### The eight the build rests on

1. **Synced dates are their own data, not page content.** `public.event_feeds` holds one row per account, provider and
   artist, with the provider's upcoming shows as a JSON array. The page document holds only the reference
   `feed: { provider, id, name, hidden? }` on an events block. No job ever writes `sites.page`, so the save guard and
   open edits are safe. This replaces the `connections`/`feed_items` pair ARCHITECTURE once planned for events.
2. **Visitors get the merge at render, on the server.** `loadPublicPage` calls `public_event_feeds(handle, stale_days)`
   beside `public_page(handle)` and merges in TypeScript (`withEventFeeds` in `@linkyo/blocks/event-feeds`, a subpath
   export only, never from the package root). `public_page()` is not changed, so this feature collides with none of the
   features that rewrite it.
3. **One provider interface, one provider now.** `FeedProvider` (search, artist, shows, fromLink, linkMatch) has one
   implementation, Ticketmaster's Discovery API v2. The dashboard's words take the provider's name as `{provider}`.
4. **Scheduler: Vercel Cron**, `/api/maintenance/event-feeds` (bearer `CRON_SECRET` or `MAINTENANCE_SECRET`), committed
   **daily at `17 4 * * *`**. A pure-SQL pg_cron job (`linkyo-event-feeds-sweep`, `33 3 * * *`) removes unnamed feeds
   and past shows. pg_net is not used: the key stays in Vercel and never enters the database.
5. **Nothing third-party on creator pages.** Only our server talks to the provider. Visitors get server HTML with
   ticket links, as with typed dates. No provider picture in wave 1.
6. **Free on every plan**, at most 5 connected artists per account (an abuse and quota cap, the same for everyone).
   The cap counts the artists the saved page names plus those connected in the last hour, so disconnecting and saving
   frees a place at once.
7. **The quota is split in SQL**: a sync share (4,000 calls a UTC day), an interactive share (500) and 100 calls per
   account a day. Neither share can use up the other.
8. **While the key is missing**, real builds say "Bald" (coming soon) in the sheet and change nothing else; a pasted
   artist link still becomes an undated show as today. The demo runs on a fictional in-browser provider marked
   "Beispieldaten". Tests use a local stand-in of the Discovery API.

### 1. Feeds are data, not content

- `event_feeds`: `profile_id`, `provider` (`provider_known`: `'ticketmaster'`), `external_id`, `name`, `url`,
  `items` (at most 100, under 200 kB), `items_hash`, `upstream_total`, `status` (`ok`, `error`, `gone`), `fail_count`,
  `last_error`, `synced_at`, `attempted_at`, `next_sync_at`, `claim`, `claimed_until`, `unreferenced_since`,
  `connected_at`; one row per `(profile_id, provider, external_id)`.
- Two counter tables, `event_feed_calls` (the shares per UTC day) and `event_feed_account_calls` (per account and
  day), deleted after 30 days.
- **Not an account connection (I-8).** `event_feeds` is a cache of public tour data keyed by artist. It holds no
  credential: the key is Linkyo's own. Per-account OAuth connections to outside platforms (Instagram, later Twitch or a
  calendar) live in auto-dms' `public.connections`, with tokens in Vault. The dashboard calls this "Künstler verbinden";
  the two are different things and must not share a table.
- **Two providers in one block later (wave 2).** The schema then reads both `feed` and `feeds` (an array, at most 3),
  a preprocess turns a stored `feed` into `feeds: [feed]`, the editor writes only `feeds`, and `page_names_feed` and
  `namedFeeds` read both. No data migration.

### 2. One merge, at render

- `withEventFeeds` merges own and synced shows: date order (own first on a tie), the own show wins on a duplicate (same
  day and city), hidden ones out (`feed.hidden`), ended ones out by ADR 0097's rule, at most `MAX_EVENT_DATES` (100),
  and a feed shown only by the first block that names it (`feedHolder`; a later block says `shownAbove`).
- `public_event_feeds` reads `public_page()`, so every rule of who and what is public applies unchanged (the published
  copy under manual publishing included), and adds the pause check `public_page()` leaves to the app. It hands out no
  `gone` feed and none whose last success is older than `stale_days` (the app passes `FEED_STALE_DAYS` = 14; SQL clamps
  the argument to 1–14, so the terms can shorten the window without a migration).
- Any error of the feed call, a missing function (`PGRST202`) included, leaves the page with its own dates.
- The dashboard merges the same way in the preview (`useFeedMerge`, loaded lazily), and a connected block is never
  dropped from the preview for lack of own dated rows.

### 3. Writes only by the server

- Service-only functions: `event_feed_connect`, `event_feeds_claim`, `event_feed_claim_one`, `event_feed_store`,
  `event_feed_failed`, `event_feed_quota_take`, `event_feeds_sweep`, and the helpers `page_names_feed` and
  `account_names_feed` (does the working copy or the account's `site_releases` row name the feed). Claims and leases
  make every write idempotent: an answer is stored only under its own claim, so overlapping runs never write over each
  other.
- Owners read their own rows and the team (`customers.view`) reads a column list. No client writes.
- `event_feed_failed`: `notFound` makes a feed `gone`; three other failures in a row make it `error` (our own problems,
  `quota`, `rateLimited` and `unauthorized`, do not count); back-off 1, 2, 4, 8, 16, then 24 hours; after `quota`, the
  next UTC day.

### 4. Provider interface

- `features/event-feeds/server/provider.ts` (server only) and `ticketmaster.ts`. The client sends only the search term
  or the artist id, normalises shows (no cancelled or postponed show, no ticket address on a foreign host unless the
  artist's own page can stand in, the venue's zone kept for ADR 0097's follow-up), and hashes them.
- `readShows` (in `provider.ts`) is how the job and "update now" read: `shows`, and when that lists none at all, the
  artist lookup, since the Discovery API answers a removed artist's events with an empty page and only the lookup with
  404 (one more call from the same share; see "Review fixes").
- `config.ts`: `eventFeedsEnabled()` needs Supabase, `TICKETMASTER_API_KEY` and an allowed base. A base other than
  Ticketmaster's own is accepted only on a loopback address and only off Vercel (the test stand-in).
- A second provider is a new implementation, a row in `EVENT_FEED_PROVIDERS` and `FEED_PROVIDER_NAMES`, and the SQL
  check; the messages need no new keys. The checklist is in skill `linkyo-event-feeds`.

### 5. Schedule and capacity

- **Daily now.** `vercel.json` carries `{ "path": "/api/maintenance/event-feeds", "schedule": "17 4 * * *" }`, which
  deploys on every plan (`vercel-crons.test.ts` pins `PLAN = "hobby"`).
- Each run claims 12 feeds at a time, runs 3 calls at once behind 4 starts a second, stops claiming after 45 s and
  takes at most 150: about 100 feeds a run. Pages whose shows changed are revalidated once at the end; a failure or a
  `gone` feed revalidates nothing.
- The dashboard refreshes a named feed older than 8 hours once when it opens (`STALE_REFRESH_HOURS`), and "Jetzt
  aktualisieren" reads one feed at most every 5 minutes (`tooSoon`, failures count too). Active creators therefore see
  fresh dates even on the daily schedule.
- **Hourly later, two ways (OD-8).** Either the entry becomes `17 * * * *` in a separate one-line change once the
  founder confirms Vercel Pro (6-hour freshness for about 600 feeds), or, without depending on the plan, pg_cron wakes
  the same route through wave 2's shared scheduler, `worker_call('/api/maintenance/event-feeds')` (I-4), and the Vercel
  entry stays daily. PLAN's recommendation for OD-8 is the second: no schedule depends on the plan.

### 6. Quota

- Two shares per UTC day in SQL, sync (`SYNC_DAILY_CALLS` = 4,000) and interactive (`INTERACTIVE_DAILY_CALLS` = 500),
  and 100 calls per account a day (`ACCOUNT_DAILY_CALLS`). `event_feed_quota_take` takes both or neither.
- The per-instance limiter is only a burst brake: lookups 30 per account and 60 per address in 10 minutes, connects 10
  per account and 30 per address an hour.
- The numbers assume Ticketmaster's default of 5,000 calls a day and 5 a second, **unverified until E7**; every number
  is in `features/event-feeds/limits.ts`.

### 7. The cap

- `FEEDS_PER_ACCOUNT` = 5. `event_feed_connect` locks the profile row, then counts the account's other feeds that the
  saved page names (working copy or published copy, `account_names_feed`) **or** that were connected in the last
  `FEED_RECENT_MINUTES` (60): an open sheet that is not saved yet, a cancelled try. The artist being connected never
  counts against itself.

### 8. What is shown

- Only upcoming shows that are not cancelled or postponed, each as a ticket link; no sold-out claim from the provider:
  `asItem`, the one way a feed's show reaches a page, sets every synced show "on sale", whatever the feed says (the
  demo's sample shows too). Own dates keep their "few left" and "sold out".
  A text attribution under the list, "Termine von Ticketmaster" (`creator.events.feedSource`).
- Synced shows stop showing 14 days after the last successful read; a feed the provider no longer knows shows nothing.

### 9. Privacy

- Nothing third-party on creator pages. The key is server only, never logged (errors never carry the URL), and the
  static guard and the bundle grep check it. Retention: upcoming shows only (past ones gone at the latest two days after
  their date), a feed deleted 7 days after no page names it, counters after 30 days; deleting an account deletes its
  feeds at once.
- The Datenschutz section is shown while the feature runs (`tourDates`); the AGB paragraph is always there. Both carry
  review markers.

### 10. Plans

- Free on every plan. The pricing line and the help paragraph say "geplant" or stay away until a build has the key.

### 11. Missing key, missing migration, demo

- **No key:** the panel says "Bald", the routes answer 503 `unavailable`, the job 404, pages are unchanged, the help has
  no paragraph and pricing says "geplant". A pasted Ticketmaster artist link still becomes one undated show holding the
  link.
- **No migration:** `GET /api/event-feeds` answers `available: false`, the other routes 503 `unavailable`, the job
  `{ ok: true, skipped: "migration" }`, and pages show their own dates. **The key is set only after the migration** (a
  read-only check, `SUPABASE_SETUP.md`).
- **Demo:** a fictional in-browser provider (three made-up artists, `example.com` ticket links, shows derived from
  `now`), stored in the demo store's own `Db` (`linkyo.demo.v1`, `db.eventFeeds`), marked "Beispieldaten", and the
  connected list says the dates are made up and not from the provider (`app.feeds.sampleDates`, in place of
  `syncedNote`). The preview draws them as real dates would stand on the page, the attribution line included, since the
  page's own code stays as it is. No request leaves the browser, and a connect that cannot be stored is refused, never
  shown as connected.

### 12. Budgets

Planned: creator page code +0 B (the merge runs in server modules) and `/app` first load within the program's 0.6 KB
allowance for this feature (the panel, the merge, the engine and the clients load lazily). Measured: creator pages
+0 B in substance; `/app` first load +2,941 B at slice 8, +942 B after the lane gate moved more behind lazy
boundaries, +941 B after the review fixes, and +943 B on the integration branch after desktop QR (335,311 B). **The
allowance is +1 KB over `3635fd7`**, the build lead's decision recorded in "The lane gate" below and in
[0008](0008-public-page-rendering.md)'s allowances.

### 13. Consequences

- Two RPCs per creator page render (the second calls `public_page` again inside); acceptable at current scale.
- A new pg_cron job, a new Vercel Cron entry, three new tables and a new skill.
- Follow-ups: the hourly schedule (OD-8), Eventim and Bandsintown (`feeds`), a per-show time zone for the end rule, an
  `offsale` state, show pictures through our optimizer, a "new show" trigger for mailings (from `event_feed_store`
  answering `true`, always through the merged list). Done: the line in the team console's customer screen (below).

## E7: the provider's terms (open)

E7 stays open: the founder creates the Ticketmaster developer account and, with the lawyer, answers in writing:

| Question | Answer | Until then |
|---|---|---|
| Is commercial use in a freemium product permitted? | open | the key is not set; the feature stays "Bald" |
| Default quota (believed 5,000 calls a day, 5 a second) | open | `SYNC_DAILY_CALLS` 4,000, `INTERACTIVE_DAILY_CALLS` 500, `SYNC_RATE_PER_SECOND` 4 |
| Maximum cache age (how long fetched data may be shown before a refresh) | open | 6-hour interval when hourly, 14 days at most (`FEED_STALE_DAYS`, shortened without a migration) |
| How long data may be kept at all | open | upcoming shows only, a feed 7 days after no page names it |
| Attribution or branding duties | open | the text line "Termine von Ticketmaster"; a logo only self-hosted and with permission |
| Rules on ticket links (affiliate) | open | links passed unchanged, no parameters added |

When the answers differ, the numbers change in `limits.ts` and this table gets the answers and their date. Then, and
only after the migration's read-only check on the hosted project, the founder sets `TICKETMASTER_API_KEY` in Vercel
(server, production). No commit switches the feature on, and no `NEXT_PUBLIC_` variable exists for it: the browser
learns availability only from `GET /api/event-feeds`.

## Tests

- **Unit (Vitest):** the blocks' merge and rules, the Ticketmaster client against recorded-shape fixtures (the
  fallback to the artist's page for a show whose ticket address is on another host is covered there, not by the
  stand-in), config, quota, the job (fake time), the four routes, limits mirrored in SQL, the panel's states, the demo
  client, the stores. `ticketmaster-mock.test.ts` runs the client against the stand-in on an ephemeral port.
- **pgTAP:** `event_feeds.test.sql`, 152 assertions (cases 1–14 and the drafts cases; `public_page` byte-equal).
- **The stand-in** (`e2e/mocks/ticketmaster.handler.mjs`, started with the other mocks when `E2E_MOCKS=1`, port
  `MOCK_TICKETMASTER_PORT`, default 54397, key `tm-local-test`): isolated per test like the Messages API mock. A
  `@real` test's artists come from its own `tag` (`tm<tag>a` … `tm<tag>f`, "Nachtfalter <tag>" and five more), so the
  desktop and mobile workers never share one and nothing is reset. Every artist has seven events dated from the
  stand-in's clock: +5, +12 twice (a matinee and an evening show in one city), +40 days, and three the app must leave
  out: one cancelled, one with its tickets only on another host, one **two days back** (two days back has ended
  everywhere under the 36-hour rule; yesterday's could still run until 12:00 UTC today, which would make a test depend
  on the hour). Controls per artist: `POST /__tm/:id/fail {status, count}`, `POST /__tm/:id/shows [...]`,
  `GET /__tm/:id/calls`.
- **Demo e2e** (`event-feeds-app.spec.ts`, desktop and mobile): connect from the Add sheet, an own date among the
  synced ones and one hidden, a duplicate removed, disconnect with undo, a pasted artist link, Save rules, a duplicated
  block, every state of the panel with axe in en and ar, light and dark, nothing sideways at 390 px, and no request to
  any host but the app's. `icons-rtl-app` and `console-theme-app` cover the sheet's arrows, the rows' direction and its
  black and grey.
- **Real-mode e2e** (`event-feeds-real.spec.ts`, `@real`, desktop): connect through the sheet and the page's merged
  list; the job's 404 and 200; replaced shows reaching the row and the next visit; three failures (`error`); a gone
  artist; `tooSoon`; `tooMany` and a place freed by disconnect and save; a paused page. Every assertion reads the test's
  own `event_feeds` row, never the job's totals.
- **Stub e2e** (`stub-app.spec.ts`, a real-mode build without a key): merged dates with the attribution, a database
  without `public_event_feeds` still drawing own dates (the stub's `missing` can name one page:
  `"public_event_feeds@<username>"`), and the Add sheet with a pasted artist link keeping today's undated row while the
  panel says "Bald".
- **CI:** the real-mode build gets `TICKETMASTER_API_KEY=tm-local-test` (the privacy policy, pricing and help read the
  switch when built); the real-mode suite gets the same key, `TICKETMASTER_API_BASE=http://127.0.0.1:54397/discovery/v2`,
  `MOCK_TICKETMASTER_PORT=54397` and `CRON_SECRET`. The e-mail step, the `@global` step and the stub build get none.

## Deviations found while testing

- **A saved edit now takes away the keys a block no longer has.** The editor's `update` action merged
  `{ ...block, ...patch }`, so a key the sheet had removed (a disconnected artist, a cleared optional field) stayed on
  the block after Save. The sheet now saves `replacing(source, block)`, which names every removed key as `undefined`,
  and the reducer drops keys the patch sets to `undefined` (`directions/editor/state.ts`; undo brings them back). The
  bug was older than this feature (any cleared `withOptional` field); the demo e2e's disconnect case found it.

## Review fixes (wave 1)

The lane's review (spec and rules lenses) found these; each has a test.

- **The data export reads only the account's rows.** Row-level security lets a team role read other customers'
  sign-ins (`security.view`), subscriptions and invoices (billing) and connected artists (`customers.view`), so
  `exportData` and `signIns` now filter by `profile_id` in the query, not by RLS alone (the invoices and sign-ins
  reads were older than this feature). `supabase-store.test.ts` hands the export two accounts' rows.
- **Gone is found by asking about the artist.** The Discovery API answers an unknown or removed artist's
  `events.json` with an empty page (200); only `attractions/<id>.json` answers 404, so `shows()` alone never reached
  `notFound`. `readShows` (`server/provider.ts`) asks the artist lookup when a read lists no shows at all (no items,
  total 0), with one more call from the same share (the job: `sync`; "update now": the tap's share and the account's
  day). A spent share or a failed lookup stores the empty list, and the next read asks again. The stand-in's 404 now
  answers as the API does: empty events, a 404 lookup.
- **A suspended account calls no provider.** `event_feed_claim_one` answers `inactive` (the route's 403) before it
  looks for the feed, as `event_feed_connect` refuses with `linkyo:inactive` and the job skips paused pages.
- **No inventory claims under a provider's name**, in the merge (`asItem`) and the demo's sample (see "What is
  shown"), and the demo's connected list says its dates are made up (see "Demo").
- **The panel and the search, at 320 px and in Arabic.** Their grids are `grid-cols-1`, so a long artist name or
  message wraps instead of widening the sheet (WCAG 1.4.10); wrapped button rows keep 16 px between them, so a small
  button's touch target (8 px beyond it, above and below) never overlaps the next row's. `event-feeds-app.spec.ts`
  case 10 checks both at 320 px in de and ar (every part of the search row and the result cards inside the panel's
  box; at least 16 px between the wrapped "Jetzt aktualisieren" and "Trennen").
- **One request at a time.** "Verbinden", "Bestätigen" and "Jetzt aktualisieren" ignore a second press (Enter on the
  busy button, a fast second tap) while theirs runs (`one-at-a-time.ts`): each would spend a call of the account's day.
- **Each switch is read once.** The last part of a row switch's name ("auf deiner Seite zeigen") is `hidden`, not
  `sr-only`, so the list's text does not read it before the switch does.
- **The Datenschutz names the show's name** among the stored parts of a show; `texts.test.ts` maps every stored field
  of `feedShowSchema` to the words the notice uses.
- **Rejected: an empty events section in the team editors' preview.** Before the feeds are merged (no
  `EventFeedsProvider`, or while they load), a block that holds only a feed has no dated rows, and both renderers drop
  it through `blocksShownNow` (`withUpcomingShows` answers null), so no heading or empty list is drawn.
  `poster/events.test.tsx` pins it.

## Merge gate (integration branch, 2026-12-03)

The lane merged `claude/amazing-ptolemy-yo5wp5` at `a5000dd` (desktop QR, [0101](0101-desktop-qr.md); the release
countdown was already in `3635fd7`). This migration replaces no function, so nothing was copied; it sorts after
`20261205100000_release_countdown.sql`. Shared files kept both sides (PLAN §3): the messages merged key by key, tour
dates on top of desktop QR in the changelog for 3 December, the help test on `teilen`'s five paragraphs with
`articleKeys`' object parameter, the own-page screen merging feeds beside the owner's QR box.

- **Static checks:** `pnpm lint` (token guard included), `pnpm typecheck`, `pnpm test` (web 3,884 passed and 5
  skipped; `@linkyo/blocks` 590, `@linkyo/tokens` 87, `@linkyo/ui` 51, `@linkyo/config` 84). The markup golden,
  written again with `GOLDEN=write`, is unchanged: no fingerprint moved.
- **Database**, under `flock /tmp/linkyo-db.lock`: `db:reset`, `db:test` (15 files, 1,548 assertions), `db:lint` (no
  schema error), `db:types` (the generated types unchanged). The cross-feature cases: a feed named only in the
  published copy is claimed, counted by the cap and kept by the sweep (drafts × tour dates, `event_feeds.test.sql`);
  ended shows leave by 0097's rule and a block shows at most `MAX_EVENT_DATES` (`event-feeds.test.ts`, `rows.test.ts`);
  a merged page draws tour dates beside a release's countdown (`poster/events.test.tsx`). Schedules: pg_cron
  `linkyo-event-feeds-sweep` `33 3 * * *` (in `ai.test.sql`'s list of jobs), Vercel Cron `/api/maintenance/event-feeds`
  `17 4 * * *` (`vercel-crons.test.ts`).
- **Demo build** with no Supabase variable: budgets green (above), no secret in `.next/static`. Playwright, desktop
  and mobile with axe, on port 3101: `event-feeds-app` (case 10 new), `console-theme-app`, `creator-privacy-app`,
  `dashboard-polish`, `icons-rtl-app`, `poster`, `public-page-app`, `security-headers-app`, `touch-targets`,
  `publishing-app`, `past-events-app`, `long-lists-app`, `release-countdown-app`, `desktop-qr-app`, `app`,
  `nav-panel-app`, `palette-app`: 388 passed, 127 skipped (real-only), 2 failed under three workers and passed alone
  (`desktop-qr-app` A.4's project-page code, `nav-panel-app`'s Arabic dark axe pass); neither touches tour dates.
- **Real build** (local keys, `SUPABASE_SECRET_KEY` at build time, `TICKETMASTER_API_KEY=tm-local-test`, the stand-in
  on its own port): `@real` of `event-feeds-real`, `public-page-app`, `publishing-app`, `past-events-app`,
  `release-countdown-app` and `app-sync-app`, 111 passed. The stub suite (`stub-app`, no key): 52 passed.
- **Screenshots** of the events sheet (search, connected), the page list and "View my page" at 320, 390, 1440 and
  1920 in de and ar (one dark set): Arabic mirrored, no shadow, no underline, the sheet black and grey, nothing cut
  off.

## Budgets

Measured with `node scripts/check-route-budgets.mjs --json` (gzip, 1 KB = 1,000 B) on slice 8's demo build (no
Supabase variable, no key), against the release countdown's merge gate on the integration branch (`3635fd7`, the tree
this lane started from, [0099](0099-release-countdown.md)):

| Budget | Before (`3635fd7`) | After (slice 8) | Change | Note |
|---|---|---|---|---|
| Page code `/u/[username]` (35,000 B) | 32,459 B | 32,462 B | +3 B | no tour-date code in any of its chunks (string search of every page chunk); the build's own variation, as 0099 saw −2 B with no code change |
| Page code `/[locale]/p/[slug]` (35,000 B) | 34,226 B | 34,233 B | +7 B | the same; 767 B left |
| Page code `/u/[username]/[project]`, `/u/[username]/media-kit` | 24,369 B, 29,247 B | 24,369 B, 29,248 B | 0 B, +1 B | the same |
| Page code `/[locale]/p/[slug]/[project]`, `/[locale]/p/[slug]/media-kit` | 27,451 B, 30,684 B | 27,457 B, 30,690 B | +6 B, +6 B | the same |
| First load `/[locale]/app` (350,000 B) | 334,368 B (page 198,115 B) | 337,309 B (page 201,056 B) | **+2,941 B** | over the program's 0.6 KB allowance (PLAN §3.3); the lane gate brought it to +942 B and the review fixes left +941 B, within the +1 KB the build lead decided (below) |
| Supabase chunks in a demo `/app` | 0 | 0 | 0 | the live client uses `fetch` only |
| HTML `/de` (60,000 B) | 55,194 B | 55,323 B | +129 B | the pricing line (estimated 60 B) plus the build's own variation |
| Largest link preview card (300,000 B) | 233,116 B | 233,116 B | 0 | |

- **Where the `/app` bytes were at slice 8** (string search of the first-load chunks, so a list, not a split by
  bytes): the shared rules, the Ticketmaster artist link in `detect.ts`, the demo store's `eventFeeds`, and
  `EventFeedsProvider` with its idle value, the feed clients' loaders and the panel's placeholder. Slices 5 and 6
  estimated about 0.5 KB without a production build; slice 8 was the first measurement.
- **The real-mode configuration** (the stub suite's build: Supabase variables, no key) measured `/u` 32,461 B,
  `/[locale]/p/[slug]` 34,231 B, `/[locale]/app` 337,260 B (page 201,007 B), HTML `/de` 56,330 B and the same largest
  card. CI's "Route budgets (real accounts)" step runs on the build with the test key, where only the privacy policy,
  pricing and help words differ.
- **Editor route** (not budgeted): the panel, the search, the rows and the sample data load when an events sheet first
  shows the panel; the engine and the merge when the page names a feed, an events sheet opens or a preview asks.

### The lane gate: +2,941 B to +942 B, and the +1 KB decision

PLAN §3.3: a lane over its allowance moves code into a lazy chunk before it merges. Measured on compile builds of the
demo (`next build --experimental-build-mode=compile`, the same `/app` numbers as a full build: 334,368 B at
`3635fd7`) and then with `check-route-budgets.mjs` on a full build: **`/[locale]/app` 335,310 B (page 199,057 B),
+942 B**.

- **The cause was mostly not the code itself.** A chunk loaded later that imports a module of the first load makes
  Turbopack cut the first load's shared chunk into more, smaller chunks, which compress worse: the panel's chunk
  imported its placeholder from `feed-panel-lazy.tsx`, and through it `site-context` and `feed-context`. Padding a
  first-load module with 3.4 KB of code did not do this; one such import did, at about 1.3 KB.
- **What moved.** The panel imports nothing of the first load: `FeedPanelLazy` hands it the page's blocks, the create
  index, the feeds and the client loader as props, and its placeholder is `panel-skeleton.tsx` (−1,260 B). The engine
  imports nothing of it either: the provider hands in the account store and the session's token, and
  `startFeedEngine` / `loadFeedClient` in `feed-engine.ts` pick the demo or the live client in that chunk. The
  panel's disconnect icon comes straight from `lucide-react` instead of a new meaning in `@linkyo/ui`'s icon registry,
  which every first load carries, and `ticketmasterArtist` moved from `detect.ts` to `event-feeds.ts` (together
  −540 B). The provider's idle value (`READING`) went to `feed-panel-lazy.tsx`, its only reader: `useEventFeeds()` is
  undefined until the engine is in (−125 B).
- **What is left** (each module's share of its chunk: the chunk's gzip with and without it, against `3635fd7`):
  `EventFeedsProvider`, `useEventFeeds` and `useFeedMerge` 435 B (when feeds are wanted, the context); `detect.ts`
  119 B (every Ticketmaster country host, the artist id); `rules.ts` 93 B (`hasFeedBlock`, `feedKey` and
  `FEED_PROVIDER_NAMES` for the provider, the poster's events section and the row's badge, and the limits the schema,
  panel and clients read: Turbopack keeps a module's used exports together, even when only a later chunk reads them);
  the editor's update that can take a key away and `withDatedShows` 80 B; the demo store's feed methods with their
  export and delete entries 68 B; the row's summary 42 B; the provider's mount 14 B; and the bundler's own reshuffle
  (Radix's `use-size` moved into the shared chunk, about +40 B net, and four other chunks +75 B).
- **Decided (2026-12-03, by the build lead, not the owner): the allowance is +1 KB over `3635fd7`.** The rest runs
  on the first screen (the page list's mark and summary, the editor's update, the preview's merge, the demo's export).
  Moving the limits out of `rules.ts`, the artist id out of `detectLink` and the provider's engine wiring into a lazy
  component would have saved an estimated 230 B and still left about 110 B over the 0.6 KB, at the cost of `rules.ts`
  as the one home of limits and of `detectLink`'s tested contract, which stays as it is. The extra 0.4 KB comes from
  PLAN §3.3's slack (about 2.9 KB of the program's `/app` allowances unused), and the dashboard and event-feeds skills
  already planned "+1 KB".
- **After the review fixes** (a full demo build of the lane, `check-route-budgets.mjs --json`): `/[locale]/app`
  **335,309 B (page 199,056 B), +941 B**, 59 B inside the allowance, 14,691 B left of 350,000 B. The fixes live in
  the panel's lazy chunk (the panel, the search, the rows, `one-at-a-time.ts`), the merge's lazy chunk (`asItem`),
  server code and the live store, none on the first screen. `/u/[username]` 32,460 B, `/[locale]/p/[slug]` 34,226 B,
  HTML `/de` 55,326 B, the largest card 233,116 B; no Supabase chunk in a demo `/app`.
- **On the integration branch** (the lane merged with desktop QR, [0101](0101-desktop-qr.md); a full demo build with
  no Supabase variables, `check-route-budgets.mjs --json`, all budgets green). Before: `3635fd7` and the integration
  head `a5000dd`; after: the merged tree.

  | Budget | `3635fd7` | `a5000dd` | After | Change over `3635fd7` |
  |---|---|---|---|---|
  | First load `/[locale]/app` (350,000 B) | 334,368 B | 334,366 B | 335,311 B (page 199,058 B) | **+943 B**, 57 B inside the +1 KB; 14,689 B left |
  | Page code `/u/[username]` (35,000 B) | 32,460 B | 32,460 B | 32,459 B | −1 B (chunk names) |
  | Page code `/[locale]/p/[slug]` (35,000 B) | 34,226 B | 34,225 B | 34,226 B | 0 B; 774 B left |
  | HTML `/de` (60,000 B) | 55,194 B | 55,194 B | 55,326 B | +132 B: the pricing line for tour dates (as at slice 8, +129 B) |
  | Largest link preview card (300,000 B) | 233,116 B | 233,116 B | 233,116 B | 0 B |
  | Supabase chunks in a demo `/app` | 0 | 0 | 0 | |

  No `sk-ant-`, `sk_test_`, `whsec_` or `TICKETMASTER` in `.next/static` of the demo or the real build.

## Follow-up: the team console's line (2026-12-10)

A customer's Overview names, in the panel "Seite", the artists the account connected (`facts.tourDates`), in the
order they were connected, each with its state when it is not being read: "(wird gerade nicht gelesen)" for
`error`, "(nicht mehr bei Ticketmaster)" for `gone`. Support answers "my dates are missing" from it.

- **Real accounts** read `public.event_feeds` in the browser under the policy that was already there ("team reads
  event feeds", `customers.view`) and its column grant: `provider, external_id, name, status`, filtered by
  `profile_id` and ordered by `created_at`. Never the shows, the error code or the job's bookkeeping
  (`customers/tour-dates.ts`, `TEAM_FEED_COLUMNS`; its test compares the grant). No migration, no new function.
- A role without `customers.view` asks nothing (the screen is closed to it anyway). A database without the table
  (`missingInDatabase`) leaves the line out; any other failure shows a dash with "Konnte nicht geladen werden" for
  screen readers, never "Kein Künstler verbunden".
- **Demo:** the accounts in this browser (`deviceEventFeeds`, `db.eventFeeds`); a sample customer has none.
- The line is read-only: the team neither connects nor disconnects an artist for a customer.
- Tests: `customers/tour-dates.test.ts`; `e2e/admin.spec.ts` ("a customer's Overview names the artists …", en and ar
  with axe).
