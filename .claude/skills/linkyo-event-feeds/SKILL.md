---
name: linkyo-event-feeds
description: How Linkyo's tour dates from ticket providers work and how to change them safely (ADR 0104) - the event_feeds cache keyed by artist, the merge at render, the provider interface and the Ticketmaster client, quota and cap in SQL, the daily job and the sweep, the events sheet's feed panel, the demo's sample provider, the local Discovery API stand-in, and the checklist for adding a provider (Eventim, Bandsintown). Use when touching features/event-feeds/**, features/app/event-feeds/**, app/api/event-feeds/**, app/api/maintenance/event-feeds, @linkyo/blocks/event-feeds, the feed field of the events block, the app.feeds.* or creator.events.feedSource messages, help.articles.bloecke.tourDates, the event_feeds, feed_show_zones or event_feed_seen migrations (feed_show_end, feeds_turn_between, pages_due_refresh's synced-show part, the new-show record), a synced show's end (feedShowEnd, feedShowEnded, venueZone), new shows (fresh, FRESH_DAYS, the "Neu" mark, a mailing about new shows), or TICKETMASTER_* variables.
---

# Linkyo tour dates (event feeds)

A creator connects an artist at a ticket provider to an events block; the provider's upcoming shows then appear on
the page beside the creator's own dates, without typing them. The decision record is
[ADR 0104](../../../docs/DECISIONS/0104-event-feeds.md); its "eight the build rests on" say why each part is the way
it is. **The feature is switched off until E7 (the provider's terms) is closed.**

## Rules that never bend

- **E7 stays open until the founder closes it.** Never set `TICKETMASTER_API_KEY` anywhere real (Vercel, a preview,
  `.env` committed), never write a commit that switches the feature on, never add a `NEXT_PUBLIC_` variable for it.
  The browser learns availability only from `GET /api/event-feeds` (`available`). Without the key, real builds say
  "Bald" in the sheet and change nothing else.
- **Feeds are data, never page content.** `public.event_feeds` holds the shows; the page document holds only
  `feed: { provider, id, name, hidden? }` on an events block. No job, route or migration ever writes `sites.page`
  (the save guard of ADR 0088 and open edits stay safe).
- **An event feed is not an account connection (I-8).** `event_feeds` is a cache keyed by account, provider and
  artist; no OAuth, no token, no account at the provider. Per-account OAuth (Instagram and the like) is auto-dms'
  `public.connections`; never put a provider token in `event_feeds`, never store an artist cache in `connections`.
- **Only our server talks to the provider.** Creator pages load nothing from a third party and set no cookie: visitors
  get server HTML with ticket links, as with typed dates. No provider picture in wave 1. The key is server only and
  stays in Vercel (pg_net is not used, the key never enters the database).
- **One merge, at render.** `loadPublicPage` reads `public_event_feeds(handle, stale_days)` beside `public_page(handle)`
  and merges in TypeScript (`withEventFeeds` from `@linkyo/blocks/event-feeds`, a subpath export: never from the
  package root, so no other import of `@linkyo/blocks` carries it). `public_page()` is not changed by this feature.
  The dashboard's preview uses the same merge (`mergedPreview`), so it never shows a synced show visitors would not
  (the one accepted gap, a mark forged into one's own working copy, is under the offsale rule below).
- **Synced shows end at the end of their own day at the venue** (`feedShowEnd` / `feedShowEnded`: local midnight
  after the date in the show's IANA zone, never later than ADR 0097's 36 hours, never earlier than the end of the day
  in UTC+14; ADR 0104, "a show's own time zone"). Without a zone the rule trusts (`venueZone`), like typed ones: 36
  hours after the date's UTC midnight. Typed shows never get a zone. A feed's dates are shown by one block only
  (`feedHolder`: the first shown events block that names it).
- **A synced show promises tickets only when the provider sells them** (ADR 0104, "Follow-up: an offsale state").
  `ticketmaster.ts` keeps a show whose `dates.status.code` is `offsale` or `rescheduled` (read trimmed, any case) and
  stores the word as `providerStatus`, the show's last key (absent otherwise, so the hash of every other show is
  unchanged); `cancelled` and `postponed` stay out. Every synced row keeps `status: "onsale"` and its link. `asItem`
  marks an offsale show's `source` with `offsale: true` at render only; renderers ask `promisesTickets(item)` (false
  for `soldout` or that mark) and draw a neutral arrow named `creator.events.details` ("Mehr Infos") instead of the
  ticket badge. The page never says sold out, not yet or no longer. The mark is a type, never in `eventItemSchema`: a
  parse strips it and `withoutStoredSources` drops a stored `source` whole, so no page a visitor or the team sees can
  carry a forged mark. One gap is accepted (ADR 0104, "Forging"): the dashboard's own previews draw the unparsed
  working copy, and when it names no feed `useFeedMerge` hands it back unchanged, so a mark forged into one's own
  working copy can take a ticket badge away on one's own screen; it can never add a claim. Keep the parse and the strip
  on every other path that draws a stored page. `rescheduled` changes nothing on the page; the events sheet says
  the date is the new one. The demo's sample never carries a provider status. `promisesTickets` and
  `withoutStoredSources` live in `@linkyo/blocks/feed-source` (a few lines, type-only imports; re-exported by
  `event-feeds`): the Poster and the screens that strip a stored page (the team's previews, the AI review's phone) import that subpath, never the merge, so no
  Poster chunk (the website's try-phone, sign-up's thumbnail, `/app/preview`, `/app/build`, `/app/proposals/[id]`)
  carries `event-feeds`.
