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
- `event_feed_seen` (since `20261211100000_event_feed_seen.sql`): which shows each feed has listed and when first, for
  the new-show mark and a later mailing (see "Follow-up: new shows").
- **Not an account connection (I-8).** `event_feeds` is a cache of public tour data keyed by artist. It holds no
  credential: the key is Linkyo's own. Per-account OAuth connections to outside platforms (Instagram, later Twitch or a
  calendar) live in auto-dms' `public.connections`, with tokens in Vault. The dashboard calls this "Künstler verbinden";
  the two are different things and must not share a table.
- **Two providers in one block later (wave 2).** The schema then reads both `feed` and `feeds` (an array, at most 3),
  a preprocess turns a stored `feed` into `feeds: [feed]`, the editor writes only `feeds`, and `page_names_feed` and
  `namedFeeds` read both. No data migration.

### 2. One merge, at render

- `withEventFeeds` merges own and synced shows: date order (own first on a tie), the own show wins on a duplicate (same
  day and city), hidden ones out (`feed.hidden`), ended ones out (own shows by ADR 0097's rule; synced ones at the end
  of their day at the venue, `feedShowEnded`, see "Follow-up: a show's own time zone"), at most `MAX_EVENT_DATES`
  (100), and a feed shown only by the first block that names it (`feedHolder`; a later block says `shownAbove`).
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
- Owners read their own rows and the team (`customers.view`) reads a column list. No client writes. The same holds for
  `event_feed_seen`, which `event_feed_connect` and `event_feed_store` write and `event_feeds_sweep` trims (see
  "Follow-up: new shows").
- `event_feed_failed`: `notFound` makes a feed `gone`; three other failures in a row make it `error` (our own problems,
  `quota`, `rateLimited` and `unauthorized`, do not count); back-off 1, 2, 4, 8, 16, then 24 hours; after `quota`, the
  next UTC day.

### 4. Provider interface

- `features/event-feeds/server/provider.ts` (server only) and `ticketmaster.ts`. The client sends only the search term
  or the artist id, normalises shows (no cancelled or postponed show, no ticket address on a foreign host unless the
  artist's own page can stand in, no show that has ended at its venue, the venue's zone kept only when the end rule
  trusts it: `venueZone`), and hashes them.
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

