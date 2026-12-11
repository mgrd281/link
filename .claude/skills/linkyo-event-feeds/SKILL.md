---
name: linkyo-event-feeds
description: How Linkyo's tour dates from ticket providers work and how to change them safely (ADR 0104) - the event_feeds cache keyed by artist, the merge at render, the provider interface and the Ticketmaster client, quota and cap in SQL, the daily job and the sweep, the events sheet's feed panel, the demo's sample provider, the local Discovery API stand-in, and the checklist for adding a provider (Eventim, Bandsintown). Use when touching features/event-feeds/**, features/app/event-feeds/**, app/api/event-feeds/**, app/api/maintenance/event-feeds, @linkyo/blocks/event-feeds, the feed field of the events block, the app.feeds.* or creator.events.feedSource messages, help.articles.bloecke.tourDates, the event_feeds or feed_show_zones migrations (feed_show_end, feeds_turn_between, pages_due_refresh's synced-show part), a synced show's end (feedShowEnd, feedShowEnded, venueZone), or TICKETMASTER_* variables.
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
  The dashboard's preview uses the same merge (`mergedPreview`), so it never shows what visitors would not.
- **Synced shows end at the end of their own day at the venue** (`feedShowEnd` / `feedShowEnded`: local midnight
  after the date in the show's IANA zone, never later than ADR 0097's 36 hours, never earlier than the end of the day
  in UTC+14; ADR 0104, "a show's own time zone"). Without a zone the rule trusts (`venueZone`), like typed ones: 36
  hours after the date's UTC midnight. Typed shows never get a zone. A feed's dates are shown by one block only
  (`feedHolder`: the first shown events block that names it).
- **The end rule stays out of the dashboard's first load.** It lives in `event-feeds.ts` (lazy), never in `events.ts`
  or `rules.ts`; its formatter is pinned (`en-US`, Gregorian, Latin digits, `h23`) so an Arabic or Persian browser
  reads the same numbers, and anything not finite falls back to the 36 hours.
- **Free on every plan, at most 5 artists per account** (an abuse and quota cap, the same for everyone).
- **The demo never claims "saved" when nothing was saved:** a connect the demo store cannot keep is refused.
- **Original work only.** A competitor syncs Ticketmaster dates; nothing of its code, words or pictures is used.

## Map

