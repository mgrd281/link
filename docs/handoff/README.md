# Handoff: where the work stands (2026-12-22, about 19:00 UTC)

This folder is for the next working session. It says what is finished, what is half done and what comes next. Delete
the folder once B7 is published.

## Branches

- **Production** (the live site, <https://link-web-one.vercel.app>): `claude/linkyo-brand-identity-mkz3tk`. There is
  no `main`. Publishing means a fast-forward push of a tested SHA to this branch. Vercel then builds two deployments per
  SHA; check them with `gh api repos/mgrd281/link/commits/<sha>/statuses`.
- **Work branch**: `claude/blissful-maxwell-on7tl4`, the branch that holds this file. It contains, in order:
  - `37a1ab4`: the B5 release `7d16695` merged with the production head `dbfb901`, without conflicts.
    - `7d16695` passed every gate on its own.
    - **The gates have not run on the merge.**
  - B7 parts A and B (below) and this folder.
- **Another tool** (commits by "Codex", pushed with the owner's account) works on the Chili Massage page. It pushes
  straight to production every 15 to 45 minutes. At handoff, production was at `9cb687e`, three Chili map commits after
  `dbfb901`.

## Chili Massage: hands off

The owner gave Chili's page to the other tool ("leave Chili, continue with bookings"). Do not edit any of these:
- `apps/web/src/features/previews/chili*`;
- the Chili wiring in `app/[locale]/p/[slug]/page.tsx`;
- Chili's props in `renderer.tsx` and `cards.tsx`;
- `e2e/chili-page-app.spec.ts` and `chili.test.ts`.

When a merge conflicts on Chili files, take production's side. Our moving-map "Anfahrt" film was dropped and is not on
any branch.

Tell the owner about these, but do not fix them:
- The focus ring in the badge popovers on the live page is 1.67:1; WCAG 2.2 needs 3:1. The fix would be to set
  `--color-focus: var(--pine)` on the popover's `> button` instead of its aside in `chili.module.css`.
- The seal and lotus SVGs render black.
- The type is the system font.
- The CSS modules hold raw opacities and lengths.
- Chili's CSS (4.7 KB gzip) is linked on every `/p` page.

## Step 1: publish B5

What B5 adds:
- the booking e-mails, the outbox, reminders and the pg_cron scheduler;
- migrations `…booking_scheduler` and `…booking_send_review`.

All of it stays behind `NEXT_PUBLIC_BOOKINGS`, which is off on the live site. With the flag off, only the HTML of
transactional e-mails changes: it gains lang/dir and a dark-mode link colour.

1. `git fetch origin claude/linkyo-brand-identity-mkz3tk`, branch from `37a1ab4` and merge the production head. On
   Chili conflicts, take production's side.
2. Run the full gates (skill `linkyo-qa-release`, `docs/LANES.md`):
   - `pnpm lint` (the token guard included), `pnpm typecheck` and `pnpm test`;
   - a flag-off build with `scripts/check-route-budgets.mjs` and the secret grep;
   - Playwright on desktop and mobile;
   - the production-shape build: its budgets, its Playwright project and `check-production-shape-forced.mjs`;
   - a flag-on demo build with the bookings specs.

   When a failure also fails on the production head alone, it is the other tool's. Report it with proof, but do not
   block on it.
3. Fast-forward production to the tested merge. The owner's standing approval covers this: publish after green gates
   without asking. Wait for both Vercel deployments.
4. Run the live check:
   - pages: `/de|en|ar/p/chilimassage` and the home page;
   - each must answer 200, with no third-party requests, no cookies and a clean axe run.

   Headless browsers sometimes get the Vercel Security Checkpoint (a 403 with `x-vercel-mitigated: challenge`). That is
   not a page fault: retry, or check the HTML with curl.
5. Merge production back into the work branch.

Budgets as measured at `7d16695`:
- `/[locale]/p/[slug]` page code: ratchet 33,900, measured 33,863.
- `/[locale]/app` first load: ratchet 339,228. The production-shape build weighs about 20 B more than the demo build;
  `75ff902` brought it to 339,198.

The other tool's Chili commits may have moved these numbers.

## Step 2: finish B7 (calendars without credentials)

The contract is `docs/PROGRAMME.md` "Phase B7" plus ADR 0110 §13 and every line of the ADR that names slice 7. The
build spec is [B7-BUILD-SPEC.md](B7-BUILD-SPEC.md). It was written for four builders, A to D; A and B are done. Paths in
it under `/home/user/link-b7` and `/tmp/…` belong to the old session.

**Done** on this branch. Not yet reviewed, and the full gates have not run. `pnpm lint`, `pnpm typecheck` and the
booking, safe-fetch and lib units (860 tests) passed at handoff.
- **A, SQL:**
  - `dfd3d50`: the pgTAP tests;
  - `91ebaa8`: migration `20261223100000_booking_calendars.sql`;
  - `1c78b45`: `SUPABASE_SETUP.md` gains migration 26, go-live step 15, the job and the Vault note.
  - Run locally and passed: db:reset; db:test (18 files, 2,428 tests, 259 of them in `bookings_calendars.test.sql`);
    db:lint; db:types.
- **B, parser:**
  - `71e70f0`: `features/bookings/server/ical-import.ts` and `windows-zones.ts`, with 106 and 19 units;
  - `44813e2`: three synthetic provider calendars and the `text/calendar` safe-fetch tests.

**Left**, in this order:
1. **What part B left out:**
   - `calendar-fetch.ts` (spec B.2);
   - the conditional GET in `safe-fetch.ts` (spec B.1 items 1–3), with tests. It sends `If-None-Match` and
     `If-Modified-Since`, returns the etag and last-modified, and turns a 304 into `notModified`.
   - Part B noted that a calendar served as `text/plain` or `application/octet-stream` fails with reason `type`.
     Letting those types through for this caller would be safe, because `parseBusy` rejects a file that is not a
     calendar. Decide this in part C.
2. **C, server** (spec part C):
   - the job route `app/api/maintenance/booking-calendars`;
   - a slot read that never fetches: an old copy schedules a refresh in `after()`;
   - busy spans in the TS slot engine, matched to the SQL rule below (`slots.ts`, `slots-sql.test.ts`);
   - the feed route with token rotation, and the owner's add, remove, rotate, stop, settings and "Neu lesen";
   - the `booking-calendar-stale` e-mail in de, en and ar, sent by the B5 job;
   - a 404 for every new route while the flag is off; the production-shape rows; the calendar mock server; the @real
     specs.
3. **D, dashboard and docs** (spec part D):
   - the Optionen › Kalender pane, with words in de, en and ar;
   - the demo and real clients, busy times in the week view, a help article;
   - e2e specs including SA-2 to SA-4 on the pane, and a test that no Google or Microsoft "Verbinden" appears anywhere;
   - screenshots;
   - ADR 0110, PROGRAMME.md and the `linkyo-bookings` skill updated.
4. Two adversarial reviews: one on security, privacy and SQL; one on correctness, the UI and the words.
5. The full gates, @real included under `flock`.
6. The fixes, then publish with the flag still off.

The spec took three decisions of its own. The owner may change them:
1. **The feed route** is `app/api/booking-feed/[token]`, not `app/api/bookings/feed/[token]`. "feed" is a free username
   and would shadow a creator's routes. Reserving it first needs a check of the hosted accounts.
2. **German "du"**, as in `docs/BRAND_IDENTITY.md` and every existing booking string, not "Sie".
3. **The feed covers** upcoming bookings plus the last 30 days, as ADR 0110 says. The PROGRAMME text says "plus 30 days".

One owner item stays open: real exports from throwaway Google, Outlook and iCloud calendars (PROGRAMME B7 item 5). The
`*.synthetic.ics` files stand in until then.

## Only the owner does these

- anything against the hosted Supabase project:
  - migrations O.7a–f and 24 to 26;
  - Vault secrets;
- secrets such as `BOOKING_WORKER_SECRET` and `BOOKING_TOKEN_SECRET`;
- the mail domain, mailboxes and TEM keys;
- Google and Microsoft OAuth (B9);
- the lawyer's review;
- switching `NEXT_PUBLIC_BOOKINGS` on.

The go-live steps are in `docs/SUPABASE_SETUP.md`, the owner items in `docs/PROGRAMME.md`.

## Practical notes from the last session

- **Before any build or test:**
  - `unset ANTHROPIC_BASE_URL PW_REUSE_SERVER`;
  - Playwright with `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` and `--trace off`;
  - `--workers=2` on a machine with 4 CPUs.
- **Lanes:**
  - lane N uses PORT 3100+N and the mock ports 55100+N, 55200+N, 55300+N and 55400+N (`docs/LANES.md`);
  - the spec gives the calendar mock 55509.
- **The database:**
  - every database command and @real run goes under `flock /tmp/linkyo-db.lock`;
  - a cloud session starts `dockerd` itself (skill `linkyo-bookings`).
- **Prettier:** run it from the repo root; inside `apps/web` it gives false warnings. `*.md` is not formatted.
- **Load flakes:** the block-marks timeouts, the own-clips pause test and the short-laptop Tab test. Re-run one alone
  before calling it a failure.

## Contracts from part A (SQL), for part C

Builder A's hand-off, as it was written:

CONTRACTS (migration 20261223100000_booking_calendars.sql). Every function is security definer with search_path ''. Errors are P0001 with message 'linkyo:<code>' and an optional detail.

OWNER functions (authenticated; revoked from public and anon). All five that write take booking_settings_lock with lock_timeout 3s, so 55P03 is possible.
- booking_calendar_add(url text, label text) → jsonb {id, label, host}.
  - Accepts webcal://, webcals:// and https:// (case-insensitive), all turned into https.
  - Rejects user info, a port, IPs, a host without a dot, and more than 2048 characters after normalising; then raises invalid with detail 'url'.
  - Label: control characters and runs of whitespace collapse to one space. Empty becomes Google, Outlook or iCloud by host, else the host (40 characters at most). Over 40 characters raises invalid with detail 'label'.
  - Other errors: conflict 'duplicate' (same url_hash), limit 'calendars' (3 or more), limit 'calendar_adds' (more than 10 in 24 h), forbidden (signed out or inactive).
  - It never returns the URL. There is no `enabled` check, so calendars can be added before bookings are on.
- booking_calendar_remove(connection uuid) → void.
  - notFound if the row is not the caller's.
  - Queued, unclaimed calendar_stale mails are superseded with last_error 'removed'. The Vault entry is emptied by trigger.
- my_booking_calendars() → table(id, label, host, state 'new'|'ok'|'stale'|'broken', stale bool, last_read_at, last_ok_at, last_error, events int, created_at).
  - stale = coalesce(last_ok_at, created_at) <= clock − 30 min. Ordered by created_at, id.
  - VOLATILE: call by POST, never with rpc get:true.
- my_booking_busy(from_at, to_at) → table(start_at, end_at, all_day), ordered by start, at most 2000.
  - Raises invalid if to <= from or the range is longer than 31 days 1 hour.
- booking_feed_rotate() → text: a 64-hex token. It stores sha256(token) as hex in feed_token_hash and sets feed_rotated_at.
- booking_feed_stop() → void: clears hash and date and bumps the revision.
- booking_settings_save also accepts busy_all_day (bool).
- my_bookings_state().settings now carries busy_all_day and feed_rotated_at.

SERVER functions (service_role only).
- booking_calendars_claim(max_rows int, lease_seconds int, min_age_seconds int, handle text default null, connection uuid default null, account uuid default null)
  - Returns table(id, profile_id, claim uuid, url text, etag text|null, last_modified text|null, time_zone text, window_from tstz, window_to tstz, own_ids uuid[]).
  - Clamps: rows 0..10, lease 10..120, min age 0..3600.
  - Scopes: everything (the job), a username (`handle`, unknown names return nothing), an `account`, or one `connection` (also pass the owner's account).
  - Due: no live claim, and last_read_at null or at least min_age old.
  - The job and handle scopes skip accounts whose bookings are not enabled, and a broken calendar until 1 h after its last attempt.
  - The connection scope (owner "Neu lesen") ignores both; only min_age (calendarManualReadSeconds = 60) brakes it.
  - Empty Vault entry: the row turns broken with 'not_found' and is not returned.
  - etag and last_modified are given only after a good read whose window_end reaches the furthest bookable day + 1, in the same zone.
  - window_from = clock − 1 day. window_to = clock + (max of the settings' and all services' max_days_ahead + 1 + 8) days.
  - own_ids = the account's bookings (any status) with ends_at >= clock − 2 days, at most 5000. Drop events whose UID matches.
  - Owner read mapping for C: no row claimed but the connection exists for that account → tooSoon; no row → notFound.
- booking_calendar_store(connection, claim, spans jsonb, etag text, last_modified text, window_end tstz, read_zone text) → boolean
  - spans = JSON array (at most 5000) of {start, end, allDay?}, with finite start < end; otherwise raises invalid with detail 'spans'.
  - Pass window_end = the claim's window_to and read_zone = the claim's time_zone.
  - Returns false if the claim no longer matches the row's (lapse is not checked; a newer claim replaces it).
  - Replaces the spans and sets state ok. etag and last_modified are cleaned (blank or invalid → null).
- booking_calendar_not_modified(connection, claim) → boolean: same claim rule, sets state ok.
- booking_calendar_failed(connection, claim, code, permanent bool) → text: 'broken' if permanent, else 'stale'; null on claim mismatch.
  - code must be one of blocked, not_found, gone, not_calendar, too_large, timeout, http_error, parse_timeout; otherwise raises invalid with detail 'code'.
  - Queues at most one calendar_stale mail per Berlin day when bookings are enabled and coalesce(last_ok_at, created_at) <= clock − 6 h.
  - Mail snapshot: {kind:'calendar_stale', recipient:'owner', owner:{displayName, email, locale, timeZone, discreet}, calendar:{id, label, host, lastOkAt, since}, busyStale}. It has no URL. dedupe_key = 'calendar_stale:<id>:<YYYY-MM-DD>', booking_id null.
- store and not_modified supersede queued, unclaimed calendar_stale rows with 'recovered'.
- booking_feed(token_hash text: sha256 hex of the token) → null or {locale, timeZone, names bool, events:[{id, sequence, status, start, end, updatedAt, service, firstName}]}
  - Returns null for a malformed hash, an unknown hash or an inactive account.
  - Statuses: requested, confirmed, completed, no_show, with ends_at >= clock − 30 days. Ordered by start, id; at most 2000.
  - service and firstName are null unless names is true. No e-mail, phone, address or manage link.
- worker_call('booking-calendars') posts to /api/maintenance/booking-calendars with the same worker_origin and worker_secret. Cron: */15. The heartbeat name C should use: 'booking-calendars'.

SLOTS (builder C must mirror this exactly).
- booking_slot_problems appends 'busy' AFTER 'taken' when either holds:
  - (a) busy_stale = 'closed' and some ics connection has coalesce(last_ok_at, created_at) <= moment − 30 min (moment is the function's argument);
  - (b) some booking_busy span y of the account, where (not y.all_day or settings.busy_all_day), overlaps the open range (from_at − before, to_at + after). before = buffer_before + travel_before, after = buffer_after + travel_after. In TS: span.start < to + after·min and span.end > from − before·min. Touching edges are free.
- except_booking is not applied to busy spans. Busy spans have no buffers of their own.
- booking_create and visitor reschedule refuse with linkyo:busy (booking_visitor_answer maps it to 'busy'). booking_slot_allowed returns false.
- owner add and move return warnings ['busy'], unsaved. With override they save, and busy never sets flagged.
- booking_availability (now VOLATILE) adds:
  - busy: [{start, end}] ISO timestamptz, already filtered by all_day and busy_all_day, covering range ±24 h, ordered by start, end, id;
  - busyClosed: rule (a) at booking_clock();
  - calendarsDue: an ics connection with no live claim, last_read_at null or >= 15 min old, and a broken one only after 1 h.
- In slots-sql parity, keep the stale ages far from the 30-minute edge: availability uses booking_clock(), slot_problems its `moment` argument.

Other notes.
- connections and booking_busy are revoked from anon and authenticated, with no RLS policy.
- booking_owner_contact and booking_calendar_secret_clear are revoked from every role, service_role included.
- 'calendar_add' was added to the limits scope check.
- Lock and clock counts in bookings.test.sql: 30 functions with lock_timeout, 26 that read the clock.

## API from part B (parser), for part C

Builder B's hand-off, as it was written:

For part C, the API (all exported from `@/features/bookings/server/ical-import`, which is server-only):

- `parseBusy(text, { zone, windowFrom, windowTo, ownIds, maxSpans?, deadline?, now? }): { spans: BusySpan[]; stats: ImportStats }`
  - It is synchronous and blocks the thread for up to the deadline. Run it only in the read job or the owner's "Neu lesen", never in a slot request.
  - `zone` must be an IANA zone; anything else throws a RangeError, and so do invalid window dates.
  - `ownIds` must hold lower-case booking UUIDs. A UID is trimmed and lower-cased before the lookup; Linkyo's UID is the bare UUID.
  - `maxSpans` defaults to `CALENDAR_DEFAULT_MAX_SPANS`, which is `BOOKING_LIMITS.calendarMaxSpans` (5000).
  - `deadline` is epoch ms and defaults to `now() + CALENDAR_PARSE_MS` (3_000). The check is "past it".
- `BusySpan` is `{ start, end, allDay }`, exactly those three keys.
  - `start` and `end` are UTC `toISOString()` strings (ending in .000Z); `end` is exclusive.
  - Timed and all-day spans are merged separately, then sorted by start, timed first on ties.
  - An instance crossing a window edge is kept whole, so a `start` can lie before `windowFrom`.
  - `allDay` is true for DATE events and for Outlook's X-MICROSOFT-CDO-ALLDAYEVENT:TRUE. Apply `busy_all_day` to these.
- `ImportStats`:
  - `events`: VEVENTs read.
  - `instances`: busy instances in the window, before merging.
  - `skipped`: free, cancelled, own, no DTSTART, or zero/negative length. Events wholly outside the window are not looked at, so they are not counted.
  - `unsupported`: an RRULE outside the subset; only the first instance blocks.
  - `zoneGuessed`: an unknown TZID read in the account's zone.
  - `truncated`.
  - Store `spans.length` (at most 5000) in `connections.events`, not `stats.events`, which can exceed 5000.
- `CalendarParseError` has `.code` "not_calendar" or "parse_timeout" and `.name` "CalendarParseError". Its message holds no file content or address, so it is safe to log.
- Also exported: `CalendarParseCode`, `ParseOptions`, and `windowsZone(name)` / `WINDOWS_ZONES` from `./windows-zones`.

Fetching:
- Use `createSafeFetcher({ totalTimeoutMs: 15_000 })` and call it with `{ accept: "text/calendar", maxBytes: 8 * 1_048_576 }`. The time limit is fetcher config, and DEFAULTS is 8 s.
- `accept: "text/calendar"` matches the type exactly, after parameters are cut and case is folded. A feed served as text/plain or application/octet-stream gets `reason: "type"` unless B.1 widens `acceptable()`. That would be safe to do, because parseBusy itself rejects non-calendars with `not_calendar`.

Limits and behaviour:
- At most 10,000 periods per series. The clock is read every 1,000 lines, series steps or uncached time conversions.
- Times before the year 100 are treated as unreadable.
- A RECURRENCE-ID override without its master still blocks, as a single event. RANGE=THISANDFUTURE counts as one instance.
- Any free signal wins (TRANSP:TRANSPARENT, STATUS:CANCELLED, BUSYSTATUS:FREE); TENTATIVE and OOF block.
- An unquoted `TZID=tzone://Microsoft/...` is accepted.

Fixtures and expected spans are in `apps/web/src/features/bookings/__fixtures__/ical/` (README) and at the top of `ical-import.test.ts`. They use zone Europe/Berlin, window 2027-02-28T08:00Z to 2027-06-01T00:00Z, and ownIds …0001 and …0002.