- Only upcoming shows that are not cancelled or postponed, each as a link to the provider's page; no stock claim from
  the provider: `asItem`, the one way a feed's show reaches a page, sets every synced show "on sale", whatever the feed
  says (the demo's sample shows too). Own dates keep their "few left" and "sold out".
  A text attribution under the list, "Termine von Ticketmaster" (`creator.events.feedSource`).
  **Amended 2026-12-11** (decided by the build lead, carrying out the §13 follow-ups the owner asked for; see
  "Follow-up: an offsale state"): a show the provider lists as `offsale` stays on the page with its link, but a neutral
  arrow named "Mehr Infos" stands where the ticket badge stood. This reverses the literal wording of the `46ca385`
  review fix ("each as a ticket link") only in that an offsale show loses the ticket symbol; it never adds a claim: the
  page still says nothing about stock, a sale date or the provider's word, and the row's status stays "on sale".
- Synced shows stop showing 14 days after the last successful read; a feed the provider no longer knows shows nothing.

### 9. Privacy

- Nothing third-party on creator pages. The key is server only, never logged (errors never carry the URL), and the
  static guard and the bundle grep check it. Retention: upcoming shows only (past ones gone at the latest two days after
  their date), a feed deleted 7 days after no page names it, counters after 30 days; deleting an account deletes its
  feeds at once. Which shows a feed has listed and when first (`event_feed_seen`) go by the same date rule, with the
  feed and with the account (see "Follow-up: new shows").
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
- A new pg_cron job, a new Vercel Cron entry, three new tables and a new skill (a fourth table, `event_feed_seen`, came
  with the new-show follow-up).
- Follow-ups: the hourly schedule (OD-8), Eventim and Bandsintown (`feeds`), show pictures through our optimizer, a
  "new show" trigger for mailings (always through the merged list). Done: the line in the team console's customer
  screen, and a per-show time zone for the end rule (both below; the instant awaits the owner's confirmation). **Done:
  the new-show signal (`event_feed_seen`) and the creator's mark; open: the mailing that reads it** (its contract is in
  "Follow-up: new shows"; not from `event_feed_store` answering `true`, which a sweep, a moved show or an empty read
  also makes true). **Done: an `offsale` state** (the page keeps the show and its link without the ticket promise; the
  sheet names the provider's word, "rescheduled" too; see "Follow-up: an offsale state"); **open from it:** a sale's
  start date on the page (`sales.public.startDateTime`, not read or stored), and what a rescheduled show does when the
  creator's own entry still has the old date (today the own entry wins as a duplicate whenever the address matches; the
  sheet says so, the page shows the own date).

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
- **pgTAP:** `event_feeds.test.sql`, 156 assertions (cases 1–14 and the drafts cases; `public_page` byte-equal; four
  for the provider's word on a stored show, "Follow-up: an offsale state");
  `feed_show_zones.test.sql`, 136 assertions (a synced show's end in SQL and the refresh that follows it, below);
  `event_feed_seen.test.sql`, 67 assertions (new shows, below).
- **The stand-in** (`e2e/mocks/ticketmaster.handler.mjs`, started with the other mocks when `E2E_MOCKS=1`, port
  `MOCK_TICKETMASTER_PORT`, default 54397, key `tm-local-test`): isolated per test like the Messages API mock. A
  `@real` test's artists come from its own `tag` (`tm<tag>a` … `tm<tag>f`, "Nachtfalter <tag>" and five more), so the
  desktop and mobile workers never share one and nothing is reset. Every artist has seven events dated from the
  stand-in's clock: +5, +12 twice (a matinee and an evening show in one city), +40 days, and three the app must leave
  out: one cancelled, one with its tickets only on another host, one **two days back** (two days back has ended
  everywhere under the 36-hour rule; yesterday's could still run until 12:00 UTC today, which would make a test depend
  on the hour). Every event carries its venue's zone (`dates.timezone`: the country's unless a test names one, and a
  fraction of a day is hours, so `-10 / 24` is the UTC date of ten hours ago). Controls per artist:
  `POST /__tm/:id/fail {status, count}`, `POST /__tm/:id/shows [...]` (`timezone` a string or left out),
  `GET /__tm/:id/calls`.
- **Demo e2e** (`event-feeds-app.spec.ts`, desktop and mobile): connect from the Add sheet, an own date among the
  synced ones and one hidden, a duplicate removed, disconnect with undo, a pasted artist link, Save rules, a duplicated
  block, every state of the panel with axe in en and ar, light and dark, nothing sideways at 390 px, and no request to
  any host but the app's. `icons-rtl-app` and `console-theme-app` cover the sheet's arrows, the rows' direction and its
  black and grey.
- **Real-mode e2e** (`event-feeds-real.spec.ts`, `@real`, desktop): connect through the sheet and the page's merged
  list; the job's 404 and 200; replaced shows reaching the row and the next visit; three failures (`error`); a gone
  artist; `tooSoon`; `tooMany` and a place freed by disconnect and save; a paused page; a show whose day has ended at
  its venue (Kiritimati) neither stored nor drawn beside one that has not (Pago Pago); a show the stand-in adds after
  the connect marked "New" after "Update now" (case 10); an offsale and a rescheduled show (case 11). Every assertion
  reads the test's own `event_feeds` row, never the job's totals.
- **Stub e2e** (`stub-app.spec.ts`, a real-mode build without a key): merged dates with the attribution, a database
  without `public_event_feeds` still drawing own dates (the stub's `missing` can name one page:
  `"public_event_feeds@<username>"`), the Add sheet with a pasted artist link keeping today's undated row while the
  panel says "Bald", and a page naming the second sample artist (`stub-zonen`) drawing Pago Pago and Hamburg but not
  Kiritimati, in de and in ar (mirrored, the Latin city names in their own direction).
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
  shown"), and the demo's connected list says its dates are made up (see "Demo"). Still true after "Follow-up: an
  offsale state", which only takes the ticket symbol off a show the provider lists as not on sale.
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

The lane rules that grew out of this gate (integration branch, the lock for the local stack, ports per lane) are
written down for every later lane in [LANES.md](../LANES.md) (2026-12-19, programme phase G.9).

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
  imports nothing of it either: the provider hands in the account store and the session's token, and `startFeedEngine`
  / `loadFeedClient` in `feed-engine.ts` pick the demo or the live client in that chunk. The panel's disconnect icon
  comes straight from `lucide-react` instead of a new meaning in `@linkyo/ui`'s icon registry, which every first load
  carries, and `ticketmasterArtist` moved from `detect.ts` to `event-feeds.ts` (together −540 B). The provider's idle
  value (`READING`) went to `feed-panel-lazy.tsx`, its only reader: `useEventFeeds()` is undefined until the engine is
  in (−125 B). *Since 2026-12-24 ([0137](0137-what-a-page-loads-first.md)):* the panel comes with the form, in the one
  file of the sheets that add and edit a block (`features/app/sheets.tsx`), and `SiteFeedPanel` (`site-feed-panel.tsx`)
  hands it all of this. In a file of its own it was missing in a sheet opened offline, and took the whole view with it.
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

## Follow-up: a show's own time zone (2026-12-11)

A synced show whose provider names its venue's IANA zone leaves visitors' pages at **local midnight after its date
there**, not 36 hours after the date's UTC midnight: a Berlin show at 00:00 in Berlin (23:00 UTC in winter) rather
than 13:00 the next day. Typed shows, and synced shows without a zone the rule trusts, keep
[0097](0097-past-events.md)'s 36 hours unchanged. It ships switched off with the rest of the feature (E7 stays open; no
key, no flag, no new variable).

- **The instant is a recommendation awaiting the owner's confirmation.** Local midnight at the venue, no grace, typed
  shows unchanged. It is one of OD-1's options ([0097](0097-past-events.md) §1, whose own answer still awaits the
  owner), recorded here and next to OD-1 as the build's recommendation; the owner's confirmation and its date are to be
  added to both lines. Reasons: 0097 has no grace (its extra hours are a cost of not knowing the zone); a ticket link
  sells before the show; and a grace into the next morning would push zones west of UTC−12 + grace past the 36 hours
  the refresh relies on.