- **The end rule stays out of the dashboard's first load.** It lives in `event-feeds.ts` (lazy), never in `events.ts`
  or `rules.ts`; its formatter is pinned (`en-US`, Gregorian, Latin digits, `h23`) so an Arabic or Persian browser
  reads the same numbers, and anything not finite falls back to the 36 hours.
- **A show is new only by `event_feed_seen`, and only on the page.** New means: a read after the connect listed its id
  for the first time, in the last `FRESH_DAYS` (ADR 0104, "Follow-up: new shows"). Never derive it from
  `event_feed_store` answering `true` (a sweep, a moved show or an empty read make that true too), and mark or mail
  only what the merged list puts on the page, in the block that holds the feed (`freshOnPage(state, view,
  holdsFeed(…))`: never in a block switched off, out of its schedule or below the holder; a mailing checks again
  through `toPublicPage` when it sends and keeps its own record of what it sent). Nothing in the app sends anything
  about a new show.
- **Free on every plan, at most 5 artists per account** (an abuse and quota cap, the same for everyone).
- **The demo never claims "saved" when nothing was saved:** a connect the demo store cannot keep is refused.
- **Original work only.** A competitor syncs Ticketmaster dates; nothing of its code, words or pictures is used.

## Map

| Part | Where |
|---|---|
| Block field, merge, holder, names | `packages/blocks/src/event-feeds.ts` (subpath `@linkyo/blocks/event-feeds`; `FeedShow.providerStatus`, `MergedShow`, `FeedView.ownDates`); `packages/blocks/src/feed-source.ts` (subpath `@linkyo/blocks/feed-source`: `MergedSource` (the render-only `offsale` mark), `promisesTickets`, `withoutStoredSources`, for drawing code); `EVENT_FEED_PROVIDERS`, `FEED_PROVIDER_NAMES`, `EVENT_FEED_ID` in `rules.ts`; the `feed` and `source` fields in `schema.ts` |
| A synced show's end | `event-feeds.ts`: `feedShowEnd`, `feedShowEnded`, `venueDayEnd`, `venueZone`, `VENUE_ZONE_PATTERN`, `EARLIEST_END_HOURS` (upper bound `eventDayEnd`); SQL twin `feed_show_end(day, zone)` and the refresh's `feeds_turn_between` in `20261210100000_feed_show_zones.sql`; `feed-end-sql.test.ts` compares them |
| Numbers | `apps/web/src/features/event-feeds/limits.ts` (interval 6 h, 5 per account, 60 min recent, 14 days stale, 7 days sweep, shares 4,000 / 500 / 100 a day, job batch 150, chunk 12, 3 in flight, 4 a second, 45 s budget, 300 s lease, 300 s gap for "update now", 8 s timeout, refresh on open after 8 h, a show new for 7 days (`FRESH_DAYS`, passed, not mirrored)); `limits.test.ts` compares the SQL mirrors |
| Rows from the database | `features/event-feeds/rows.ts` (`FEED_COLUMNS`, parsing every show with `feedShowSchema`; `SEEN_COLUMNS`, `freshByFeed` and `toFeedState(raw, fresh)` for new shows), `types.ts` (`FeedState.fresh`) |
| New shows | `20261211100000_event_feed_seen.sql` (table `event_feed_seen`; `event_feed_connect`, `event_feed_store` (with the cut-list rule) and `event_feeds_sweep` replaced), `server/fresh.ts` (`readFresh`: the account's new shows, as the account; a missing table reads as none), the three dashboard routes (`fresh` on every `FeedState`), `feed-panel.tsx` (`freshOnPage`, `holdsFeed`, the count line, the status line's `freshArrived`), `feed-rows.tsx` (the "Neu" badge, the switch's `aria-describedby`), `client.ts` (`fresh` parsed), `demo-client.ts` (`noteSeen`, `freshIn`, `seenOf`; `DemoFeed.seen`), the export in `supabase-store.ts` (`seenShows`), the Datenschutz in `legal/texts.ts` |
| Provider | `server/provider.ts` (`FeedProvider`, `FACTORIES`, `providerFor`), `server/ticketmaster.ts` (Discovery API v2 client; `PROVIDER_STATUSES` maps the status codes it keeps), `server/config.ts` (`ticketmasterBase`, `eventFeedsEnabled`), `server/unavailable.ts` (`FeedUnavailable`, the only error a provider throws), fixtures in `server/__fixtures__/` |
| Quota | `server/quota.ts` over `event_feed_quota_take` (shares `sync` and `interactive` plus the account's day; both or neither) |
| Job | `server/sync.ts` (`runDueFeeds`), `app/api/maintenance/event-feeds/route.ts` (GET for Vercel Cron, POST for manual runs; 404 without `CRON_SECRET`/`MAINTENANCE_SECRET`, in a demo build and without the key; 200 `skipped: "migration"` while the table is missing) |
| Dashboard routes | `app/api/event-feeds/route.ts` (GET the account's feeds, POST connect), `lookup/route.ts` (search or a pasted artist link), `sync/route.ts` ("update now" and refresh on open); all bearer only, 404 in a demo build |
| Creator page | `features/creator/public-page.ts` (`loadPublicPage` merges), `creator.events.feedSource` ("Termine von …" under the dates); Poster's `EventRow` (`directions/poster/events.tsx`) asks `promisesTickets` and names the arrow `creator.events.details` |
| Dashboard | `features/app/event-feeds/`: `feed-context.tsx` (provider on the first load, decides when feeds are wanted), `feed-engine.ts` (loaded lazily: read, connect, refresh, `mergedPreview`), `feed-panel.tsx` (`shownOnPage`: which rows the live page shows now) / `live-page.ts` (`livePage`: that page, read in `SiteFeedPanel`) / `feed-rows.tsx` (the provider-status notes) / `feed-search.tsx` / `feed-messages.ts` (the events sheet's panel), `site-feed-panel.tsx` (hands it what it needs; it comes with the sheets' one file, ADR 0137), `client.ts` (our routes), `demo-client.ts` and `sample.ts` (the demo's fictional provider) |
| Stores | `features/account/local-store.ts` (`db.eventFeeds` in `linkyo.demo.v1`, each with the `seen` shows), `supabase-store.ts` (export, with each artist's `seenShows`) |
| Team console | `features/admin/customers/tour-dates.ts` (`useCustomerTourDates`: the artists and their state on a customer's Overview, read-only; `deviceEventFeeds` in the demo), `TourDatesValue` in `customer-detail-screen.tsx`, messages `admin.customer.tourDates.*` |
| Legal and texts | `features/legal/options.ts` (`tourDates: eventFeedsEnabled()`), `legal/texts.ts`, `[locale]/(legal)/datenschutz`, pricing and help via `features/marketing/site-state.ts`; messages `app.feeds.*` in de, en and ar |
| SQL | `supabase/migrations/20261207100000_event_feeds.sql`, `supabase/tests/event_feeds.test.sql`; `20261210100000_feed_show_zones.sql` (a show's own time zone, `pages_due_refresh` replaced), `supabase/tests/feed_show_zones.test.sql`; `20261211100000_event_feed_seen.sql` (new shows), `supabase/tests/event_feed_seen.test.sql` |
| Schedule | `apps/web/vercel.json` (`17 4 * * *`), pg_cron `linkyo-event-feeds-sweep` (`33 3 * * *`); `lib/server/vercel-crons.test.ts` keeps every entry daily while the plan is Hobby |
| Tests | stand-in `e2e/mocks/ticketmaster.handler.mjs`; `server/ticketmaster-mock.test.ts`; `packages/blocks/test/feed-end.test.ts` (the end rule, also run with ar-EG and fa-IR as the default language by `packages/blocks/vitest.config.ts`); `creator/feed-end-sql.test.ts`; `e2e/event-feeds-app.spec.ts` (demo), `e2e/event-feeds-real.spec.ts` (`@real`), the tour-dates block of `e2e/stub-app.spec.ts` (its second sample artist `stub-zonen`), and the feed cases in `icons-rtl-app` and `console-theme-app` |

## Data and SQL

- `event_feeds`: one row per account, provider and artist (`external_id`), the shows as `items` (at most 100; a show
  may end with `providerStatus` `offsale` or `rescheduled`, which no SQL reads),
  `status` `ok` / `error` (after 3 failed reads) / `gone` (the provider no longer knows the artist), `fail_count`,
  `last_error`, `synced_at`, `attempted_at`, `next_sync_at` with backoff (1, 2, 4 … hours), `claim` and
  `claimed_until` (leases). Owners and the team read under RLS through a column grant; every write goes through a
  `security definer` function on the service client.
- `event_feed_connect` refuses a sixth artist (`tooMany`): it counts the feeds the working **or** published copy names
  (`account_names_feed`, mirroring `namedFeeds()`) plus those connected in the last `FEED_RECENT_MINUTES`. Disconnect
  and Save frees a place at once.
- `event_feeds_claim` / `event_feed_claim_one` lease rows (`event_feed_claim_one` answers `inactive` for a suspended
  account, so it calls no provider: the route's 403); `event_feed_store` writes an answer only under its own claim;
  `event_feed_failed` counts failures (`notFound` → `gone`).
- **Gone is found by asking twice.** The Discovery API answers an unknown or removed artist's `events.json` with an
  empty page (200), not a 404; only `attractions/<id>.json` answers 404. So the job and "update now" read through
  `readShows` (`server/provider.ts`): when `shows` lists none at all (no items, total 0) it takes one more call from
  the same share and asks `artist`; null makes the read `notFound`. A spent share or a failed lookup stores the empty
  list, and the next read asks again.
- `public_event_feeds(handle, stale_days)` answers `[{provider, id, items, total, syncedAt}]`: never for a paused page,
  never a `gone` feed, never one read more than `FEED_STALE_DAYS` ago. Granted to `anon`.
- The sweep removes feeds no page has named for `FEED_SWEEP_DAYS` and shows that ended. It is pure SQL.
- The daily refresh (`pages_due_refresh`, 12:01 and 23:05 UTC) also drops a page whose synced show ended in its window:
  `feeds_turn_between(account, shown page, since, until)` asks only the days whose end can fall in it (UTC date of
  `since − 36 h` to that of `until − 10 h`) and computes each end once with `feed_show_end`. The 23:05 run drops the
  pages of venues at UTC+1 to about UTC+11 the day their show ends (a Berlin show's within about an hour); UTC+12 to
  +14 end by 12:00 UTC and go with that day's 12:01 run, UTC+0 and west with the next day's. Without the 23:05 entry
  the UTC+1 to +11 band waits 13 to 23 hours: keep it while tour dates can be on (ADR 0099).
- The zone comes only from the provider (`dates.timezone`), stored only when `feedShowSchema` and `venueZone` accept
  it; never guessed from the city. Node and Postgres agree to the millisecond while their zone data agree; ADR 0104
  lists where they did not (Winnipeg and three more, one hour, from 2026-11-01).
- **`event_feed_seen`** (ADR 0104, "Follow-up: new shows"): one row per feed and show id: `show_date`, `first_seen_at`,
  `at_connect`. `event_feed_connect` writes the connect read's shows as `at_connect`; `event_feed_store` writes, only
  when the hash changed, the ids the feed never listed (first seen now, not at connect); an existing row keeps
  `first_seen_at` and `at_connect` and only its `show_date` follows the provider; the sweep deletes rows dated before
  its cutoff; rows go with the feed and the account (cascade). Owners and the team (`customers.view`) read it, nobody
  but the server writes it. The conflict target is `ON CONSTRAINT event_feed_seen_pkey` (the connect's argument
  `feed_id` would shadow a column list). A show is new when `at_connect` is false and `first_seen_at` is within
  `FRESH_DAYS`; the routes answer it as `FeedState.fresh` (`readFresh` filters by the feed's `profile_id`, since the
  team reads every row). **A list cut at the provider's page:** when the previous read's `upstream_total` is above 100
  (`MAX_EVENT_DATES`, the page size; mirrored in `limits.test.ts`), a show the feed never listed dated on or after two
  days before that list's last date is written `at_connect` true (never new), so a big tour's moving window makes no
  daily "new" show; without a date in the previous list (an empty read between), the feed's latest row date stands in
  and this read's total decides. `at_connect` means "never new". Known limits: a show the provider re-issues under a
  new id reads as new, and so does one moved after its old date had passed and been swept, or one moved from beyond
  the cut into the list; for an artist with more than 100 upcoming shows, one announced past the list's end (or in
  its last two days) is never new.
- **The sheet's provider-status notes** (`feed-rows.tsx`): an offsale row says the provider listed it as not on sale
  when last checked (`offsaleRow`), and only a shown row the live page shows now adds that the page links to it
  without promising tickets (`offsaleOnPage`; `shownOnPage` over `livePage` (`live-page.ts`, read in `SiteFeedPanel`):
  publishing's own `shownPage` (the published copy while manual publishing is on, hide wins, else the saved one) without
  the blocks the team hid (`hide_block`), and nothing while the page is paused, the team took it off the web or the
  team's answer (`useMyModeration`) is not in; and none for a stale, gone or failed feed, or a block that is not the
  feed's holder). A rescheduled row says the date is the new one (`rescheduledRow`); a duplicate whose own entry has
  another date names that date (`rescheduledOwnDate`, from `FeedView.ownDates`, set when an own show matched only by
  address and none with that address is on the provider's date; the day with its month written out, since it closes
  the sentence and a short month can end in a full stop: "3. Dez."). Each note has an id the switch's
  `aria-describedby` names beside the "Neu" badge's.

## Schedule

- **Today: daily.** Vercel Cron calls `/api/maintenance/event-feeds` at `17 4 * * *` (after the sweep at 03:33). One
  run reads at most 150 due feeds within its 45 s budget. Hobby refuses a deployment with a sub-daily cron.
- **Hourly later (OD-8):** either the founder confirms Vercel Pro and the entry turns hourly, or pg_cron wakes the
  same route through wave 2's shared scheduler, `worker_call('/api/maintenance/event-feeds')` (I-4, not built yet), and
  the Vercel entry stays daily. The 6-hour interval per feed (`FEED_INTERVAL_HOURS`) holds either way; only the caller
  changes.

## Environment

| Variable | Where | What |
|---|---|---|
| `TICKETMASTER_API_KEY` | server only; **set nowhere real until E7** | the switch: without it the routes answer 503 `unavailable`, the job 404, the sheet "Bald". Tests use `tm-local-test` |
| `TICKETMASTER_API_BASE` | tests only | empty means Ticketmaster's own; a loopback address is taken only off Vercel (`ticketmasterBase`), anything else turns the feature off |
| `MOCK_TICKETMASTER_PORT` | tests only | the stand-in's port (default 54397; lane N uses 55300+N) |
| `CRON_SECRET`, `MAINTENANCE_SECRET` | server | the job's bearer; local runs use dummies (`local-cron`, `local-maint`) |

## The stand-in (local Discovery API)

`e2e/mocks/ticketmaster.handler.mjs` starts with the other mocks when `E2E_MOCKS=1`, answers only with
`apikey=tm-local-test`, and is isolated per test: a `@real` test's artists come from its own `tag` (`e2e/real.ts`),
`tm<tag>a` … `tm<tag>f` ("Nachtfalter <tag>", "Mondkapelle <tag>", …), so no two tests share one and nothing is reset.
Every artist has seven events from the stand-in's clock: +5, +12 twice (matinee and evening), +40 days, and three the
app leaves out (cancelled, tickets only on another host, two days back). None is offsale or rescheduled; a test that
needs one posts its own list with `status`. Controls, per artist:

- `POST /__tm/:id/fail {status, count}`: the next `count` answers naming the artist are `status`. 404 is the API's
  gone: the events answer an empty page (200) meanwhile and only the next `count` lookups answer 404;
- `POST /__tm/:id/shows [{days, city, venue?, time?, country?, timezone?, status?, host?}]`: replaces its events
  (`status` is the `dates.status.code`: `onsale`, `offsale`, `rescheduled`, `cancelled`, `postponed`).
  Every event carries `dates.timezone` (the country's for DE, AT and CH unless `timezone` names one). A fraction of a
  day is hours: `-10 / 24` is the UTC date of ten hours ago, which has always ended in Pacific/Kiritimati and never
  in Pacific/Pago_Pago. A show dated today in Europe/Berlin leaves at 22:00 or 23:00 UTC, so a test must not seed
  one and expect it whatever the hour;
- `GET /__tm/:id/calls`: `{count}` of requests that named it.

A test reads **its own** `event_feeds` row (`status`, `fail_count`, `synced_at`, `items`), never the job's totals:
another worker's run may have read the feed first. Seed a row non-due (`next_sync_at` ahead) when a test must see the
state before the job, and make it due right before it calls the job.

## Testing

```bash
cd apps/web
pnpm exec vitest run src/features/event-feeds src/app/api/event-feeds src/app/api/maintenance/event-feeds \
  src/features/app/event-feeds
pnpm exec vitest run src/features/creator/feed-end-sql.test.ts src/features/creator/public-page.test.ts
(cd ../../packages/blocks && pnpm exec vitest run test/event-feeds.test.ts test/schema-event-feed.test.ts test/feed-end.test.ts)
(cd ../.. && flock /tmp/linkyo-db.lock -c 'pnpm db:test')    # event_feeds, feed_show_zones, event_feed_seen .test.sql

# demo build (no Supabase variables), desktop and mobile
pnpm exec playwright test e2e/event-feeds-app.spec.ts e2e/icons-rtl-app.spec.ts e2e/console-theme-app.spec.ts \
  --project desktop --project mobile

# stub: a real-mode build without TICKETMASTER_API_KEY against e2e/stub/supabase-stub.mjs (the build, the stub and
# the variables are in stub-app.spec.ts's header)
E2E_STUB=1 SUPABASE_SECRET_KEY=stub-secret NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:$STUB_SUPABASE_PORT \
  pnpm exec playwright test e2e/stub-app.spec.ts --project desktop --project mobile

# @real: the real-mode build with TICKETMASTER_API_KEY=tm-local-test (the privacy policy, pricing and help read it
# while building), then the REAL variables of linkyo-qa-release plus the three below
TM="TICKETMASTER_API_KEY=tm-local-test MOCK_TICKETMASTER_PORT=$MOCK_TICKETMASTER_PORT \
  TICKETMASTER_API_BASE=http://127.0.0.1:$MOCK_TICKETMASTER_PORT/discovery/v2"
flock /tmp/linkyo-db.lock -c "env $REAL $TM \
  pnpm exec playwright test e2e/event-feeds-real.spec.ts --project desktop --project mobile"
```

- `event-feeds-real.spec.ts` runs on desktop only (the mobile project's `testMatch` does not take `-real` specs); case
  7 (a paused page) calls `public_event_feeds` through REST with the publishable key and skips without it. Case 9 is
  the help paragraph `help.articles.bloecke.tourDates`, which only a build with the key shows: de, en and ar at 320 and
  1440 px (it sets the viewport itself), Ticketmaster in `<bdi>`, axe; `TM_SHOTS=<dir>` saves the screenshots. Case
  10 is the new-show mark: it posts the stand-in's own list back without numbers (so every id stays) plus one show
  after the +40 one, moves `attempted_at` back ten minutes and presses "Update now"; then it reopens the sheet in de
  and ar at 320 and 1440 px (the mark, the switch's description and the count line in that language, Arabic right to
  left, nothing past the window's edges, axe; `TM_SHOTS` saves `new-show-<locale>-<width>.png`). Case 11 is the
  offsale state: one onsale, one offsale and one rescheduled show on a de account with an own date; the creator page
  (de at 320 and 1440 px: the offsale row a link with an arrow named "Mehr Infos" and no "Tickets"), `/de/app/preview`
  (the same, no `MISSING_MESSAGE`), the sheet's notes in de and ar at 320 and 1440 px, then an Arabic account's page
  ("التفاصيل", the arrow mirrored); axe throughout; `TM_SHOTS` saves `offsale-page-*` and `offsale-sheet-*`.
- The demo never marks a show new (the sample's ids are fixed): its spec checks there is no mark; never invent a new
  date to show one.
- The stub's `missing` can name one page: `{"missing": ["public_event_feeds@<username>"]}` makes only that handle's
  call answer "function not found", so parallel workers never see each other's missing function.
- The demo spec asserts no request to any host but the app's, axe in every panel state (en and ar, light and dark)
  and nothing sideways at 390 px. Keep those when adding a state.

## Adding a provider (Eventim, Bandsintown)

1. **Terms first.** Its own E-number in the ADR with the same questions as E7 (commercial use, quota, cache age,
   retention, attribution, ticket links). The provider stays off until they are answered.
2. **Blocks:** add its id to `EVENT_FEED_PROVIDERS` and its name to `FEED_PROVIDER_NAMES` (`rules.ts`); widen
   `EVENT_FEED_ID` only if its ids need it. The merge and the holder take any provider.
3. **SQL:** a new migration (never edit `20261207100000_event_feeds.sql`) that replaces the `provider_known` check, plus
   pgTAP cases. Decide whether the quota needs a share per provider (`event_feed_calls` counts calls, not providers).
4. **Server:** `server/<provider>.ts` implementing `FeedProvider` (only `FeedUnavailable` thrown; `fromLink` and
   `linkMatch` for pasted links; shows not ended, in date order, at most `MAX_EVENT_DATES`), a base-address function
   with the same loopback-only-off-Vercel rule as `ticketmasterBase`, a row in `FACTORIES`, recorded-shape fixtures and
   unit tests. Its key is server only, with no `NEXT_PUBLIC_` twin. Map the status codes it lists to `providerStatus`
   (`offsale`, `rescheduled`) only for a show it still lists and Linkyo keeps, passing on its word without inferring
   stock or a sale date from it (Ticketmaster's documentation lists its codes without defining them; ADR 0104, follow-up
   "An offsale state"); leave cancelled and postponed shows out.
5. **Stand-in:** `e2e/mocks/<provider>.handler.mjs` on `MOCK_<PROVIDER>_PORT`, tag-isolated, with the same three
   controls; a `-mock.test.ts` against it.
6. **Words:** `app.feeds.*` already take `{provider}` inside `<bdi>`; check the Arabic sentences still read naturally
   with the new name. Add it to the privacy policy (`legal/texts.ts`, a new option beside `tourDates`), help and
   pricing. Attribution exactly as its terms require, self-hosted.
7. **Docs:** ADR 0104 (or a new one), `ARCHITECTURE.md`, `SETUP_ACCOUNTS.md`, `SUPABASE_SETUP.md`, this skill, and
   linkyo-qa-release's forbidden hosts (its API host) and REAL template.

## Acceptance for a change here

- Lint, typecheck, the unit tests above, `pnpm db:test` after a SQL change.
- The demo spec, the stub block and the `@real` spec, as above; `node scripts/check-route-budgets.mjs` (in `apps/web`,
  on a fresh build) after a change that reaches `/u`, `/p` or `/app` (creator page code +0 B; `/app` first load within
  its ratchet, `--json` compared before and after: the panel, the merge and the clients stay lazy).
- de, en and ar (Arabic mirrored, Latin names in `<bdi>`), phone first, WCAG 2.2 AA, reduced motion, the
  black-and-grey sheet (`data-console`), no shadows and no underlines.
- A synced show never promises more than the provider says: no ticket badge without `promisesTickets`, no words on
  the page about stock or sale timing, and a provider status shown to the creator only in the sheet.