| Part | Where |
|---|---|
| Block field, merge, holder, names | `packages/blocks/src/event-feeds.ts` (subpath `@linkyo/blocks/event-feeds`); `EVENT_FEED_PROVIDERS`, `FEED_PROVIDER_NAMES`, `EVENT_FEED_ID` in `rules.ts`; the `feed` and `source` fields in `schema.ts` |
| A synced show's end | `event-feeds.ts`: `feedShowEnd`, `feedShowEnded`, `venueDayEnd`, `venueZone`, `VENUE_ZONE_PATTERN`, `EARLIEST_END_HOURS` (upper bound `eventDayEnd`); SQL twin `feed_show_end(day, zone)` and the refresh's `feeds_turn_between` in `20261210100000_feed_show_zones.sql`; `feed-end-sql.test.ts` compares them |
| Numbers | `apps/web/src/features/event-feeds/limits.ts` (interval 6 h, 5 per account, 60 min recent, 14 days stale, 7 days sweep, shares 4,000 / 500 / 100 a day, job batch 150, chunk 12, 3 in flight, 4 a second, 45 s budget, 300 s lease, 300 s gap for "update now", 8 s timeout, refresh on open after 8 h); `limits.test.ts` compares the SQL mirrors |
| Rows from the database | `features/event-feeds/rows.ts` (`FEED_COLUMNS`, parsing every show with `feedShowSchema`), `types.ts` |
| Provider | `server/provider.ts` (`FeedProvider`, `FACTORIES`, `providerFor`), `server/ticketmaster.ts` (Discovery API v2 client), `server/config.ts` (`ticketmasterBase`, `eventFeedsEnabled`), `server/unavailable.ts` (`FeedUnavailable`, the only error a provider throws), fixtures in `server/__fixtures__/` |
| Quota | `server/quota.ts` over `event_feed_quota_take` (shares `sync` and `interactive` plus the account's day; both or neither) |
| Job | `server/sync.ts` (`runDueFeeds`), `app/api/maintenance/event-feeds/route.ts` (GET for Vercel Cron, POST for manual runs; 404 without `CRON_SECRET`/`MAINTENANCE_SECRET`, in a demo build and without the key; 200 `skipped: "migration"` while the table is missing) |
| Dashboard routes | `app/api/event-feeds/route.ts` (GET the account's feeds, POST connect), `lookup/route.ts` (search or a pasted artist link), `sync/route.ts` ("update now" and refresh on open); all bearer only, 404 in a demo build |
| Creator page | `features/creator/public-page.ts` (`loadPublicPage` merges), `creator.events.feedSource` ("Termine von …" under the dates) |
| Dashboard | `features/app/event-feeds/`: `feed-context.tsx` (provider on the first load, decides when feeds are wanted), `feed-engine.ts` (loaded lazily: read, connect, refresh, `mergedPreview`), `feed-panel.tsx` / `feed-rows.tsx` / `feed-search.tsx` / `feed-messages.ts` (the events sheet's panel, lazy), `client.ts` (our routes), `demo-client.ts` and `sample.ts` (the demo's fictional provider) |
| Stores | `features/account/local-store.ts` (`db.eventFeeds` in `linkyo.demo.v1`), `supabase-store.ts` (export) |
| Team console | `features/admin/customers/tour-dates.ts` (`useCustomerTourDates`: the artists and their state on a customer's Overview, read-only; `deviceEventFeeds` in the demo), `TourDatesValue` in `customer-detail-screen.tsx`, messages `admin.customer.tourDates.*` |
| Legal and texts | `features/legal/options.ts` (`tourDates: eventFeedsEnabled()`), `legal/texts.ts`, `[locale]/(legal)/datenschutz`, pricing and help via `features/marketing/site-state.ts`; messages `app.feeds.*` in de, en and ar |
| SQL | `supabase/migrations/20261207100000_event_feeds.sql`, `supabase/tests/event_feeds.test.sql`; `20261210100000_feed_show_zones.sql` (a show's own time zone, `pages_due_refresh` replaced), `supabase/tests/feed_show_zones.test.sql` |
| Schedule | `apps/web/vercel.json` (`17 4 * * *`), pg_cron `linkyo-event-feeds-sweep` (`33 3 * * *`); `lib/server/vercel-crons.test.ts` keeps every entry daily while the plan is Hobby |
| Tests | stand-in `e2e/mocks/ticketmaster.handler.mjs`; `server/ticketmaster-mock.test.ts`; `packages/blocks/test/feed-end.test.ts` (the end rule, also run with ar-EG and fa-IR as the default language by `packages/blocks/vitest.config.ts`); `creator/feed-end-sql.test.ts`; `e2e/event-feeds-app.spec.ts` (demo), `e2e/event-feeds-real.spec.ts` (`@real`), the tour-dates block of `e2e/stub-app.spec.ts` (its second sample artist `stub-zonen`), and the feed cases in `icons-rtl-app` and `console-theme-app` |

## Data and SQL

- `event_feeds`: one row per account, provider and artist (`external_id`), the shows as `items` (at most 100),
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
app leaves out (cancelled, tickets only on another host, two days back). Controls, per artist:

- `POST /__tm/:id/fail {status, count}`: the next `count` answers naming the artist are `status`. 404 is the API's
  gone: the events answer an empty page (200) meanwhile and only the next `count` lookups answer 404;
- `POST /__tm/:id/shows [{days, city, venue?, time?, country?, timezone?, status?, host?}]`: replaces its events.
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
(cd ../.. && flock /tmp/linkyo-db.lock -c 'pnpm db:test')    # event_feeds.test.sql, feed_show_zones.test.sql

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
  1440 px (it sets the viewport itself), Ticketmaster in `<bdi>`, axe; `TM_SHOTS=<dir>` saves the screenshots.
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
   unit tests. Its key is server only, with no `NEXT_PUBLIC_` twin.
5. **Stand-in:** `e2e/mocks/<provider>.handler.mjs` on `MOCK_<PROVIDER>_PORT`, tag-isolated, with the same three
   controls; a `-mock.test.ts` against it.
6. **Words:** `app.feeds.*` already take `{provider}` inside `<bdi>`; check the Arabic sentences still read naturally
   with the new name. Add it to the privacy policy (`legal/texts.ts`, a new option beside `tourDates`), help and
   pricing. Attribution exactly as its terms require, self-hosted.
7. **Docs:** ADR 0104 (or a new one), `ARCHITECTURE.md`, `SETUP_ACCOUNTS.md`, `SUPABASE_SETUP.md`, this skill, and
   linkyo-qa-release's forbidden hosts (its API host) and REAL template.

## Acceptance for a change here

- Lint, typecheck, the unit tests above, `pnpm db:test` after a SQL change.
- The demo spec, the stub block and the `@real` spec, as above; `node scripts/check-route-budgets.mjs` (in
  `apps/web`, on a fresh build) after a change that reaches `/u`, `/p` or `/app` (creator page code +0 B; `/app` first
  load within +1 KB of `3635fd7`, the build lead's decision in ADR 0104 "The lane gate": the panel, the merge and the
  clients stay lazy).
- de, en and ar (Arabic mirrored, Latin names in `<bdi>`), phone first, WCAG 2.2 AA, reduced motion, the
  black-and-grey sheet (`data-console`), no shadows and no underlines.