- **What depends on the instant** (to change together if the owner picks another one, such as a grace period, or
  declines the zone):
  - the rule: `feedShowEnd` and `EARLIEST_END_HOURS` in `event-feeds.ts`; `feed_show_end` and, if the earliest end
    moves, `feeds_turn_between`'s band, in a new migration (never by editing `20261210100000_feed_show_zones.sql`);
  - their tests: `feed-end.test.ts`, `event-feeds.test.ts`, `ticketmaster.test.ts`, `public-page.test.ts`,
    `sample.test.ts`, `feed-end-sql.test.ts`, and `feed_show_zones.test.sql`'s literal cases and refresh windows;
  - the words: the last sentence of `help.articles.bloecke.tourDates` in de, en and ar promises that a Ticketmaster
    date leaves "as soon as its day has ended there": reword it for another instant, remove it if the owner declines;
  - the go-live check: step 8a in `docs/SUPABASE_SETUP.md` (Berlin at 23:00 UTC, Kiritimati at 10:00 UTC);
  - e2e: the cases that expect Kiritimati's show gone ten hours after its UTC date began (`stub-app.spec.ts` with the
    stub's `stub-zonen` in `e2e/stub/supabase-stub.mjs`, de and ar; `event-feeds-real.spec.ts` case 8) and the help
    paragraph's case (`event-feeds-real.spec.ts` case 9); the stand-in's notes in linkyo-event-feeds;
  - the docs: [0097](0097-past-events.md) (OD-1's line, §2 and §6), [0099](0099-release-countdown.md)'s note on the
    23:05 entry, `ARCHITECTURE.md`, `docs/SUPABASE_SETUP.md`'s refresh section, the `docs/DECISIONS/README.md` rows of
    0097 and 0104, and the skills linkyo-event-feeds, linkyo-supabase, linkyo-qa-release, linkyo-creator-dashboard and
    linkyo-poster-template.
- **Midnights a clock change skips or repeats** resolve as Postgres' `timestamp AT TIME ZONE` does, on both sides: a
  skipped midnight ends at the moment of the change (America/Santiago 2025-09-06 → 2025-09-07 04:00 UTC; the Azores
  2025-03-29 → 2025-03-30 01:00 UTC; Samoa's skipped 2011-12-30: the 29th ends 2011-12-30 10:00 UTC), a repeated one at
  the later instant (Havana 2025-11-01 → 2025-11-02 05:00 UTC, an hour after the first midnight; accepted and mirrored).
- **The clamp.** The end is held to [`eventDayEnd` − 26 h, `eventDayEnd`], that is from 10:00 UTC on the day (the end
  of the day in UTC+14) to 12:00 UTC the next day (UTC−12, 0097's 36 hours; `EARLIEST_END_HOURS` = 10). So a synced
  show never ends later than under 0097. No real zone reaches the clamp: every zone Node lists, and every name of
  Postgres' that the pattern lets through, ends inside it on every day of 2027 before clamping (both sweeps are tests).
  It guards odd input only: local mean time before standard time (Manila before 1845, UTC−15:56, clamped to the late
  bound; Metlakatla before 1867, UTC+15:13, to the early one).
- **Which zones are trusted** (`VENUE_ZONE_PATTERN`, one text for JavaScript and POSIX regular expressions, at most 64
  characters): `Etc/GMT+0` to `Etc/GMT+12`, `Etc/GMT-0` to `Etc/GMT-14`, or `Area/Location[/Sub]` of letters, `_` and
  `-`. Not abbreviations (`PST`: Intl reads Los Angeles with its summer time, Postgres a fixed UTC−8), not POSIX
  strings (`EST5EDT`, `Foo/ABC+15`, which Postgres reads as offsets), not `Etc/GMT+13` (tzdata has none). Beyond the
  shape, TypeScript needs Intl to know the zone (`venueZone`), and SQL catches a name it does not know in an exception
  block; either way the show keeps the 36 hours. The Ticketmaster client stores `dates.timezone` only when both
  `feedShowSchema` and `venueZone` accept it. The stored schema's regex is unchanged, so an older row with a zone the
  rule ignores keeps working, by the 36 hours.
- **Locale and host zone play no part.** The formatter is pinned (`en-US`, Gregorian calendar, Latin digits, `h23`), so
  an Arabic or Persian browser gets the same numbers; an answer that is not a finite number falls back to the 36 hours.
  An explicit `timeZone` never reads the host's zone.
- **Where it lives.** `feedShowEnd`, `feedShowEnded`, `venueDayEnd`, `venueZone`, `VENUE_ZONE_PATTERN` and
  `EARLIEST_END_HOURS` in `@linkyo/blocks/event-feeds`, not in `events.ts`, which the dashboard loads first
  (`shows.ts`, `block-form.tsx`); the upper bound is `eventDayEnd`, so 36 stays one constant. Not in the package's
  index. Used by the merge (`withFeed`, `withEventFeeds`, `feedView`: visitors' pages, the dashboard preview, the feed
  panel) and by `normalizeShows` (a show that ended at its venue is not stored, and the feed's hash changes when one
  leaves). Merged items carry no zone, so the visitors' second trim (`blocksShownNow`, 36 hours) is never earlier and
  never brings back what the merge left out. An own show on the day and in the city of a synced show that ended stays
  by its own rule and is no longer a duplicate of it (by design: typed shows are unchanged).
- **Who drops a synced show, and when:**

  | Where | By | When |
  |---|---|---|
  | A visitor's render (`toPublicPage`) | the merge, at the render's `now` | every render (ISR 60 s / 300 s) |
  | The cached copy of a page | `pages_due_refresh` → `feeds_turn_between` → `feed_show_end` | the 12:01 and 23:05 UTC runs, 26-hour window each: venues at UTC+1 to UTC+11 by the 23:05 run on the date, UTC+12 to UTC+14 by the 12:01 run on the date, UTC+0 and west by the 12:01 run the next day ([0099](0099-release-countdown.md)) |
  | `event_feeds.items` | `normalizeShows` | the feed's next sync |
  | The dashboard preview and the feed panel | the merge in the browser | every render, by the browser's zone data |

  Before this change `pages_due_refresh` never looked at synced shows, not even under the 36 hours: a cached page lost
  one only when it was rendered again for another reason. Now it also lists a page when a feed it names (the shown copy,
  `page_names_feed`; not a `gone` feed) has a show whose end lies in the window. `feeds_turn_between` asks only the days
  whose end can fall in it (from the UTC date of `since − 36 h` to that of `until − 10 h`) and computes each end once
  (a lateral subquery with `offset 0`). Each `feed_show_end` opens a subtransaction (its exception block); measured
  about 4.4 µs a call locally. `pg_timezone_names` was not used to validate names: it reads every zone file on each
  call (about 10 ms).
- **Parity, measured.** Node 22.23.5 (ICU 78.3, tz 2026e) against the image `supabase/config.toml` names
  (`supabase/postgres:17.11.0.006`): the 552 names of `pg_timezone_names` that match the pattern, every day from
  2026-01-01 to 2028-12-31, 604,992 pairs. **603,728 are identical; 1,264 differ by exactly one hour**, all in
  America/Winnipeg, Canada/Central, America/Rainy_River and America/Inuvik from 2026-11-01, Postgres the later (Inuvik's
  2026-11-01 ends 06:00 UTC in Node, 07:00 UTC in Postgres): a rule change one zone database has and the other not yet.
  Intl knows every name Postgres lets through, and neither side has an unclamped end outside the range. The plan's
  earlier figures (Postgres 16 with Debian's zone data, 418 zones identical, 18 legacy names unknown to Postgres) came
  from the wrong image and are withdrawn, and with them the claim that SQL is never earlier than TypeScript.
  The hosted database's side is recorded at go-live step 8a: `feed_show_end('2026-12-05', 'America/Winnipeg')`, locally
  `2026-12-06 06:00:00+00` in Postgres and `05:00` in Node; hosted: _to be added with its date and server version_.
  Either answer is accepted (below).
- **What holds instead.** Every end, on either side, lies in [D 10:00 UTC, D+1 12:00 UTC]. The runs at 12:01 and
  23:05 UTC (each anywhere in its hour on Hobby) are about 11 to 14 hours apart, any two in a row less than 26 hours,
  and each looks back 26 hours, so every instant lies in the windows of the next two runs. A skew between the two zone
  databases, in either direction, of up to the gap between two runs (about 11 hours at the least; the real ones are an
  hour) is caught by a later run; the worst case stays what it was: a cached page showing an ended show until the run
  after D+1 12:01 UTC. A visitor's render follows the server's Node, never the browser's data.
- **The preview may differ from the page.** The dashboard preview and the feed rows use the browser's zone data. Where
  it differs from the server's (a recent rule change, as Winnipeg's above), a synced show leaves the preview about an
  hour before or after the page. [0097](0097-past-events.md)'s "server, browser and SQL agree to the millisecond" now
  holds for typed shows only (`events.ts` says so).
- **Help.** One sentence at the end of `help.articles.bloecke.tourDates` in de, en and ar, naming Ticketmaster's dates
  (own dates keep the rule in `body[4]`); that paragraph shows only while tour dates run.
- **Go-live.** A read-only check on the hosted project before the key is set (`docs/SUPABASE_SETUP.md`, step 8a), and a
  note of the hosted Postgres' zone data (Winnipeg's end, recorded under "Parity, measured"; any answer is accepted).
- **Tests.**
  - `packages/blocks/test/feed-end.test.ts`: past and `Etc/GMT` cases under TZ=UTC, Pacific/Kiritimati and
    America/Adak; fallbacks; the clamp reached; the end 1 ms before and at the instant; every Node zone × every day of
    2027 before clamping; run again by `vitest.config.ts` with ar-EG and fa-IR as the default language (Arabic-Indic
    digits, the Persian calendar).
  - `event-feeds.test.ts` (the merge at the venue's end, the own show beside an ended synced one, no zone in merged
    items, nothing new in the index), `schema-event-feed.test.ts`, `ticketmaster.test.ts` (Kiritimati at 10:00 UTC,
    `Etc/GMT+12` at 12:00 UTC the next day, untrusted zones not stored, the hash), `ticketmaster-mock.test.ts` (the
    stand-in's `timezone`), `public-page.test.ts`.
  - `apps/web/src/features/creator/feed-end-sql.test.ts`: reads the newest `feed_show_end` and `feeds_turn_between`
    (the pattern, the 26 hours, the 36- and 10-hour band) and runs `feed_show_zones.test.sql`'s literal cases through
    `feedShowEnd`. Those cases are `Etc/GMT` or days before 2026, so a newer zone database on either side cannot break
    CI. `public-page-anatomy.test.ts` holds the new call in the newest `pages_due_refresh`.
  - `supabase/tests/feed_show_zones.test.sql` (136 assertions): the literal cases under the session zones UTC,
    Pacific/Kiritimati and America/Los_Angeles; the fallbacks; the unclamped sweep; privileges; and
    `pages_due_refresh`'s windows (a Berlin show, the same show without a zone, a Kiritimati one beside rows
    that do not parse, a feed the page does not name, a `gone` one, a published copy, a suspended account).
  - e2e (written; the lead runs them): `stub-app.spec.ts` (the `stub-zonen` sample artist, de and ar with axe),
    `event-feeds-real.spec.ts` case 8, and its case 9 (the help paragraph with this sentence in de, en and ar, the
    Arabic mirrored with Ticketmaster in `<bdi>`, axe, screenshots at 320 and 1440 px with `TM_SHOTS=<dir>`).
- **Budgets.** Nothing was added to a module the dashboard loads first: `events.ts`, `rules.ts` and `schema.ts`
  changed in comments only. The rule is in `event-feeds.ts`, which `/app` loads lazily (the edit sheet, the feed
  engine). Measured with `check-route-budgets.mjs --json` on a full demo build (with the team console's tour-dates line,
  2026-12-10): `/[locale]/app` **335,321 B** (page 199,068 B), 47 B inside the +1 KB over `3635fd7`. A first try that
  put the console's demo reader in `local-store.ts` measured 335,380 B (12 B over) and moved it to the console's module. On the server, about 13 µs per synced show (Node 22, one formatter per zone), at most about 7 ms for five
  feeds of 100 shows.
- **Not changed:** `public_page()`, `public_event_feeds()`, `event_feeds_sweep`, `sites.page`, retention, the privacy
  policy, and the time of a show (still ignored). Rollback: the migration's header (`pages_due_refresh` as
  `20261204100000_manual_publishing.sql` has it, then drop the two functions) and `eventEnded` in place of
  `feedShowEnded` in the merge and the client, plus the words, checks, cases and docs under "What depends on the
  instant" above.

## Follow-up: new shows (2026-12-11)

When a read of a connected artist lists a show the feed never listed before, Linkyo remembers when it first read it,
and the events sheet marks such a show **"Neu"** for a week. The same record is the signal a later mailing ("new show
near you") will read; nothing here sends anything. It ships switched off with the rest of the feature (E7 stays open;
no key, no flag, no new variable).

- **Why a record of its own.** `event_feed_store` answering `true` says only that the stored list changed: a moved time
  or venue does that, so does every sweep that trimmed an ended show (it clears `items_hash`), and so does an empty read
  (a spent share, a lookup that failed after an empty page; `readShows` can store `[]`) followed by the full list
  again. None of those is a new show. Only "an id this feed never listed" is.
- **The table** (`20261211100000_event_feed_seen.sql`): `event_feed_seen` — `feed_id` (→ `event_feeds`, on delete
  cascade), `show_id` (`EVENT_FEED_ID`'s pattern), `show_date` (`YYYY-MM-DD`), `first_seen_at`, `at_connect`; one row
  per `(feed_id, show_id)`; an index on `show_date` for the sweep. Row-level security: owners read the rows of their own
  feeds, the team with `customers.view` reads all; `select` on the five columns to `authenticated`; no client writes.
  No fan data, no visitor data.
- **Who writes it** (each function copied whole from `20261207100000_event_feeds.sql` and extended; signatures,
  security definer, empty `search_path` and grants unchanged; no new function, so the eight entry points stay eight):
  - `event_feed_connect`: every show of the connect read, `at_connect` true. The tour as it stands when an artist is
    connected is never new.
  - `event_feed_store`: only when the stored hash differs from the previous one (an unchanged read is the cheap path it
    was), every listed show the feed never listed, `at_connect` false, first seen now.
  - **A list cut at the provider's page.** The provider is asked for one page of 100 shows (`MAX_EVENT_DATES`, the
    page's cap too). For an artist with more upcoming shows (a long-running musical, a comedian's big tour), each read
    holds the next 100, and as the earliest end, a show on sale for months enters the list at its end: without a rule
    it would be "new" almost every day, on the page (with no own dates every synced show is shown) and in a later
    mailing. So when the previous read was cut (its `upstream_total` above 100), `event_feed_store` records every show
    the feed never listed that is dated **on or after two days before that list's last date** as `at_connect` true
    (never new): the provider may have listed it beyond the cut. Two days, not "after the last date": one day's shows
    can be split at the cut (a matinee listed, the evening not), and the provider may order by an instant whose venue
    days lie a day either side of UTC. A show added within the list's earlier dates is new as before. When the previous
    list holds no date (an empty read between, which stores total 0, or a list the sweep emptied), the latest date the
    feed's rows remember stands in for its end and this read's total says whether it is cut; with neither, every show
    the read adds is never new. `at_connect` therefore means "never new", not only "listed at the connect". The `100`
    is mirrored (`limits.test.ts` against `MAX_EVENT_DATES`; `ticketmaster.test.ts` pins the page size). The demo's
    sample never has more than a few shows, so `noteSeen` has no such rule.
  - A row that exists keeps `first_seen_at` and `at_connect` for good, on a store and on a reconnect alike; **only
    `show_date` follows the provider** (a moved show). The design said "on conflict do nothing"; following the date
    keeps a postponed show's row from being swept at its old date and the show from then reading as new.
  - The migration's one-time backfill: every existing feed's stored shows as `at_connect` (first seen at the
    migration's time).
  - `event_feeds_sweep` deletes the rows of shows dated before its cutoff (yesterday, UTC), the one it trims stored
    shows by, so a row is kept no longer than its show. Rows go with their feed (the 7-day orphan sweep, a disconnect)
    and with the account (the foreign key). `FEED_SWEEP_DAYS` stays `interval '7 days'` once.
- **What counts as new:** a row with `at_connect` false whose `first_seen_at` lies within `FRESH_DAYS` (7,
  `limits.ts`). The routes pass the bound; SQL holds no copy (no mirror test). The mark goes after a week without any
  write.
- **The routes.** `GET` and `POST /api/event-feeds` and `POST /api/event-feeds/sync` answer each `FeedState` with
  `fresh: string[]`, its new show ids in the order of its shows. `readFresh` (`server/fresh.ts`) reads them in the same
  request with the client that acts as the signed-in account (row-level security), through the foreign key
  (`SEEN_COLUMNS`: `show_id, event_feeds!inner(provider, external_id)`), filtered by the feed's `profile_id` (the team
  may read every account's rows), `at_connect` false and `first_seen_at` ≥ now − `FRESH_DAYS`; `toFeedState(raw,
  fresh)` keeps the feed's own ids that it still lists. Any error, a database without the table included
  (`missingInDatabase`), answers `fresh: []`: the sheet shows no mark rather than no dates. `GET` reads both at once,
  the sync route reads them beside the row, the connect after `event_feed_connect` (a reconnect within the week keeps
  the shows that were new).
- **Always through the merged list.** The panel marks only `freshOnPage(state, view, holds)`: the new shows `feedView`
  puts on the page (kind "shown": not hidden, not a duplicate of an own show, not past the cap, not ended at the
  venue), and only in the block that holds the feed (`holdsFeed`: `feedHolder` over the page with the draft in place,
  so the block is switched on, within its schedule and the first shown one that names the artist). A block switched
  off or scheduled for later still lists its rows (so they can be switched), unmarked and without the count line; a
  later block shows `shownAbove` and no rows. A show marked new is a show a visitor sees.
- **The mark** (feed panel, a lazy chunk): the `@linkyo/ui` Badge, `size="sm"`, `tone="primary"` (`bg-selected
  text-selected-fg`, the console palette under `data-console`; no palette or `tint-*` class), in the row under its place.
  It is the switch's accessible description (`aria-describedby`); the switch's name stays day, place and "auf deiner
  Seite zeigen" (WCAG 2.5.3). Under the count line, `app.feeds.freshCount` ("Ein neuer Termin in den letzten 7 Tagen");
  after "Jetzt aktualisieren" the status line adds `app.feeds.freshArrived` ("Ein Termin ist neu.") to `refreshed` when
  the read changed the shows and brought new ones to the page (an unchanged read says only `unchanged`, even if the
  daily job brought a new show meanwhile). In de, en and ar (Arabic with all six forms); no message names the provider.
- **Demo.** Each `DemoFeed` keeps `seen` (`{ id, date, firstSeenAt, atConnect }`) in the demo store's own record, so
  its export and account deletion cover it. The demo client writes it as the functions do (`noteSeen`: a connect as at
  connect, a read adds unseen ids as not at connect, dates follow the listing, entries of shows dated before yesterday
  go; only when something changed) and works out `fresh` the same way (`freshIn`). An entry from before counts as all
  seen at connect. The sample tour never adds a show (its ids are fixed, only its dates follow the clock), so **the
  demo marks none**: it never invents a new date to show the mark. The demo e2e checks there is none; real-mode case 10
  shows the mark.
- **The mailing's contract (open).** A later mailing reads `event_feed_seen` rows with `at_connect` false in its own
  window (not necessarily `FRESH_DAYS`), checks each show again **through the merged public page at send time**
  (`toPublicPage` / `withEventFeeds`: on the page now, not hidden, not a duplicate, not ended, the page public and not
  paused), and keeps **its own record of what it sent**: `event_feed_seen` is not a send log, and nothing marks a row as
  sent. It never mails a show from `event_feeds.items` directly. Consent, unsubscribing, fan data and the provider's
  terms (E7) are its own decisions.
- **Known limits.**
  - A show Ticketmaster re-issues under a new id reads as new: to Linkyo it is a new id.
  - A show moved to a later date more than a day after its old date had passed (the sweep forgot its row) reads as new
    when it is listed again.
  - A feed that cannot be read records nothing until it reads again; a show listed and withdrawn between two reads is
    never seen.
  - For an artist with more than 100 upcoming shows, a show announced after the end of the list Linkyo reads (or
    within its last two days) is never marked new: it cannot be told from one that was listed beyond the cut. A show
    beyond the cut that moves to an earlier date inside the list reads as new.
- **Privacy and export.** The Datenschutz (`tourDates`, German only) says that Linkyo keeps, for each connected artist,
  which dates it has read and when it first read them (the date's id and day, the time), so the creator sees new dates,
  and deletes them at the latest two days after the date; the retention line says the same. The export of a real
  account lists each connected artist's `seenShows` (`{ id, date, firstSeenAt, atConnect }`), scoped to the account
  through the feed in the query; a database without the table lists none. The demo's export holds `seen` in its feeds.
- **Go-live.** The migration sorts after `20261210100000_feed_show_zones.sql` and needs only
  `20261207100000_event_feeds.sql` (its first statement refuses otherwise). App and database may go live in either
  order: the routes read a missing table as nothing new, and the replaced functions keep their answers. A read-only
  check is step 8b in `docs/SUPABASE_SETUP.md`.
- **Tests.**
  - `supabase/tests/event_feed_seen.test.sql` (82 assertions): the table, its checks and policies; a connect as at
    connect; a store adds only ids never listed, as not at connect; a re-listed id keeps its first sighting while its
    date follows; an unchanged read writes nothing; an empty read then the full list makes no old id new; a lost claim
    and rows that do not parse write nothing; a reconnect keeps what was seen; who reads (owner, another owner, the
    team with and without `customers.view`, a visitor) and that nobody but the server writes; the replaced functions'
    contract; a cut list (100 of 150: the show that enters at its end is never new, one added in the middle is, the
    two-day edge, an empty read between, then a whole list whose added show is new); the sweep (before yesterday gone; yesterday and today kept; the next read after the hash reset makes
    nothing new); a feed's and an account's deletion. The backfill statement was run by hand on the local database in
    a rolled-back transaction (two feeds, odd entries, a duplicate id, run twice); the test file cannot reach it.
  - Unit: `rows.test.ts` (`freshByFeed`, `toFeedState` with `fresh`, `SEEN_COLUMNS` against the grants),
    `server/fresh.test.ts`, the three routes' tests, `client.test.ts`, `demo-client.test.ts` (`noteSeen`, `freshIn`,
    `seenOf`, the store), `feed-panel.test.ts` (`freshOnPage`, `holdsFeed`: a block switched off, scheduled for later
    or over marks nothing), `feed-rows.test.tsx` (the badge and its `aria-describedby`, in German and Arabic),
    `feed-messages.test.ts` (16 plurals), `limits.test.ts` (also the `100` of the cut rule), `supabase-store.test.ts`
    (the export),
    `legal/texts.test.ts`.
  - e2e (written; the lead runs them): `event-feeds-real.spec.ts` case 10 (connect without a mark; the stand-in adds a
    show after the +40 one; "Update now"; exactly that row marked, its switch described and named as before, the count
    line, the status line, the rows in `event_feed_seen`, axe on the sheet; then the sheet again in de and ar at 320
    and 1440 px: the mark, the description and the count line in that language, Arabic right to left, nothing past
    the window's edges, axe, screenshots with `TM_SHOTS`) and `event-feeds-app.spec.ts` case 8 (no
    mark in the demo). The stub's Supabase (`e2e/stub/supabase-stub.mjs`) answers `event_feed_seen` as a missing table,
    like `event_feeds`.
- **Budgets.** Nothing was added to a module the dashboard loads first but types (`DemoFeed.seen` and `DemoSeenShow` in
  `local-store.ts`: 0 B of JavaScript). The mark, the count line, the announcement and `holdsFeed` are in the feed
  panel's chunk (it uses `feedHolder`, which that chunk already imported from the `event-feeds` subpath), the
  parsing of `fresh` in the live client's, the demo logic in the demo client's, `FRESH_DAYS` in `limits.ts` (imported by
  lazy chunks and server code only), the export in the Supabase store's own chunk. Measured with
  `check-route-budgets.mjs --json` on a full demo build (2026-12-11): `/[locale]/app` **335,319 B** (page 199,066 B),
  2 B less than before, 49 B inside the +1 KB.
- **Rollback:** the migration's header (the three functions as `20261207100000_event_feeds.sql` has them, then drop the
  table), and in the app `fresh` out of `FeedState` with what reads and shows it.

## Follow-up: an offsale state (2026-12-11)

A show Ticketmaster lists as `offsale` stays on the page and keeps its link, but no longer promises tickets: a neutral
arrow named "Mehr Infos" ("Details", "التفاصيل") stands where the ticket badge stood. The page never says anything
about stock, a sale date or the provider's word. The events sheet tells the creator what the provider said, for
`rescheduled` too. Decided by the build lead, carrying out the §13 follow-ups the owner asked for; it ships switched off
with the rest of the feature (E7 stays open: no key, no flag, no new variable).

- **What Ticketmaster says.** An event's `dates.status.code` is one of the words the Discovery API's documentation
  lists (`onsale`, `offsale`, `canceled`, `postponed`, `rescheduled`) without defining them, and the answer carries no
  figure of what is left. `offsale` can mean that the public sale has not started, that it has ended (sold out, closed
  before the show), or that tickets are sold elsewhere; Linkyo cannot tell which. Linkyo reads no other field for this
  (not `sales.public`, not a price range).
- **What Linkyo says.** Nothing in words on the page. It keeps the show (it is a real date, and before a sale starts it
  is the one fans look for) and its link (the provider's page states the real situation), and drops only what would be
  untrue in some of those cases: the ticket symbol and the word "Tickets" as the link's picture. In the sheet, in the
  creator's language and with the provider's name in `<bdi>`: "Laut Ticketmaster beim letzten Abruf nicht im
  Verkauf." and, only for a shown row whose show the page visitors get shows now, "Deine Seite verlinkt die Show,
  verspricht aber keine Tickets."; for a rescheduled show "Laut Ticketmaster verlegt; das Datum hier ist das neue." or,
  for a duplicate whose own entry (matched by its ticket address) has another day, "Laut Ticketmaster auf dieses Datum
  verlegt; dein eigener Eintrag nennt noch den 3. Dezember." (the day with its month written out: it closes the
  sentence, and most short German months end in a full stop, which would end it in "3. Dez..").
- **Options weighed.**
  - Keep the ticket badge on every synced show (the `46ca385` wording): it promises tickets the provider says are not
    on sale. Rejected.
  - Leave an offsale show out: loses a real date, most often one whose sale is about to start. Rejected.
  - Mark it "sold out" or "not on sale" on the page: a stock or sale claim under the provider's name, wrong for a sale
    that has not started. Rejected (the "No inventory claims" review fix stands).
  - Show the sale's start ("Vorverkauf ab …") from `sales.public.startDateTime`: a timing claim from data Linkyo neither
    reads nor stores, which moves; left open as a follow-up.
  - Chosen: keep show and link, take only the promise away. `rescheduled` changes nothing on the page: the date the
    provider lists is the new one.
- **Data.** `FeedShow` (`@linkyo/blocks/event-feeds`) has `providerStatus?: "offsale" | "rescheduled"`, set by the
  Ticketmaster client only for those two codes, read in any letter case (cancelled and postponed are left out as
  before, in any case too); `status` stays `"onsale"` for every stored show. `feedShowSchema` keeps the two words and
  drops any other value (`.optional().catch(undefined)`), keeping the show; `rows.ts` and the live client's `asShow`
  keep the key; the demo's sample never has it (`sample.test.ts`). **No migration:** `event_feeds.items` is `jsonb`, no
  SQL function reads or rebuilds a show's keys beyond `id`, `date` and `timezone` (`event_feed_store`,
  `public_event_feeds`, the sweep and `event_feed_seen` pass or read `id` and `date`; `feeds_turn_between`, which
  `pages_due_refresh` calls, reads `date` and `timezone`), and pgTAP pins that a show with the word is stored, handed to visitors and kept by
  the sweep unchanged.
- **The hash.** `feedHash` reads `providerStatus` last and only when present, so every show without it hashes byte for
  byte as before (`ticketmaster.test.ts` writes the old key order out): deploying makes no stored feed look changed. A
  feed whose shows carry a word hashes differently at its next read, is stored once, and its pages are refreshed; until
  that read its page shows the ticket badge as before.
- **The mark.** `asItem` adds `offsale: true` to a synced item's `source` (type `MergedSource`; nothing else, the word
  itself never reaches a page) only for an offsale show. `promisesTickets(item)` (`@linkyo/blocks/feed-source`, a
  subpath of a few lines with type-only imports, re-exported by `@linkyo/blocks/event-feeds`): false for a sold-out
  row and for a row whose `source.offsale` is true. The Poster's `EventRow` asks it; a row that promises
  no tickets and is not sold out keeps `EventLink` with its address and its press feedback, and draws the arrow
  (`ArrowUpRight`, mirrored in Arabic by the icon registry) in a `border-creator-line-strong` circle, `text-creator-fg`,
  named `creator.events.details`. Gallery, Stage and Mosaic draw only the `/directions` sample pages (never a merged
  feed) and carry a pointer to `promisesTickets`.
- **Forging.** `offsale` is no key of `eventItemSchema`, so any parse of a stored page drops it, and
  `withoutStoredSources` drops a stored `source` whole before every merge (public pages parse, then strip, then merge;
  the dashboard's preview strips and merges when the page names a feed). The four places that draw a stored page
  without that path: the team's full-screen preview and `StaticPhone` (a member's local draft or a prepared page) and
  the AI review's phone (the working copy as "before") now drop stored sources (`withoutStoredSources`, from
  `@linkyo/blocks/feed-source` like the Poster's `promisesTickets`, never from the merge); the sign-up's draft thumbnail builds its page from pasted links
  (`buildTryPage`), which never makes an events item with a `source`, so it only says so in a comment. What a forged
  mark could still do, on its owner's own screen only (an unparsed working copy whose page names no feed): take a
  ticket badge away. It can never add a claim. `providerStatus` itself is written only by the server (`event_feeds`
  has no client writes) from the provider's answer.
- **The sheet.** `FeedRows` takes the feed's `provider` and `onPage`: the ids `shownOnPage` (`feed-panel.tsx`) finds
  shown on the page visitors get now. That page is `livePage` (`live-page.ts`), which `SiteFeedPanel` reads in the
  sheet's chunk and hands down: publishing's own `shownPage(doc, site.release)` (the published copy while manual
  publishing is on, with a block switched off since hidden as ADR 0098's "hide wins" has it, else the saved page; the
  rule itself, not a copy, since `release.ts` is on the first load already and the sheet's chunk reaches it), without
  the blocks the team hid (`hide_block`, as `public_page()` drops them, so the next block naming the feed holds it),
  and offline while the page is paused, the team took it off the web (`unpublish`, `suspend`) or the team's answer
  (`useMyModeration`, asked only in the creator's own editor once the block names an artist) is not in: unknown counts
  as hidden. `shownOnPage` answers none while offline or the feed is gone, never read or stale, none when the live
  copy of the block is missing, does not name the feed or does not hold it (`feedHolder`), else what that copy's merge
  shows. So an unsaved switch, an unpublished change, a paused page or a decision of the team never makes the sheet
  say "your page links to it". A hidden or
  duplicate row says only the provider's word. Each note (`text-small font-regular text-fg-secondary`, id `<row>-note`)
  joins the new-show mark in the switch's `aria-describedby`; the switch's name stays day, place and "auf deiner Seite
  zeigen" (WCAG 2.5.3); a duplicate has no switch. The own entry's day comes from `FeedView.ownDates` (the merge's
  address match, set only when no own show with that address is on the synced show's day). Keys `offsaleRow`,
  `offsaleOnPage`, `rescheduledRow`, `rescheduledOwnDate` after `duplicateNote` in `FEED_KEYS` and in all three
  catalogues; no plurals (the Arabic count stays 16).
- **Words in the browser.** `creator.events.details` reaches every group that draws a merged Poster in the browser
  (`app`, `admin`, `design`, `directions`: `/app/preview`, the editor's phone, the team's screens); creator pages draw
  rows on the server, and the `creator`, `site` and `auth` groups never carry it (`client-messages.test.ts`), which is
  right because no row there has the mark.
- **Privacy and terms.** The Datenschutz's list of a stored show's parts adds "Status der Veranstaltung"
  (`texts.test.ts` maps `providerStatus` to it). The AGB's § 3 sentence ("zeigen wir sie so, wie der Dienst sie
  liefert") stays: the page now follows the provider's listing more closely than before, and the sentence's
  disclaimer is unchanged (the lawyer's review marker stays). The export of a real account lists connected artists
  without their shows (as before), so there is nothing to add; the demo's sample has no word to export.
- **Known limits.** Linkyo reads the word at each read: the daily job (`17 4 * * *`; hourly only after OD-8), the
  refresh when the dashboard opens on a feed older than 8 hours (`STALE_REFRESH_HOURS`), and "Jetzt aktualisieren". So a
  sale that starts between two reads keeps the arrow until the next one, up to about a day. A rescheduled show whose own entry keeps the old
  date stays a duplicate when the ticket address matches, and the page shows the own (old) date; the sheet says so.
  A rescheduled show matched only by day and city (another address) is not a duplicate once its day moves, so both
  dates show. A failed read of the team's decisions counts as nothing decided (`useMyModeration`, as everywhere in the
  dashboard), so after such a failure a block the team hid could still be called linked; the team's decision applies
  to what visitors get either way. A decision taken while the sheet is open is read at the sheet's next opening.
- **Tests.** `ticketmaster.test.ts` (the fixture's `offsale` and `rescheduled` keep their word; letter case; codes that
  pass nothing; the hash identity and change), `ticketmaster-mock.test.ts` (the stand-in's artist `f`, the one no other
  case there uses: on sale, offsale, rescheduled, cancelled), `packages/blocks` (`asItem` marks only an offsale show and
  stays idempotent, `promisesTickets`, a parse and `withoutStoredSources` dropping a stored mark, `ownDates`; the schema
  keeping the two words and dropping others), `rows.test.ts`, `client.test.ts`, `feed-rows.test.tsx` (each note by kind
  and page, the description order with the new-show mark, the name unchanged, en and ar), `feed-panel.test.ts`
  (`shownOnPage`; `livePage` against publishing's `shownPage` for working and published pairs, hide wins, a block the
  team hid, a page taken off the web, an answer not in yet), `public-page.test.ts` (the mark through `toPublicPage`'s
  whole path, on the offsale show alone, and a stored mark dropped), `poster/events.test.tsx` (the link kept, the arrow named in en, de and ar and mirrored, no
  "Tickets", nothing about stock, other rows byte for byte as before), `sample.test.ts`, `client-messages.test.ts`,
  `legal/texts.test.ts`, `feed-messages.test.ts` (the new keys in every language); pgTAP 4 in `event_feeds.test.sql`;
  e2e (written; the lead runs it): `event-feeds-real.spec.ts` case 11 (the stand-in lists one show on sale, one offsale,
  one rescheduled; connect and save; the row keeps the words; the German creator page and `/de/app/preview` keep the
  offsale show as a link with "Mehr Infos" and no "Tickets", the others "Tickets", nothing about stock, no
  `MISSING_MESSAGE`; the sheet's notes in de and ar at 320 and 1440 px as the switches' descriptions, names unchanged,
  nothing past the window's edges, axe; an Arabic page with "التفاصيل" mirrored; axe on the pages; screenshots
  `offsale-sheet-{de,ar}-{320,1440}.png` and `offsale-page-{de,ar}-{320,1440}.png` with `TM_SHOTS`).
- **Budgets.** Nothing was added to a module the dashboard loads first. The merged types and `ownDates` are in
  `@linkyo/blocks/event-feeds` (lazy). `promisesTickets` and `withoutStoredSources` moved to `@linkyo/blocks/feed-source`
  (a few lines, type-only imports): the Poster (`poster/events.tsx`), `DraftPhone` and the team's two preview screens
  import that, so no Poster carries the merge. The Poster is drawn in the browser in a lazy chunk on `/app` (the
  editor's preview), statically in the first load of `/[locale]/app/preview` (`OwnPageScreen`), `/[locale]/app/build`
  and `/[locale]/app/proposals/[id]` (`DraftPhone`), and in the lazy Poster chunks of the website's try-phone (idle
  preloaded on the home page), sign-up's draft thumbnail and the `/directions` preview pane: each of these gains only
  `feed-source` and the arrow's icon, never `event-feeds` (a static import walk from those routes no longer reaches it;
  `/[locale]/app` reaches neither). `feedShowSchema`'s one line is in `schema.ts` (not on `/app`'s first load); the
  notes and `shownOnPage` are in the feed panel's chunk; `livePage` (`live-page.ts`) and the team's decisions
  (`moderation-state.ts`, not on `/app`'s first load; its own imports are) are in the sheet's chunk; the live client's
  check in its own. The `app` group's words grow by the five new keys in the page's language (HTML, not JavaScript).
  Creator pages draw the Poster on the server (+0 B of page code). Measured with `check-route-budgets.mjs --json` on a full demo build (2026-12-11),
  against the new-show commit: `/[locale]/app` **335,322 B** (+3 B, 46 B inside the +1 KB over `3635fd7`); page code
  `/u/[username]` 32,459 B and `/[locale]/p/[slug]` 34,224 B (−1 B each). Routes without a budget whose first load
  draws the Poster: `/[locale]/app/preview` 494,060 B (+135 B), `/[locale]/app/build` 565,639 B (+178 B),
  `/[locale]/app/proposals/[id]` 553,088 B (+176 B); the team's `/[locale]/admin/creators/[slug]` +722 B (its edit
  sheet already reached the merge).
- **Rollback:** take `providerStatus` out of `ordered()` and `normalizeShow` (stored shows keep the key harmlessly until
  their next read; their hash changes once), and the arrow out of `EventRow`.
