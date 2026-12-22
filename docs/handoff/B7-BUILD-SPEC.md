# B7 build spec: calendars without credentials (slice 7)

> **Note for the next session.** This spec was written for four builder agents of the old session. Some things in it
> belong to that session:
> - the worktree `/home/user/link-b7` and the scratch folder `/tmp/claude-0/s/509483691123/scratchpad/b7/`;
> - the commit trailer in §0;
> - "never push", a rule for the builders only.
>
> Use your own session's trailer, lanes and scratch folder. Parts A and B are done; see [README.md](README.md) for their
> commits, their hand-offs and what is left.


Worktree `/home/user/link-b7`, branch `b7`, base `37a1ab4`. Sources: `docs/PROGRAMME.md` (Phase B7, lines 1165–1206),
`docs/DECISIONS/0110-appointments.md` (§3, §4, §5 step 7, §11, §12, §13, §14, §24, §25, EG16a–e, slice 7),
`.claude/skills/linkyo-bookings/SKILL.md`, `.claude/skills/linkyo-supabase/SKILL.md`, `CLAUDE.md`.
Where this spec and those sources differ, this spec says so in §8 (decisions) and wins for the four builders.

Four builders: **A** (SQL), **B** (parser and fetch), **C** (server), **D** (dashboard, words, docs).
Order: **A ∥ B**, then **C**, then **D** (§6).

---

## 0. Rules every builder follows (copied from the task, binding)

- Never run anything against the hosted Supabase project: use the local stack only. Never push. Never touch other
  worktrees (`/home/user/link`, `/home/user/link-int`, `/home/user/link-anfahrt`, `/home/user/link-b5`,
  `/home/user/link-clips`, `/home/user/link-chili`). Do not edit Chili's page files (`features/previews/chili*`, the
  Chili wiring in `app/[locale]/p/[slug]/page.tsx`).
- Privacy:
  - The feed never carries e-mail, phone, address or manage link. It carries names only with `feed_includes_names`.
  - iCal addresses are secrets. They are stored in Vault, never returned to the client in full (label and host only)
    and never logged: not the URL, not its path, not its query.
  - Fetch only through `features/ai/server/safe-fetch.ts` (https, public addresses, `maxBytes` 8 MiB, 15 s budget).
  - A slot request never fetches.
  - Creator pages load nothing from third parties.
- No Google or Microsoft "Verbinden"/"Connect" anywhere. That is B9.
- Design:
  - The dashboard is black and grey (`data-console`).
  - Tokens only. No shadows, no underlines.
  - de/en/ar with RTL, phone first, WCAG 2.2 AA, `prefers-reduced-motion`.
  - Words are plain and short (German register: §8 D-2).
- Lane 9:
  - `PORT=3109 MOCK_ANTHROPIC_PORT=55109 MOCK_STRIPE_PORT=55209 MOCK_TICKETMASTER_PORT=55309 MOCK_INSTAGRAM_PORT=55409 PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`.
  - Also B7's new `MOCK_CALENDAR_PORT=55509 BOOKING_CALENDAR_TEST_PORT=55509` and `E2E_MOCKS=1` for runs that read
    calendars.
  - Playwright runs with `--trace off --workers=2` under `nice -n 10`.
  - Run `unset ANTHROPIC_BASE_URL PW_REUSE_SERVER` before builds and tests.
  - Restore `apps/web/next-env.d.ts` after every build (`git checkout -- apps/web/next-env.d.ts`).
- Database:
  - Wrap every `db:*` command and every `@real` run in `flock /tmp/linkyo-db.lock …`.
  - If Docker is down, start `dockerd` and write its pid to `/tmp/claude-0/s/509483691123/scratchpad/b7/dockerd.pid`.
    The last builder that uses it (D) stops it.
- Commits:
  - Commit only changed files, added by explicit path (never `git add -A` or `.`).
  - If `.git/index.lock` exists, wait and retry.
  - Use conventional scopes (`feat(db)`, `test(db)`, `feat(bookings)`, `feat(app)`, `test(e2e)`, `docs(bookings)` …).
  - No model names.
  - Every message ends with exactly these two lines:

    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01VsPjAnpMDCwDgnyGozL77p
    ```
- Tests first where behaviour changes: write the failing test, then the code.
- Scratch files and logs go in `/tmp/claude-0/s/509483691123/scratchpad/b7/`.
- Bookings stay behind `NEXT_PUBLIC_BOOKINGS` (off on live). Every new route answers 404 with no body while
  `bookingRoutesOn()` is false.
- Before saying done: run the `linkyo-qa-release` gates that your part touches (§6 lists them per builder).

---

## A. SQL (builder A)

### A.1 Migration file

`supabase/migrations/20261223100000_booking_calendars.sql`. It is one file: one version, as `migrations.test.ts`
requires, and the newest file by name order, so the mirror tests read it.

**Header comment**, in the house style of `20261221110000_booking_scheduler.sql`:
- the purpose (ADR 0110 §3, §4, §5, §12, §13, §14; plan B7 items 1–4);
- a **New:** list and a **Changed:** list;
- the functions **copied whole** with their source files (below);
- a **Rollback** block, in this order:
  1. `select cron.unschedule('linkyo-booking-calendars')`;
  2. empty every Vault secret named `calendar:%`;
  3. drop the new functions, the trigger, `booking_busy` and `connections`;
  4. drop the columns `booking_settings.busy_all_day` and `feed_rotated_at`;
  5. restore the copied functions from their source files;
  6. restore `scope_known` without `calendar_add`;
  7. `update booking_notifications set state='superseded' where kind='calendar_stale' and state='queued'`;
  8. note that the enum value `booking-calendars` stays, because Postgres cannot drop an enum value, and that
     `worker_call` is restored from `20261221110000`.

**Precondition block** (`do $$ … $$`, the house style). Raise an exception unless all of these hold:
- `to_regprocedure('public.booking_notification_start(uuid, uuid, text, integer)')` exists
  (`20261222100000_booking_send_review.sql` first);
- `to_regtype('public.worker_job')` exists;
- `to_regnamespace('vault')` exists;
- `to_regclass('public.connections') is null`.

**ALTER TYPE inside the migration's transaction.** Write
`alter type public.worker_job add value if not exists 'booking-calendars';` first. The new value may not be **used**
in this transaction. That means:
- no `'booking-calendars'::public.worker_job` cast;
- no SQL-language function body that names it;
- no default that names it.

`worker_call` is plpgsql, whose body is only parsed at first call, and `cron.schedule` stores text. Both are therefore
safe. pgTAP (a later transaction) proves the call works.

### A.2 Copied whole

Each function below is redefined with `create or replace`, keeping its signature. Find the newest definition with
`grep -l "function public.<name>(" supabase/migrations/*.sql | sort | tail -1` and name that file in the header.

| Function | Change |
|---|---|
| `booking_limit(name)` (newest: `20261221110000_booking_scheduler.sql`) | adds the names in A.7 |
| `worker_call(job)` (`20261221110000`) | `job_path := case job when 'bookings' then '/api/maintenance/bookings' when 'booking-calendars' then '/api/maintenance/booking-calendars' end` |
| `booking_slot_problems(account, slot_option, from_at, moment, except_booking)` (newest) | adds `busy` (A.6) |
| `booking_availability(handle, from_day, to_day, except_booking)` (newest: `20261220120000_booking_review.sql`) | returns `busy`, `busyClosed`, `calendarsDue` (A.6) |
| `booking_settings_save(patch, expected_revision)` (newest) | also accepts the key `busy_all_day` (boolean) |
| `booking_feed_rotate()` (`20261220100000_bookings.sql:2851`) | also sets `feed_rotated_at = public.booking_clock()` |

Keep each grant and revoke exactly as before.

### A.3 Schema

```sql
alter table public.booking_settings
  add column busy_all_day boolean not null default true,
  add column feed_rotated_at timestamptz;
grant select (busy_all_day, feed_rotated_at) on public.booking_settings to authenticated;  -- the owners' column grant
```

`busy_stale`, `feed_token_hash` and `feed_includes_names` already exist (B2). `my_bookings_state()` returns the new
columns by itself (`to_jsonb(s) - …`).

```sql
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null constraint provider_known check (provider in ('ics')),   -- B9 adds google, microsoft
  vault_secret_id uuid not null,                       -- vault.secrets.id; the URL (ics) or the token (B9)
  scopes text[] not null default '{}',                 -- B9 (docs/ARCHITECTURE.md:111)
  refreshed_at timestamptz,                            -- B9
  label text not null constraint label_length check (char_length(label) between 1 and 40 and label !~ '[[:cntrl:]]'),
  host text not null constraint host_format check (host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and char_length(host) <= 253),
  url_hash text not null constraint url_hash_format check (url_hash ~ '^[0-9a-f]{64}$'),  -- sha256 of the normalised URL
  state text not null default 'new' constraint state_known check (state in ('new', 'ok', 'stale', 'broken')),
  last_read_at timestamptz,                            -- the last attempt (set when claimed)
  last_ok_at timestamptz,                              -- the last read that ended well (200 or 304)
  last_error text constraint last_error_known check (last_error is null or last_error in
    ('blocked', 'not_found', 'gone', 'not_calendar', 'too_large', 'timeout', 'http_error', 'parse_timeout')),
  etag text constraint etag_length check (etag is null or (char_length(etag) <= 200 and etag ~ '^[\x21-\x7e]+$')),
  last_modified text constraint last_modified_length check (last_modified is null or char_length(last_modified) <= 64),
  window_end timestamptz,                              -- how far the stored spans reach (a 304 is trusted only up to it)
  read_zone text,                                      -- the account's zone the stored spans were read in
  events integer constraint events_range check (events is null or events between 0 and 5000),
  claim uuid,
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  constraint one_url_per_account unique (profile_id, url_hash)
);
create index connections_due on public.connections (last_read_at nulls first) where provider = 'ics';
```

- **At most 3 `ics` rows per account.** `booking_calendar_add` checks this under `booking_settings_lock`. It is not a
  constraint, because the cap lives in `booking_limit('max_calendars')`.
- `connections` has **no URL column**. pgTAP asserts the column list.

```sql
create table public.booking_busy (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  connection_id uuid not null references public.connections (id) on delete cascade,
  span tstzrange not null constraint span_valid check (not isempty(span) and lower_inc(span) and not upper_inc(span)
    and lower(span) is not null and upper(span) is not null),
  all_day boolean not null default false,
  synced_at timestamptz not null default now()
);
create index booking_busy_span on public.booking_busy using gist (profile_id, span);  -- btree_gist is installed (B2)
create index booking_busy_connection on public.booking_busy (connection_id);
```

`booking_busy` holds no title, no UID and no description.

**RLS and grants.** Both tables:

```sql
alter table … enable row level security;   -- no policy
revoke all on … from anon, authenticated;
```

`service_role` keeps its default access, which the `@real` specs use to read and arrange rows. Clients reach both
tables only through the functions in A.4.

**Vault clean-up trigger.** `booking_calendar_secret_clear()` is a `before delete on public.connections for each row`
trigger, security definer, owned by postgres. It runs:

```sql
vault.update_secret(old.vault_secret_id, '', 'calendar-removed:' || old.id, null)
```

so a removal and an account's deletion cascade both empty the URL (postgres may not delete Vault rows; an emptied entry
counts as unset, as `scripts/local-booking-vault.mjs` says). Revoke `execute` from public, anon and authenticated.

### A.4 Functions

All of them are `security definer set search_path = ''`. They raise `linkyo:<code>` errors with `errcode = 'P0001'`,
naming the field in `detail`. Every function that calls `booking_settings_lock` also declares
`set lock_timeout = '3s'`.

**Owner (authenticated only):** revoke from public and anon, grant to authenticated.

1. `booking_calendar_add(url text, label text) returns jsonb` → `{"id": uuid, "label": text, "host": text}`.
   - `me := booking_owner_id()`, then `perform booking_settings_lock(me)`.
   - **Normalise:**
     - trim;
     - a leading `webcal://` or `webcals://` becomes `https://`; any other scheme is refused;
     - lower-case the host only.
   - **Refuse** with `linkyo:invalid`, detail `url`, when:
     - the address is longer than 2048 characters;
     - it holds whitespace or control characters;
     - it does not match `^https://[^/?#\s@:]+(/[^\s]*)?$` (this rules out userinfo and an explicit port);
     - the host is an IPv4 literal (`^[0-9.]+$`) or holds `[`;
     - the host has no dot;
     - the host fails `host_format`.
   - **Label:** trim and collapse whitespace. If empty, derive it from the host:
     - `google.com` or `*.google.com` → `Google`;
     - `outlook.office365.com`, `outlook.live.com`, `outlook.office.com` → `Outlook`;
     - `*.icloud.com` → `iCloud`;
     - else the host, cut to 40 characters.

     More than 40 characters → `linkyo:invalid`, detail `label`.
   - `url_hash := encode(extensions.digest(normalised, 'sha256'), 'hex')`. A duplicate for this account →
     `linkyo:conflict`, detail `duplicate`.
   - Count the account's `ics` rows: `>= booking_limit('max_calendars')` (3) → `linkyo:limit`, detail `calendars`.
   - Rate brake: `booking_limit_take('calendar_add', me::text, me, booking_limit('calendar_adds_day'), 86400)`.
     Refused → `linkyo:limit`, detail `calendar_adds`.
   - `vault.create_secret(normalised, 'calendar:' || new_id, 'Linkyo busy calendar')`. Pre-generate `new_id` with
     `gen_random_uuid()`.
   - Insert the row (state `new`).
   - Bump the revision (`booking_revision_bump(me)`).
2. `booking_calendar_remove(connection uuid) returns void`.
   - Takes the lock.
   - A row that is not the caller's, or does not exist → `linkyo:notFound`.
   - Supersedes the connection's queued, unclaimed (or lease-lapsed) `calendar_stale` rows
     (`snapshot->'calendar'->>'id' = connection::text`).
   - Deletes the row. The trigger empties Vault and the cascade removes the spans.
   - Bumps the revision.
3. `my_booking_calendars() returns table (id uuid, label text, host text, state text, stale boolean,
   last_read_at timestamptz, last_ok_at timestamptz, last_error text, events integer, created_at timestamptz)`.
   - Returns the caller's rows, oldest first.
   - `stale := coalesce(last_ok_at, created_at) <= booking_clock() - make_interval(mins => booking_limit('calendar_stale_minutes'))`.
   - Never returns the URL, the Vault id, the url_hash, the claim or the etag.
4. `my_booking_busy(from_at timestamptz, to_at timestamptz) returns table (start_at timestamptz, end_at timestamptz,
   all_day boolean)`.
   - The caller's spans overlapping `[from_at, to_at)`, for the week view.
   - At most 31 days → `linkyo:invalid`, detail `range`.
   - Ordered by start, capped at 2000 rows.
5. `booking_feed_stop() returns void`. Takes the lock, then `feed_token_hash = null, feed_rotated_at = null`, then
   bumps the revision.
6. `booking_feed_rotate()`: copied whole (A.2).

**Service role only:** revoke from public, anon and authenticated; grant to service_role.

7. `booking_calendars_claim(max_rows integer, lease_seconds integer, min_age_seconds integer, handle text default null,
   connection uuid default null, account uuid default null)` returns:

   ```
   table (id uuid, profile_id uuid, claim uuid, url text, etag text, last_modified text, time_zone text,
          window_from timestamptz, window_to timestamptz, own_ids uuid[])
   ```

   - `moment := booking_clock()`. `max_rows` is clamped to 0..10, `lease_seconds` to 10..120, `min_age_seconds` to 0..3600.
   - Candidates: `provider = 'ics'` and:
     - `(claimed_until is null or claimed_until < moment)`;
     - `(last_read_at is null or last_read_at <= moment - min_age)`;
     - `(state <> 'broken' or last_read_at <= moment - interval '1 hour')`.
   - Scope:
     - `handle` given: the account whose public username it is (resolve as `booking_availability` does);
     - `account` given: `profile_id = account`;
     - `connection` given: `c.id = connection` (and, with `account`, that account's).
   - The job's call (`handle`, `connection` and `account` all null) and the visitor refresh (`handle`) take only accounts
     whose `booking_settings.enabled` is true. The owner's read (`connection` given) works whatever `enabled` is.
   - Order `last_read_at nulls first`, `limit max_rows`, `for update of c skip locked`.
   - Set `claim = gen_random_uuid(), claimed_until = moment + lease, last_read_at = moment`.
   - `url` comes from `vault.decrypted_secrets` by `vault_secret_id`. An empty or missing secret: skip the row and mark
     it `broken`/`not_found`.
   - The read window:
     - `horizon_days := greatest(s.max_days_ahead, coalesce(max(services.max_days_ahead), 0))`;
     - `window_from := moment - interval '1 day'`;
     - `window_to := moment + make_interval(days => horizon_days + 1 + booking_limit('calendar_window_extra_days'))`.
   - Conditional fields: `etag` and `last_modified` are returned only when all of these hold:
     - `state = 'ok'`;
     - `window_end >= moment + make_interval(days => horizon_days + 1)`;
     - `read_zone = s.time_zone`.

     Otherwise both are null and a full read follows.
   - `own_ids` holds the account's booking ids with `ends_at >= window_from - interval '1 day'`, any status, at most 5000.
8. `booking_calendar_store(connection uuid, claim uuid, spans jsonb, etag text, last_modified text,
   window_end timestamptz, read_zone text) returns boolean`.
   - False when the row does not hold this live claim; nothing changes then.
   - `spans` is a JSON array of `{"start": iso, "end": iso, "allDay": bool}`. It must hold at most
     `booking_limit('calendar_max_spans')` (5000) items, each with `start < end`; else `linkyo:invalid`, detail `spans`.
   - In one statement block:
     - delete the connection's `booking_busy` rows;
     - insert the new rows (`tstzrange(start, end, '[)')`);
     - update the connection: `state 'ok', last_ok_at = moment, last_error = null`, etag and last_modified (null when
       blank, cut to the column limits), `window_end, read_zone, events = count, claim = null, claimed_until = null`;
     - supersede queued `calendar_stale` rows of the connection that are unclaimed or lease-lapsed.
9. `booking_calendar_not_modified(connection uuid, claim uuid) returns boolean`. Same claim rule as `store`. Sets
   `state 'ok', last_ok_at = moment, last_error = null`, clears the claim and supersedes queued stale rows.
10. `booking_calendar_failed(connection uuid, claim uuid, code text, permanent boolean) returns text` → `'stale'`,
    `'broken'` or null (claim lost).
    - `code` must be in the `last_error_known` list, else `linkyo:invalid`, detail `code`.
    - Sets `state = case when permanent then 'broken' else 'stale' end, last_error = code` and clears the claim.
    - **Alert (ADR §12, §13; EG16b; owner decision 18).** When the account's `booking_settings.enabled` is true and
      `coalesce(last_ok_at, created_at) <= moment - make_interval(hours => booking_limit('calendar_alert_hours'))`,
      insert one outbox row:

      ```sql
      insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, due_at,
          expires_at, dedupe_key, snapshot)
        values (null, c.profile_id, 'calendar_stale', 'owner', 0, 0, moment, moment + interval '24 hours',
          'calendar_stale:' || c.id || ':' || to_char(moment at time zone 'Europe/Berlin', 'YYYY-MM-DD'),
          jsonb_build_object('kind', 'calendar_stale', 'recipient', 'owner',
            'owner', public.booking_owner_contact(c.profile_id),
            'calendar', jsonb_build_object('id', c.id, 'label', c.label, 'host', c.host,
              'lastOkAt', c.last_ok_at, 'since', coalesce(c.last_ok_at, c.created_at)),
            'busyStale', s.busy_stale))
      on conflict on constraint dedupe_key_unique do nothing;
      ```

      This uses the same constraint names as `booking_link_resend`. Check the column list against B2's table:
      `bookingless_kinds` needs `booking_id null` and `dedupe_key` set. This gives one row per connection and Berlin
      day; a second failure the same day inserts nothing. The B5 job sends it.
11. `booking_feed(token_hash text) returns jsonb`. It answers null for:
    - a hash that is not `^[0-9a-f]{64}$`;
    - no settings row with this `feed_token_hash`;
    - an account that is not `is_active`.

    Otherwise it answers:

    ```json
    {"locale": owner_locale, "timeZone": time_zone, "names": feed_includes_names,
     "events": [{"id", "sequence", "status", "start", "end", "updatedAt", "service", "firstName"}]}
    ```

    - Events are bookings of the account with `ends_at >= moment - make_interval(days => booking_limit('feed_past_days'))`
      (30).
    - Statuses: `requested` and `confirmed` at any time; `completed` and `no_show` (only in the past window). Not
      `pending_code`, `cancelled_*`, `declined` or `expired`.
    - Ordered by start, at most 2000 events.
    - `service` is `service_title` and `firstName` is `split_part(btrim(visitor_name), ' ', 1)`. Both are null unless
      `feed_includes_names`; `firstName` is also null when the name was erased.
    - It **never selects** e-mail, phone, address, note, place detail, reference or any token column. pgTAP asserts the
      exact key set.

**Internal (nobody from outside):** revoke from public, anon and authenticated.

12. `booking_owner_contact(account uuid) returns jsonb` → `{displayName, email, locale, timeZone, discreet}`, computed
    exactly as `booking_snapshot`'s `owner` object (`20261222100000_booking_send_review.sql`): `notify_email` once
    verified, else `auth.users.email`; locale `coalesce(owner_locale, profiles.locale)`. pgTAP compares it with
    `booking_snapshot(...)->'owner'` on those keys for a fixture booking.

### A.5 Cron

```sql
select cron.schedule('linkyo-booking-calendars', '*/15 * * * *', $$select public.worker_call('booking-calendars')$$);
```

- The route answers 202 and works in `after()` (C.1).
- The heartbeat job name is `booking-calendars` (`booking_heartbeat.job_format` allows it).

### A.6 Slots: busy spans in SQL

**`booking_slot_problems`** adds `'busy'` **after** `'taken'`, the last problem. With `s` the account's settings,
`opt_before` and `opt_after` the option's buffer plus travel (the same values the `taken` check uses), and
`to_at = from_at + minutes`:

```sql
if (s.busy_stale = 'closed' and exists (select 1 from public.connections c where c.profile_id = account
      and c.provider = 'ics'
      and coalesce(c.last_ok_at, c.created_at) <= moment - make_interval(mins => public.booking_limit('calendar_stale_minutes'))))
   or exists (select 1 from public.booking_busy y where y.profile_id = account
      and (not y.all_day or s.busy_all_day)
      and y.span && tstzrange(from_at - make_interval(mins => opt_before), to_at + make_interval(mins => opt_after), '()'))
then problems := problems || 'busy'; end if;
```

- A busy span counts as a booking with **no buffers of its own** (§5 step 7, EG16e). A start is fine when
  `from_at >= busy.end + before` or `busy.start >= to_at + after`. Hence the open range: touching edges are fine.
- `except_booking` does not apply to busy spans (own UIDs are dropped at import).
- Visitors are refused with `busy` (`booking_visitor_answer` already maps it). Owner add and move get `busy` as a
  warning (only `taken` is hard), which `WARNINGS` in `real-client.ts` already lists.

**`booking_availability`** adds three keys to its jsonb:
- `busy`: `[{"start": iso, "end": iso}]`. These are the account's spans overlapping the same widened range the function
  uses for `bookings`, with all-day spans only when `busy_all_day`, ordered by start.
- `busyClosed`: `busy_stale = 'closed'` and a stale connection exists, judged as above at `booking_clock()`.
- `calendarsDue`: an `ics` connection whose `last_read_at` is null or `<= moment - calendar_read_minutes`, and that is
  not under a live claim.

### A.7 Limits

Add these names to `booking_limit` (copied whole); builder A also adds them to `features/bookings/limits.ts`:

| SQL name | value | TS name |
|---|---|---|
| `max_calendars` | 3 | `maxCalendars` |
| `calendar_adds_day` | 10 | `calendarAddsDay` |
| `calendar_read_minutes` | 15 | `calendarReadMinutes` |
| `calendar_stale_minutes` | 30 | `calendarStaleMinutes` |
| `calendar_alert_hours` | 6 | `calendarAlertHours` |
| `calendar_manual_read_seconds` | 60 | `calendarManualReadSeconds` |
| `calendar_max_spans` | 5000 | `calendarMaxSpans` |
| `calendar_window_extra_days` | 8 | `calendarWindowExtraDays` |
| `feed_past_days` | 30 | `feedPastDays` |

`limits.test.ts` reads the newest `booking_limit` by itself. `booking_limits.scope_known`: drop it and re-add it with
`'calendar_add'` appended.

### A.8 Tests that builder A owns

**`supabase/tests/bookings_calendars.test.sql`** (new). It uses `begin; … no_plan(); … rollback`, with the
`booking_clock` replacement and the `pg_temp` helpers of `bookings_scheduler.test.sql`. Fixture accounts get an
`auth.users` row, a profile, a site and settings with `enabled`, and Vault origin and secret rows for `worker_call`.
Cases, each its own `select ok/is/throws_ok`:

1. **Structure.**
   - Both tables exist with RLS on and no policy.
   - `has_table_privilege` is false for anon and authenticated on both tables.
   - `connections` columns equal the A.3 list exactly; there is no `url` column.
   - The gist index exists.
   - Each check constraint refuses a bad row.
2. **Grants.**
   - Owner functions (`booking_calendar_add(text,text)`, `booking_calendar_remove(uuid)`, `my_booking_calendars()`,
     `my_booking_busy(timestamptz,timestamptz)`, `booking_feed_stop()`, `booking_feed_rotate()`) run for authenticated
     and not anon.
   - Service functions (`booking_calendars_claim(integer,integer,integer,text,uuid,uuid)`,
     `booking_calendar_store(uuid,uuid,jsonb,text,text,timestamptz,text)`, `booking_calendar_not_modified(uuid,uuid)`,
     `booking_calendar_failed(uuid,uuid,text,boolean)`, `booking_feed(text)`) run for service_role only.
   - `booking_owner_contact` and `booking_calendar_secret_clear` run for nobody.
   - `worker_call` still runs for nobody.
3. **Add.**
   - `webcal://` becomes `https://`; the host is lower-cased; the default labels are Google, Outlook, iCloud and host.
   - Vault holds the URL under `calendar:<id>`.
   - Each refusal: `http://`, IP literal, port, userinfo, no dot, 2049 characters, 41-character label → `invalid`;
     duplicate → `conflict`; a 4th calendar → `limit`/`calendars`; the 11th add within 24 h (after removals) →
     `limit`/`calendar_adds`.
   - Signed out → `forbidden`.
4. **`my_booking_calendars`.**
   - The key set has no `url`, `vault_secret_id`, `url_hash`, `etag` or `claim`.
   - `stale` is false at 29 min 59 s and true at 30 min 00 s since `last_ok_at`.
   - A never-read row turns stale 30 minutes after `created_at`.
5. **Remove.**
   - Another account's id → `notFound`.
   - The secret becomes `''` named `calendar-removed:<id>`; spans are gone; a queued `calendar_stale` row is
     `superseded`.
6. **Account deletion** empties its calendar secrets (the trigger runs inside the cascade).
7. **Claim.**
   - A claimed row is not claimed again; the lease lapses, then it is.
   - `min_age` is respected.
   - A broken row is retried only after 1 h.
   - The job call skips accounts with `enabled = false`; the `connection` call does not.
   - `handle`, `account` and `connection` scope the claim.
   - `url` is the decrypted URL.
   - The window bounds follow `max_days_ahead` (settings and service).
   - Conditional fields are null after a zone change and when `window_end` falls short.
   - `own_ids` holds the account's booking ids.
8. **Store, not modified, failed.**
   - A lost claim → false or null and nothing changed.
   - Store replaces spans, sets `ok`, `events` and `window_end`; 5001 spans → `invalid`.
   - Etag is cut and blank etag becomes null.
   - Transient → `stale`, permanent → `broken`; an unknown code → `invalid`.
9. **Alert.**
   - At 5 h 59 min without a good read: no row. At 6 h: one row with kind `calendar_stale`, null `booking_id`,
     recipient `owner`, dedupe `calendar_stale:<id>:<Berlin date>`, expiry +24 h, and the snapshot keys.
   - Owner e-mail: the verified notify address, else the account's.
   - A second failure the same Berlin day adds no row; the next Berlin day adds one.
   - The Berlin date uses Berlin time: in winter a failure at 23:30 UTC belongs to the next date.
   - `enabled = false` → no row.
   - A later `store` supersedes the queued row.
10. **Slots.**
    - A busy span blocks an overlapping start.
    - Buffers and travel apply against busy:
      - option of 60 min, `buffer_after` 15, place `travel_before` 30, busy 10:00–11:00 Berlin;
      - starts at 09:00 and 11:00 → `busy`;
      - 09:45 → `busy` (ends 10:45);
      - 08:45 is fine (ends 09:45, +15 = 10:00);
      - 11:30 is fine (11:00 + 30).
    - An all-day span counts only with `busy_all_day`.
    - `busy_stale = closed` with one stale connection → every start `busy`; with `open` → not.
    - A new connection younger than 30 min does not close anything.
    - Another account's spans count for nothing.
    - `booking_create` answers `busy`.
    - `booking_owner_add` returns warning `busy`, `saved:false`, and saves with override.
11. **Availability.**
    - `busy` holds exactly the spans in range (all-day filtered).
    - `busyClosed` and `calendarsDue` are true and false in the right cases.
12. **Feed.**
    - An unknown, malformed or rotated hash → null; after `booking_feed_stop` → null; an inactive account → null.
    - The window covers upcoming plus the last 30 days; the statuses follow A.4 #11.
    - The exact key set is `{id, sequence, status, start, end, updatedAt, service, firstName}`.
    - Names off → service and firstName null. Names on → the first word of the name. An erased name → null.
    - `booking_feed_rotate` sets `feed_rotated_at`.
13. **Settings.** `booking_settings_save('{"busy_all_day": false}', rev)` saves and bumps the revision. An unknown key is
    still refused.
14. **Cron and worker.**
    - The job `linkyo-booking-calendars` exists at `*/15 * * * *` with the command above.
    - The enum is `{bookings, booking-calendars}`.
    - `worker_call('booking-calendars')` posts to `<origin>/api/maintenance/booking-calendars` (read
      `net.http_request_queue` as `bookings_scheduler.test.sql` does for `bookings`).
15. **`booking_owner_contact`** equals `booking_snapshot(...)->'owner'` on its keys.

**Edits to existing tests:**
- `supabase/tests/ai.test.sql:298-301`: the cron list gains `'linkyo-booking-calendars'`, sorted right after
  `'linkyo-ai-cleanup'`.
- `supabase/tests/bookings_scheduler.test.sql`:
  - the enum assertion becomes `array['bookings', 'booking-calendars']`, with the message "the enum holds the two jobs";
  - the `worker_call('storage-purge')` refusal stays.
- `supabase/tests/bookings.test.sql`:
  1. the `linkyo-booking-%` cron row list gains `'linkyo-booking-calendars | */15 * * * * | select public.worker_call(''booking-calendars'')'`;
  2. the service-only grant list gains the five service functions;
  3. "the owner's 20 functions" becomes 25 (add the five owner functions);
  4. the internal list gains `booking_owner_contact` and `booking_calendar_secret_clear`;
  5. the lock counts: "27 of them" becomes the measured number. Expected: 30, with the owner's settings 12 → 15
     (`booking_calendar_add`, `booking_calendar_remove`, `booking_feed_stop`). Measure with the query in the test,
     then fix the sentence;
  6. the hidden-column assertions still refuse `feed_token_hash`.

**Types:** `pnpm db:types` (under flock) regenerates `apps/web/src/lib/supabase/database.types.ts`. Builder A commits it.

---

## B. Parser and fetch (builder B)

### B.1 `features/ai/server/safe-fetch.ts`: a backward-compatible extension

1. `SafeFetchOptions.conditional?: { etag?: string | null; lastModified?: string | null }`. When set, send
   `If-None-Match` and/or `If-Modified-Since` on every hop. Drop values with characters outside `\x21-\x7e` (etag) or
   `\x20-\x7e` (date).
2. A `304` answer to a request with `conditional` becomes
   `{ ok: true, notModified: true, url, status: 304, contentType: "", body: "" }`. Without `conditional`, a 304 stays
   `fail("failed", 304)` as today.
3. The `ok: true` result gains `etag?: string` and `lastModified?: string` from the response headers. They are kept
   only when printable ASCII and at most 200 and 64 characters long.
4. **No new `SafeFetchReason`**: `sources/website.ts failureStatus` switches over the union.
5. Current callers (import-links, `sources/website.ts`, `linkinbio.ts`) change in nothing.

**Tests** in `safe-fetch.test.ts`, on the existing local test server:
- `text/calendar; charset=UTF-8` is accepted with `accept: "text/calendar"` (EG16d: a test only);
- `If-None-Match` is sent, and a 304 → `notModified`;
- a 304 without `conditional` stays `failed`;
- etag and last-modified are read back, and an over-long or non-ASCII one is dropped;
- an 8 MiB body passes with `maxBytes: 8 * 1024 * 1024`, and 8 MiB + 1 byte → `tooLarge`.

### B.2 `features/bookings/server/calendar-fetch.ts` (new)

```ts
export const CALENDAR_MAX_BYTES = 8 * 1024 * 1024;
export const CALENDAR_FETCH_MS = 15_000;
export const CALENDAR_PARSE_MS = 3_000;
/** Production: createSafeFetcher({ totalTimeoutMs: 15_000, maxBytes: 8 MiB, userAgent: "LinkyoCalendar/1.0 (+<impressum>)" }).
 *  Local only: with BOOKING_CALENDAR_TEST_PORT set and VERCEL unset, every host resolves to 127.0.0.1 on that port over
 *  http (allowLoopbackForTests), so @real specs read e2e/mocks/calendar.handler.mjs. Ignored when VERCEL is set. */
export function calendarFetcher(env?: NodeJS.ProcessEnv): SafeFetch;

export type CalendarError = "blocked" | "not_found" | "gone" | "not_calendar" | "too_large" | "timeout" | "http_error" | "parse_timeout";
export const PERMANENT: ReadonlySet<CalendarError>;   // blocked, not_found, gone, not_calendar, too_large

export type CalendarRead =
  | { kind: "ok"; spans: BusySpan[]; etag: string | null; lastModified: string | null; stats: ImportStats }
  | { kind: "notModified" }
  | { kind: "failed"; code: CalendarError; permanent: boolean };

/** One read: fetch (accept "text/calendar", robots off, conditional when given), then parseBusy. Never logs the URL. */
export async function readCalendar(fetcher: SafeFetch, input: {
  url: string; etag: string | null; lastModified: string | null;
  zone: string; windowFrom: Date; windowTo: Date; ownIds: ReadonlySet<string>; now?: () => number;
}): Promise<CalendarRead>;
```

**How safe-fetch answers map to `CalendarError`:**

| safe-fetch answer | code |
|---|---|
| `blocked` or `robots` | `blocked` |
| `notFound` | `not_found` |
| `timeout` | `timeout` |
| `tooLarge` | `too_large` |
| `type` | `not_calendar` |
| `failed` with status 404, 410, 401 or 403 | `gone` |
| `failed`, anything else | `http_error` |
| no `BEGIN:VCALENDAR` | `not_calendar` |
| parse deadline passed | `parse_timeout` |

**Tests** in `calendar-fetch.test.ts`:
- the mapping table;
- `PERMANENT`;
- the fetcher seam is ignored with `VERCEL=1`, as in `event-feeds/server/config.test.ts`;
- the URL never appears in thrown errors or logs: spy `console.*` and assert no path or query appears.

### B.3 `features/bookings/server/ical-import.ts` (new, pure: no I/O)

```ts
export interface BusySpan { start: string; end: string; allDay: boolean }  // UTC ISO, end exclusive
export interface ImportStats { events: number; instances: number; skipped: number; unsupported: number; zoneGuessed: number; truncated: boolean }
export class CalendarParseError extends Error { code: "not_calendar" | "parse_timeout" }
export function parseBusy(text: string, options: {
  zone: string;                 // the account's IANA zone: floating times and all-day dates
  windowFrom: Date; windowTo: Date;
  ownIds: ReadonlySet<string>;  // lower-case booking UUIDs
  maxSpans?: number;            // default BOOKING_LIMITS.calendarMaxSpans (5000)
  deadline?: number;            // epoch ms; default now() + CALENDAR_PARSE_MS
  now?: () => number;
}): { spans: BusySpan[]; stats: ImportStats };
```

**Behaviour:** one linear pass, no regex backtracking across lines.

1. **Lines.**
   - Strip a BOM.
   - Split on CRLF, LF or CR. Unfold continuation lines (leading space or tab).
   - Property names are case-insensitive.
   - Parameters are split outside double quotes. A value is everything after the first `:` outside quotes.
   - Check the deadline every 1000 lines.
   - No `BEGIN:VCALENDAR` before the first `BEGIN:VEVENT` → `not_calendar`.
2. **Components.**
   - Keep a stack.
   - Read `VEVENT` only at depth 1 inside `VCALENDAR`. Ignore everything inside `VALARM`, and ignore `VTODO`,
     `VJOURNAL` and `VFREEBUSY` (noted in README).
   - Read `VTIMEZONE` (TZID, X-LIC-LOCATION, STANDARD/DAYLIGHT with TZOFFSETFROM, TZOFFSETTO, DTSTART, RRULE, RDATE)
     into a zone table.
3. **Times.**
   - `DATE-TIME` with `Z` → UTC.
   - With `TZID` → resolve the zone, then the wall time to an instant through `lib/time/zoned.ts wallToInstant`. A gap
     takes the later instant; an overlap takes the earlier.
   - Without either → floating, in the account's zone.
   - `VALUE=DATE` or a bare `YYYYMMDD` → all-day: local midnight of that date in the account's zone.
4. **Zone resolution, in order:**
   1. the TZID (unquoted; with a leading `/…/` prefix such as `/mozilla.org/20070129_1/` cut) is an IANA name that
      `Intl.DateTimeFormat` accepts;
   2. a Windows zone name through `windows-zones.ts` (B.4);
   3. the `VTIMEZONE`'s `X-LIC-LOCATION` when IANA;
   4. the `VTIMEZONE` offsets: evaluate its STANDARD/DAYLIGHT `RRULE` (YEARLY, BYMONTH, BYDAY with ordinal) and `RDATE`
      to find the offset in force at the wall time;
   5. else the account's zone, counted in `zoneGuessed`.
5. **Event end.**
   - `DTEND`, else `DURATION` (RFC 5545 duration, weeks included).
   - Else a timed event lasts 0 → skipped (blocks nothing); a date event lasts 1 day.
   - An all-day `DTEND` is the exclusive local date.
   - End ≤ start → skipped.
6. **Free and dropped events.**
   - `TRANSP:TRANSPARENT` → free (skipped).
   - `STATUS:CANCELLED` → free. On a `RECURRENCE-ID` override this removes that instance.
   - `X-MICROSOFT-CDO-BUSYSTATUS:FREE` → free; `TENTATIVE`, `BUSY` and `OOF` → busy.
   - A UID (trimmed, lower-cased) in `ownIds` → dropped. This covers the master and its overrides.
7. **Recurrence.**
   - `RRULE` subset:
     - FREQ `DAILY`, `WEEKLY`, `MONTHLY` or `YEARLY`;
     - `INTERVAL`, `COUNT`, `UNTIL` (a date, or UTC, or a local date-time in the event's zone);
     - `BYDAY` (with ordinals for MONTHLY and YEARLY, e.g. `2TU`, `-1FR`);
     - `BYMONTHDAY` (negative allowed), `BYMONTH`, `WKST`;
     - `BYSETPOS` together with MONTHLY+BYDAY.
   - Expand in the event's wall time, so an instance keeps its clock across DST, then convert each instance.
   - `EXDATE` (several lines and comma lists, with TZID or VALUE=DATE) removes instances by exact start.
   - `RDATE` (DATE-TIME, DATE or PERIOD) adds instances.
   - **`RECURRENCE-ID`** (same UID) replaces the matching instance: removes the original, adds the override's own span
     unless free. `RANGE=THISANDFUTURE` is treated as a single instance (README note).
   - An unsupported rule part (FREQ `HOURLY`, `MINUTELY` or `SECONDLY`, `BYWEEKNO`, `BYYEARDAY`, `BYHOUR`, `BYMINUTE`,
     `BYSECOND`) → only the `DTSTART` instance, counted in `unsupported`.
   - Iteration stops past `windowTo`, at `COUNT` or at `UNTIL`, and after 10,000 candidate steps per event.
8. **Window.** Keep instances overlapping `[windowFrom, windowTo)`. An event whose `DTSTART` lies past `windowTo` and has
   no recurrence is skipped early.
9. **Output.**
   - Merge overlapping or touching spans, timed and all-day separately.
   - Sort by start.
   - Over `maxSpans` → keep the earliest `maxSpans`, `truncated: true`.
   - Never keep a title, UID or description.

### B.4 `features/bookings/server/windows-zones.ts` (new)

A frozen map from Windows time-zone names to IANA names (CLDR `windowsZones` territory "001" mappings, written as data,
with a comment naming the Unicode licence). It covers every name of that table (about 140), with at least
`W. Europe Standard Time` → `Europe/Berlin`, `Romance Standard Time` → `Europe/Paris`, `GMT Standard Time` →
`Europe/London`, `Eastern Standard Time` → `America/New_York`, `Pacific Standard Time` → `America/Los_Angeles`, `Arab
Standard Time` → `Asia/Riyadh`, `Arabian Standard Time` → `Asia/Dubai`, `Egypt Standard Time` → `Africa/Cairo`,
`Turkey Standard Time` → `Europe/Istanbul`, `UTC` → `Etc/UTC`.

Test: every value is accepted by `Intl.DateTimeFormat`.

### B.5 Fixtures: `apps/web/src/features/bookings/__fixtures__/ical/`

All fixtures are **SYNTHETIC** and hand-written to resemble each provider's export style. They are not exports and hold
no real person's data. Use `example.org` and fictional names only.

| File | Content |
|---|---|
| `google.synthetic.ics` | `PRODID:-//Google Inc//Google Calendar 70.9054//EN`, `X-WR-TIMEZONE:Europe/Berlin`, a VTIMEZONE Europe/Berlin, CRLF lines folded at 75 octets. Events: a weekly `RRULE` (BYDAY=MO,WE; UNTIL) with an `EXDATE`; one moved instance (`RECURRENCE-ID` with new times); one cancelled instance (override with `STATUS:CANCELLED`); an all-day `VALUE=DATE` event spanning 3 days; a `TRANSP:TRANSPARENT` event; an event whose UID is the own-booking UUID `0b7e0b7e-0000-4000-8000-000000000001`; a UTC (`Z`) event; one event before and one after the test window. |
| `outlook.synthetic.ics` | `PRODID:Microsoft Exchange Server 2010`, `TZID:W. Europe Standard Time` with its VTIMEZONE (STANDARD/DAYLIGHT RRULEs). Events: a monthly `BYDAY=2TU` with `COUNT`; an `EXDATE;TZID=W. Europe Standard Time`; an all-day event with `X-MICROSOFT-CDO-ALLDAYEVENT:TRUE`; a free event (`X-MICROSOFT-CDO-BUSYSTATUS:FREE` and `TRANSP:TRANSPARENT`); a tentative event (busy); a `RRULE` with `BYMONTHDAY=-1`. |
| `icloud.synthetic.ics` | `PRODID:-//Apple Inc.//macOS 14.0//EN`, **LF-only** line ends. Events: a VTIMEZONE America/New_York with one event in it; a floating-time event (no TZID, no Z); a daily `RRULE` with `COUNT=5` plus an `RDATE`; an event with `DURATION:PT90M` instead of DTEND; an event with `RRULE:FREQ=HOURLY` (unsupported → first instance only); a quoted TZID. |
| `README.md` | Says the files are synthetic, which feature each covers, the window and zone the tests use, and: "**PROGRAMME B7 item 5 stays open (owner item): replace these with real exports from throwaway Google, Outlook and iCloud calendars made by a person on the team; keep the file names' provider part and drop `.synthetic`.**" It lists the README notes of B.3: VFREEBUSY ignored, THISANDFUTURE as a single instance, unsupported RRULE parts. |

### B.6 Unit tests: `features/bookings/server/ical-import.test.ts`

Fixed `now` = `2027-03-01T08:00:00Z`, zone `Europe/Berlin`, window `[2027-02-28T08:00Z, 2027-06-01T00:00Z)`.

1. **RRULE.** Each fixture's recurring event yields exactly the expected UTC spans: the arrays are written in the test.
   That includes the DST change of 2027-03-28 (the 09:00 Berlin instance moves from 08:00Z to 07:00Z).
2. **EXDATE** removes exactly the instance (TZID and DATE forms).
3. **RECURRENCE-ID.** The moved instance is at its new time, the old time is free, and the cancelled override frees its
   instance.
4. **Transparent and cancelled** events give no span. `X-MICROSOFT-CDO-BUSYSTATUS:FREE` gives none; TENTATIVE gives one.
5. **All-day.** A 3-day `VALUE=DATE` event → one span from local midnight to local midnight, `allDay: true`. Missing
   DTEND → 1 day.
6. **Windows zones.** `W. Europe Standard Time` events equal the same events written with `Europe/Berlin`.
7. **VTIMEZONE fallback.**
   - An unknown TZID with a VTIMEZONE of offsets only (+01:00/+02:00 with the EU rules) gives the same instants as
     Europe/Berlin.
   - No VTIMEZONE and an unknown TZID → account zone, `zoneGuessed: 1`.
8. **Floating and LF-only** input parse. Quoted TZID and the `/mozilla.org/…/Europe/Berlin` prefix resolve.
9. **Own UIDs dropped**, in upper and lower case.
10. **DURATION** instead of DTEND; zero-length timed event skipped.
11. **Unsupported RRULE** → only the first instance, `unsupported: 1`.
12. **Merging** of overlapping and touching spans; output sorted; no field but `start`, `end` and `allDay` (assert the
    keys).
13. **Cap.** More than `maxSpans` → `truncated: true`, the earliest kept.
14. **8 MiB file within the budget (EG16a).**
    - Generate in the test about 8 MiB (just under 8,388,608 bytes): 20,000 VEVENTs, a third weekly-recurring with
      EXDATEs and long DESCRIPTION lines folded.
    - `parseBusy` finishes under the default deadline (3 s). Assert the elapsed time is under 3000 ms and the result is
      sane (`truncated` allowed).
    - A second case with `deadline: now + 1` → `CalendarParseError` `parse_timeout`.
15. **Not a calendar** (HTML text) → `not_calendar`.
16. **Window.** Events wholly before or after are not returned; spans crossing the edges are kept whole.

`windows-zones.test.ts` and `calendar-fetch.test.ts` as in B.2 and B.4.

---

## C. Server (builder C)

### C.1 The job: `app/api/maintenance/booking-calendars/route.ts` (new)

Copy the shape of `app/api/maintenance/bookings/route.ts`:

```ts
if (!bookingRoutesOn() || !maintenanceAllowed(request, ["BOOKING_WORKER_SECRET"])) return new Response(null, { status: 404, headers: noStore });
after(async () => { await runCalendarJob(calendarJobEnv()); });
return Response.json({ ok: true, accepted: true }, { status: 202, headers: noStore });
```

GET and POST. `export const maxDuration = 60; runtime = "nodejs"; dynamic = "force-dynamic"`.

`features/bookings/server/calendars.ts` (new):

```ts
export const CALENDAR_JOB = "booking-calendars";            // heartbeat name
export const CALENDAR_BATCH = 8;
export const CALENDAR_LEASE_SECONDS = 60;
export const CALENDAR_JOB_MIN_AGE_SECONDS = 14 * 60;          // a 15-minute cron reads each calendar every run
export const CALENDAR_VISITOR_MIN_AGE_SECONDS = BOOKING_LIMITS.calendarReadMinutes * 60;  // 900
export const CALENDAR_CLAIM_BUDGET_MS = 40_000;
export const CALENDAR_PARALLEL = 4;
export async function runCalendarJob(env): Promise<{ ok: boolean; read: number; notModified: number; failed: Record<CalendarError, number>; spans: number }>;
export async function refreshForVisitor(env, username: string): Promise<void>;          // claim by handle, max 3
export async function readOneForOwner(env, account: string, connection: string): Promise<"read" | "tooSoon" | "notFound">;
export function scheduleCalendarRefresh(username: string, rows: AvailabilityRows): void; // after() + debounce
```

**The job loop:**
1. Claim `CALENDAR_BATCH` rows with lease 60 and min age 840.
2. Read them with `readCalendar`, at most `CALENDAR_PARALLEL` at a time.
3. Write the result:
   - `ok` → `booking_calendar_store(connection, claim, spans, etag, lastModified, windowTo, zone)`;
   - `notModified` → `booking_calendar_not_modified`;
   - `failed` → `booking_calendar_failed(…, code, permanent)`.
4. Loop while time is left under the 40 s claim budget.
5. Write the heartbeat: `booking_heartbeat_beat('booking-calendars', ok)`. `ok` is false only on a database or unexpected
   error; a creator's broken calendar is not a job failure.

**Logs:** one line per run, with counts and codes only. Never a URL, host, label or account id.

### C.2 Slot reads schedule a refresh, they never fetch (EG16c)

- `features/bookings/server/availability.ts`: `AvailabilityRows` passes through the new keys.
- `features/bookings/slots.ts` (C owns it, see C.6) gains the optional fields
  `busy?: readonly {start: string; end: string}[]`, `busyClosed?: boolean` and `calendarsDue?: boolean`.
- `app/api/bookings/[username]/slots/route.ts`: after a good read, `if (read.rows.calendarsDue) scheduleCalendarRefresh(username, read.rows)`.
- `features/bookings/visitor/server/read.ts`, the flow's server read of step 2, does the same.
- `scheduleCalendarRefresh` calls `after(() => refreshForVisitor(env, username))`. It keeps an in-instance debounce
  (`Map<username, epochMs>`, at most once a minute per account, at most 500 keys). SQL's claim (min age 900, skip
  locked, lease) makes parallel refreshes harmless.
- The response is built before `after()` runs. The route **never awaits** a fetch.

**Tests** (`slots/route.test.ts`, extended; mock `next/server` `after` as `maintenance/bookings/route.test.ts` does):
- with `calendarsDue: false` → no `after` registered;
- with `true` → one `after` registered; the mocked fetcher is not called before the response resolves; it is called
  once when the `after` callback runs;
- a second request within the minute registers none.

### C.3 The feed: `app/api/booking-feed/[token]/route.ts` (new; path decision D-3)

```
GET  /api/booking-feed/<64 hex>        (a trailing ".ics" is accepted and cut)
HEAD the same, without a body
other methods → 405
```

1. `!bookingRoutesOn()` → 404, no body.
2. A token that is not `^[0-9a-f]{64}$` → 404, no body (the same answer as an unknown one).
3. Rate limit: `ROUTE_LIMITS.feed` in `features/bookings/server/guard.ts` = 30 a minute per address, through the same
   brake as `slots` → 429 with `Retry-After`.
4. `service.rpc("booking_feed", { token_hash: sha256hex(token) })`. Null → 404, no body. A database error → 503,
   `no-store`, no body.
5. `body = buildFeed(data, t)` with `t` = the messages of `data.locale`.
6. `etag = "\"" + sha256hex(body).slice(0, 32) + "\""`. A matching `If-None-Match` → 304 with `ETag` and
   `Cache-Control`.
7. Headers on 200:
   - `Content-Type: text/calendar; charset=utf-8`;
   - `Cache-Control: private, max-age=300`;
   - `ETag`;
   - `X-Robots-Tag: noindex`;
   - `Referrer-Policy: no-referrer`;
   - `X-Content-Type-Options: nosniff`;
   - `Content-Disposition: inline; filename="linkyo.ics"`.
8. **Never log the token or its hash.**

`features/bookings/server/feed.ts` (new):

```ts
export function buildFeed(data: FeedData, t: (key: "feedTitle" | "feedEvent") => string): string;
```

It uses `lib/ics.ts buildCalendar`, extended by C as follows:
- `IcsCalendar` gains `name?: string` (`X-WR-CALNAME`), `refresh?: string` (it writes
  `REFRESH-INTERVAL;VALUE=DURATION:<d>` **and** `X-PUBLISHED-TTL:<d>`, with `<d>` checked against `DURATION`) and
  `calscale?: true` (`CALSCALE:GREGORIAN`);
- method `PUBLISH` is added to `IcsMethod`.

The feed calendar is:
- `PRODID:-//Linkyo//Bookings Feed//EN`, `METHOD:PUBLISH`, name `t("feedTitle")`, refresh `PT1H`.
- Each event:
  - `UID` = the booking id (bare UUID);
  - `DTSTAMP` = `updatedAt`;
  - `DTSTART` and `DTEND` in UTC;
  - `SEQUENCE`;
  - `STATUS` `TENTATIVE` for `requested`, else `CONFIRMED`;
  - `SUMMARY` = names on: `"<service> · <firstName>"` (`service` alone when `firstName` is null); names off:
    `t("feedEvent")`.
- **No** LOCATION, DESCRIPTION, URL, ORGANIZER, ATTENDEE or VALARM.
- `lib/ics.test.ts` covers the new calendar fields.

**Tests:**
- `features/bookings/server/feed.test.ts` (ADR §25): "the feed builder never adds a manage link, e-mail, phone or
  address".
  - Given a row whose service title and name are ordinary, the output holds none of `mailto:`, `@`, `ATTENDEE`,
    `ORGANIZER`, `LOCATION`, `DESCRIPTION`, `URL:`, `/termin`, `#t=`, nor the fixture's phone, address or e-mail
    strings.
  - Names off → `SUMMARY:Buchung` (de), `Booking` (en), `حجز` (ar).
  - Names on → `SUMMARY:Massage 60 · Lena`.
  - It holds `REFRESH-INTERVAL;VALUE=DURATION:PT1H` and `X-PUBLISHED-TTL:PT1H`.
  - It parses back with `parseCalendar`.
- `app/api/booking-feed/[token]/route.test.ts`:
  - flag off → 404 with an empty body;
  - a malformed token → 404;
  - unknown → 404;
  - known → 200 with the headers above;
  - a matching `If-None-Match` → 304;
  - HEAD → no body;
  - POST → 405;
  - rate limited → 429.
- `app/api/limits.test.ts` gains a row for the feed.

### C.4 Owner API: `calendarRead`

The configuration writes are authenticated RPCs from the browser, as B6 does for settings: `booking_calendar_add`,
`booking_calendar_remove`, `booking_settings_save` (`busy_stale`, `busy_all_day`, `feed_includes_names`),
`booking_feed_rotate` and `booking_feed_stop`. Only the read, which fetches, goes through the server.

- `features/bookings/server/owner.ts` `ownerBody` gains
  `{ action: "calendarRead", connection: uuid }`. The burst brakes stay as they are (120 a minute per address, 60 per
  account).
- `runOwnerAction` calls `readOneForOwner(env, userId, connection)`. That runs
  `booking_calendars_claim(1, 60, BOOKING_LIMITS.calendarManualReadSeconds, null, connection, userId)`:
  - none claimed and the row exists for the user → `{ ok: false, error: "tooSoon" }` (429);
  - no such row → `notFound` (404);
  - else the read runs **inline** (at most 15 s plus the parse) and stores → `{ ok: true }` (200).
- `app/api/bookings/owner/route.ts` sets `export const maxDuration = 30`.
- Tests in the owner route tests: the zod schema, `tooSoon`, `notFound`, another account's connection → `notFound`,
  and success writes via store.

### C.5 The stale e-mail (ADR §11, §12; template `booking-calendar-stale`)

- `features/email/types.ts`: the `EmailTag` union gains `"booking-calendar-stale"`.
- `features/email/templates/booking-mail.ts`:
  - `BOOKING_MAIL_KINDS` gains `"calendar_stale"`, and `TAGS.calendar_stale = "booking-calendar-stale"`.
  - `compose` gets `case "calendar_stale": return staleMail(input, locale, t)`.
  - `staleMail` is modelled on `notifyCodeMail`:
    - `to` = `snapshot.owner.email` (`addressOr`);
    - locale = owner's (`bookingMailLocale` already reads `owner.locale`);
    - `since` = `calendar.since` formatted with date and time in `owner.timeZone`;
    - blocks: lead, the open or closed sentence by `busyStale`, the action sentence, a button to
      `${site}/${locale}/app/bookings/options#kalender`, then the once-a-day line;
    - signature `email.booking.signatureOwner`, `fromName: t("email.booking.fromOwner")`, `headers: HEADERS`;
    - `label` goes in `<bdi>`, as other names do, and Arabic is isolated through the existing path.
  - A snapshot without an address or calendar → `BookingMailError`.
- `features/bookings/server/outbox.ts`: `renderRow` accepts the kind through `isBookingMailKind`. It needs no secret.
  Verify that `processRow` needs no booking for it, as for `notify_email_code`.
- Tests:
  - the mail test file renders de, en and ar from a fixture snapshot;
  - the subject, the tag, the button link and the open and closed variants are right;
  - no URL of the calendar appears (the snapshot has none; assert the rendered text holds no `https://` except the
    dashboard link).

**Words.** Builder C edits `messages/{de,en,ar}.json`, and only these keys (C.8).

### C.6 Slot engine parity (TS ↔ SQL)

`features/bookings/slots.ts`:
- `SlotProblem` gains `"busy"`. `judge()` pushes it **after** `taken`, exactly as A.6:

  ```ts
  const busy = data.busyClosed || data.busy.some((span) => span.start < to + option.after * MINUTE_MS && span.end > from - option.before * MINUTE_MS);
  ```

- A day whose problems are only `cap`, `taken` or `busy` is `full` (decision D-8).
- Update the header comment ("Busy spans of connected calendars join both sides in slice 7" becomes present tense).
- Tests in `slots.test.ts`:
  - the A.8 case-10 grid (09:00, 09:45, 11:00 busy; 08:45 and 11:30 free);
  - `busyClosed`;
  - edges equal;
  - a day full by busy.

`features/bookings/slots-sql.test.ts` (`LINKYO_LOCAL_DB=1`):
- With probability 0.5 per account, insert:
  - one `ics` connection (`select vault.create_secret('https://example.org/p.ics', 'calendar:' || id)`; `last_ok_at`
    fresh, or with probability 0.25 older than 30 minutes);
  - 1–6 busy spans in range (a quarter all-day, some touching option edges);
  - random `busy_all_day` and `busy_stale`.
- The 10,000 cases and the edges must still agree. Update the header comment.

**Run parity under flock:**
`flock /tmp/linkyo-db.lock env LINKYO_LOCAL_DB=1 pnpm --filter @linkyo/web exec vitest run src/features/bookings/slots-sql.test.ts`.

Also verify that a visitor-side `busy` refusal is worded like `taken` in the flow (`features/bookings/visitor`), and add
a unit case.

### C.7 Infrastructure and e2e that builder C owns

- **`e2e/mocks/calendar.handler.mjs`** (new). `port = Number(process.env.MOCK_CALENDAR_PORT ?? 54396)`. Routes:
  - `GET /c/<name>.ics` serves `src/features/bookings/__fixtures__/ical/<name>.synthetic.ics`, or the in-memory
    calendar a test put under that name. It sends `text/calendar; charset=UTF-8` and a strong ETag, and answers 304 on
    `If-None-Match`.
  - `PUT /c/<name>.ics` (body = ICS) replaces the calendar a test serves under that name.
  - `POST /mode/<name>` with `{"status": 500|404|200}` makes that name fail or recover.
  - `GET /count/<name>` → `{"count": n}` requests seen.
  - `POST /reset/<name>` clears its state.

  Names are per test (`uniqueName`), so parallel workers never share one.
- **`e2e/bookings-calendars-real.spec.ts`** (new; every test tagged `@real`). It seeds through the service client and
  the `bookings` helpers, and adds calendars as `https://cal-<tag>.example.org/c/<name>.ics`. The seam resolves every
  host to the mock.
  1. "a busy event blocks a time; buffers and travel apply". After the job (POST
     `/api/maintenance/booking-calendars`, `Bearer local-maint`, then poll `connections.last_ok_at`), the slots API does
     not offer 09:00, 09:45 or 11:00 and offers 08:45 and 11:30, with the A.8 #10 option.
  2. "a slot request never fetches; an old copy is refreshed after the answer":
     - a fresh copy → the count is unchanged after the slots GET;
     - set `last_read_at` 20 min back → the slots GET answers, then within 10 s the count is +1 and `last_ok_at` is
       newer.
  3. "conditional read": the second job run sends `If-None-Match`, the mock answers 304, `last_ok_at` moves and the
     spans stay.
  4. "the feed subscribes, rotation kills the old address" (calls the RPCs as the signed-in owner):
     - rotate → GET 200 `text/calendar` with the booking's UID, none of the visitor's e-mail, phone, address or the
       manage path;
     - names off → `SUMMARY:Buchung`; names on → service and first name;
     - `If-None-Match` → 304;
     - rotate again → the old token 404, the new one 200;
     - stop → 404.
  5. "a stale calendar alerts once a day and follows busy_stale" (EG16b):
     - mode 500, `last_ok_at` 7 h back;
     - two job runs → exactly one `calendar_stale` row; after `POST /api/maintenance/bookings` one captured e-mail in
       `EMAIL_CAPTURE_DIR` with tag `booking-calendar-stale`;
     - `busy_stale = open` → slots offered; `closed` → none;
     - mode 200 plus a job run → slots back, and no further row.
  6. "removing a calendar deletes its address and spans": the Vault secret is `''`, `booking_busy` is empty for it.
- **`e2e/bookings-load-real.spec.ts`**: a second test, "… with three calendars @real".
  - Seed 3 connections × 1,500 spans across the window (about 100 inside the 7 measured days).
  - The slot API p95 ≤ 300 ms (ADR §24).
  - Log p50/p95 beside the run without calendars.
- **`e2e/bookings-http-real.spec.ts`**, its "bookings off" part: `/api/booking-feed/<64×a>` and
  `/api/maintenance/booking-calendars` answer 404 with no body.
- **`e2e/production-shape.spec.ts`**:
  - `BOOKINGS_ABSENT` gains `{ method: "GET", path: "/api/booking-feed/" + "a".repeat(64) }`;
  - a test "no calendars job: POST /api/maintenance/booking-calendars with a maintenance secret" → 404, empty, beside
    the bookings job's test;
  - run `node scripts/check-production-shape-forced.mjs` and report the new "N of M rows fail" (expected: two more rows
    than today, all failing with the flag forced).
- **`lib/server/maintenance.test.ts:71`**: the wording now covers both routes that name `BOOKING_WORKER_SECRET`. Add a
  case for the new route.
- **`.github/workflows/ci.yml`**, the e2e-bookings job:
  - env `MOCK_CALENDAR_PORT: 54396`, `BOOKING_CALENDAR_TEST_PORT: 54396`, `E2E_MOCKS: 1`;
  - the spec list gains `e2e/bookings-calendars-real` (desktop) and `e2e/bookings-calendars-real-app` (D's spec,
    desktop and mobile; add it now, D creates the file).
- **`turbo.json`**: add `BOOKING_CALENDAR_TEST_PORT` beside `TICKETMASTER_API_BASE`.
- **`apps/web/.env.example`**: a commented local-only line for `BOOKING_CALENDAR_TEST_PORT`.

### C.8 Words builder C adds (exact; only these keys)

`email.booking`:

| key | de | en | ar |
|---|---|---|---|
| `subject.calendar_stale` | Wir können deinen Kalender nicht lesen | We cannot read your calendar | لا نستطيع قراءة تقويمك |
| `lead.calendar_stale` | Seit {since} konnten wir deinen Kalender „{label}“ ({host}) nicht lesen. Solange das so ist, kennen wir die belegten Zeiten darin nicht. | Since {since} we have not been able to read your calendar “{label}” ({host}). Until we can, we do not know its busy times. | منذ {since} لم نتمكن من قراءة تقويمك «{label}» ({host}). وإلى أن نتمكن من ذلك، لا نعرف الأوقات المشغولة فيه. |
| `calendarStale.open` | Deine Seite bietet weiter Zeiten an. Eine davon kann in diesem Kalender schon belegt sein. | Your page keeps offering times. One of them may already be busy in that calendar. | تواصل صفحتك عرض الأوقات. قد يكون أحدها مشغولًا بالفعل في ذلك التقويم. |
| `calendarStale.closed` | Bis wir ihn wieder lesen können, bietet deine Seite keine Zeiten an. | Until we can read it again, your page offers no times. | إلى أن نتمكن من قراءته مجددًا، لا تعرض صفحتك أي أوقات. |
| `calendarStale.action` | Prüf die Adresse unter Buchungen › Optionen › Kalender. Hast du in deinem Kalender eine neue Adresse erstellt, entfern den Kalender und füg die neue hinzu. | Check the address under Bookings › Options › Calendars. If you made a new address in your calendar, remove the calendar and add the new one. | تحقق من العنوان في الحجوزات › الخيارات › التقويمات. إذا أنشأت عنوانًا جديدًا في تقويمك، فأزل التقويم وأضف العنوان الجديد. |
| `calendarStale.button` | Kalender ansehen | View calendars | عرض التقويمات |
| `calendarStale.once` | Wir schreiben dir dazu höchstens einmal am Tag. | We write to you about this at most once a day. | نراسلك بشأن ذلك مرة واحدة في اليوم على الأكثر. |

`booking.ics`:

| key | de | en | ar |
|---|---|---|---|
| `feedTitle` | Linkyo-Buchungen | Linkyo bookings | حجوزات Linkyo |
| `feedEvent` | Buchung | Booking | حجز |

Make `{label}` a `<bdi>` in the template, as `connectName` does.

---

## D. Dashboard, words, help, docs (builder D)

### D.1 Client

`features/app/bookings/types.ts`:

```ts
export type CalendarError = "blocked" | "not_found" | "gone" | "not_calendar" | "too_large" | "timeout" | "http_error" | "parse_timeout";
export interface CalendarConnection { id: string; label: string; host: string; state: "new" | "ok" | "stale" | "broken";
  stale: boolean; lastReadAt: string | null; lastOkAt: string | null; lastError: CalendarError | null; events: number | null; createdAt: string }
export interface BusySpan { start: string; end: string; allDay: boolean }
// BookingSettings gains: busyAllDay: boolean; feedSince: string | null   (feed_rotated_at)
// BookingsClient gains:
calendars(): Promise<CalendarConnection[]>;                                  // my_booking_calendars
addCalendar(url: string, label: string | null): Promise<{ id: string; label: string; host: string }>;  // booking_calendar_add
removeCalendar(id: string): Promise<void>;                                    // booking_calendar_remove
readCalendar(id: string): Promise<"read" | "tooSoon">;                        // POST /api/bookings/owner {action:"calendarRead"}
busy(from: string, to: string): Promise<BusySpan[]>;                          // my_booking_busy
stopFeed(): Promise<void>;                                                    // booking_feed_stop
```

- **`real-client.ts`:**
  - maps `busyAllDay: "busy_all_day"` in `saveSettings`;
  - errors map through the existing `KNOWN` list: `invalid` with detail `url` or `label`, `conflict`, `limit` (detail
    `calendars` or `calendar_adds`), `notFound`;
  - `readCalendar`'s 429 `tooSoon` → `"tooSoon"`.
- **`read.ts`:** reads `busy_all_day` (default true) and `feed_rotated_at`.
- **`demo-client.ts`:** in-memory calendars.
  - `addCalendar` validates `https://` or `webcal://` and derives label and host as SQL does;
  - after `readCalendar` the calendar is `ok` with 12 events;
  - a host containing `fail` becomes stale after 31 demo minutes (lets the demo e2e show the note);
  - `busy()` returns two spans in the current week;
  - `rotateFeed` already exists; `stopFeed` sets `feed: false`.
- **`features/bookings/calendar-providers.ts`** (new): `export function calendarProviders(): readonly ("google" | "microsoft")[] { return []; }`,
  with a comment saying B9 returns a provider only when configured. Its test asserts `[]`. The pane renders a provider
  control only for what it returns: nothing in wave 1.

### D.2 Optionen › Kalender

- **New `features/app/bookings/calendars-group.tsx`.** It is rendered in `OptionsPane` right after `<RulesGroup …/>`,
  with `id="kalender"` on its `ListGroup` (the e-mail's anchor).
- The add sheet `calendar-add-sheet.tsx` is loaded with `next/dynamic` so the pane's first load stays small. The
  Optionen route's budget is `bookingsFirstLoad`, 420 KB. Home's ratchet (339,228 B) must not move: no calendars code
  is imported from Home.
- Use the dashboard kit only (`ListGroup`, toggle row, `Segmented`/`RadioCard`, `Sheet`, `Banner`, `Button`, confirm
  dialog as in other panes).
- Console palette. Links in the dashboard are body-coloured, bold, carry an icon and hover with `hover:text-link-hover`.
- Hosts are shown with `dir="ltr"` inside `<bdi>`.
- Times use the existing dashboard formatters, in the account's zone.

**Structure:**
1. **Feed.**
   - No feed: lead and button `feedCreate`.
   - Right after a create or rotate: the address `webcal://<host>/api/booking-feed/<token>` in a read-only field with
     `feedCopy` (announces `feedCopied` in a live region), the link `feedOpen` (the same webcal URL) and the note
     `feedOnce`. The token is kept in component state only; it is never stored and never re-read.
   - Feed active (after reload): `feedActive` with the date, plus buttons `feedRotate` (confirm) and `feedStop`
     (confirm).
   - The toggle `feedNames` with `feedNamesHelp`.
   - The note `feedDelay`.
2. **Busy calendars.**
   - Lead `busyLead`.
   - One row per calendar:
     - label (bold), host (secondary);
     - a status line:
       - `reading`, while it is new and not stale;
       - `readAt` with `{time}` and `{count}`;
       - stale: a warning `Banner` (inline, `announce="off"`) with `stale`/`staleNever` and `staleOpen`/`staleClosed`
         by `busyStale`, plus `errors.<lastError>` when `broken`;
     - the actions `readAgain` (shows `readTooSoon` on `tooSoon`) and `remove` (confirm with
       `removeConfirmTitle`/`removeConfirm`).
   - `empty` when there are none.
   - The button `add`; at 3 calendars it is disabled with `max` beside it.
   - After an add: `readCalendar(id)`, then refresh the list.
3. **The toggle `allDay`** with `allDayHelp` (`busy_all_day`).
4. **The choice `staleChoice`** (`staleChoiceOpen` / `staleChoiceClosed`, `busy_stale`) with `staleChoiceHelp`.
5. **The help link** `helpLink` to `/<locale>/hilfe#kalender`, only while `siteState().bookings` is on.
6. Provider controls from `calendarProviders()`: none in wave 1, so nothing renders. **No "Verbinden" anywhere.**

**The add sheet:**
- field `sheet.url` (`type="url"`, `inputMode="url"`, `dir="ltr"`, `autoComplete="off"`, `spellCheck={false}`, help
  `sheet.urlHelp`);
- field `sheet.label` (`maxLength` 40, help `sheet.labelHelp`);
- a `<details>` `sheet.where` with `whereGoogle`, `whereOutlook` and `whereIcloud`;
- when the typed host ends with `icloud.com`, a warning `Banner` `sheet.icloudWarning`;
- the note `sheet.secretNote`;
- submit `sheet.submit`;
- errors inline: `invalid` → `sheet.errors.url`, `conflict` → `sheet.errors.duplicate`, `limit`/`calendars` → `max`,
  `limit`/`calendar_adds` → `sheet.errors.limit`;
- success toast `added`.

**Week view** (`time-grid.tsx`): fetch `client.busy(weekStart, weekEnd)` with the week. Pass the spans to
`weekGrid({ … busy })`, dropping all-day spans when `busyAllDay` is off. The legend's `Belegt` already exists.

### D.3 Words (exact). Namespace `app.bookings.options.calendars`

| key | de | en | ar |
|---|---|---|---|
| `title` | Kalender | Calendars | التقويمات |
| `feedTitle` | Deine Buchungen in deinem Kalender | Your bookings in your calendar | حجوزاتك في تقويمك |
| `feedLead` | Abonnier eine Adresse, dann zeigt dein Kalender deine Buchungen. Ohne Kontaktdaten. | Subscribe to an address and your calendar shows your bookings. No contact details. | اشترك في عنوان، فيعرض تقويمك حجوزاتك. بدون بيانات الاتصال. |
| `feedCreate` | Adresse erstellen | Create address | إنشاء عنوان |
| `feedAddress` | Kalender-Adresse | Calendar address | عنوان التقويم |
| `feedOnce` | Kopier die Adresse jetzt. Du siehst sie nur dieses eine Mal. | Copy the address now. You only see it this once. | انسخ العنوان الآن. لن تراه إلا هذه المرة. |
| `feedCopy` | Kopieren | Copy | نسخ |
| `feedCopied` | Kopiert | Copied | تم النسخ |
| `feedOpen` | In Kalender-App öffnen | Open in calendar app | فتح في تطبيق التقويم |
| `feedActive` | Abo aktiv seit {date} | Subscription active since {date} | الاشتراك فعّال منذ {date} |
| `feedRotate` | Neue Adresse erstellen | Create new address | إنشاء عنوان جديد |
| `feedRotateTitle` | Neue Adresse erstellen? | Create a new address? | إنشاء عنوان جديد؟ |
| `feedRotateText` | Die alte Adresse hört sofort auf zu funktionieren. Kalender, die sie abonniert haben, zeigen keine neuen Buchungen mehr. | The old address stops working at once. Calendars subscribed to it show no new bookings. | يتوقف العنوان القديم عن العمل فورًا. التقويمات المشتركة فيه لن تعرض حجوزات جديدة. |
| `feedStop` | Abo beenden | End subscription | إنهاء الاشتراك |
| `feedStopTitle` | Abo beenden? | End the subscription? | إنهاء الاشتراك؟ |
| `feedStopText` | Die Adresse hört sofort auf zu funktionieren. | The address stops working at once. | يتوقف العنوان عن العمل فورًا. |
| `feedNames` | Leistung und Vorname zeigen | Show service and first name | إظهار الخدمة والاسم الأول |
| `feedNamesHelp` | Aus: Im Kalender steht nur „Buchung“. | Off: your calendar only says “Booking”. | عند الإيقاف: يظهر في تقويمك «حجز» فقط. |
| `feedDelay` | Google Kalender liest Abos nur alle paar Stunden. Ob eine Zeit frei ist, prüft Linkyo immer selbst. | Google Calendar reads subscriptions only every few hours. Linkyo always checks for itself whether a time is free. | يقرأ تقويم Google الاشتراكات كل بضع ساعات فقط. يتحقق Linkyo دائمًا بنفسه من أن الوقت متاح. |
| `busyTitle` | Belegte Zeiten aus deinen Kalendern | Busy times from your calendars | الأوقات المشغولة من تقويماتك |
| `busyLead` | Füg die geheime iCal-Adresse eines Kalenders hinzu. Wo dort etwas eingetragen ist, bietet Linkyo keine Zeiten an. Linkyo liest nur Beginn und Ende, keine Titel. | Add a calendar's secret iCal address. Where it has an event, Linkyo offers no times. Linkyo reads only start and end, never titles. | أضف عنوان iCal السري لتقويم. حيث يوجد موعد فيه، لا يعرض Linkyo أوقاتًا. يقرأ Linkyo البداية والنهاية فقط، دون العناوين. |
| `add` | Kalender hinzufügen | Add calendar | إضافة تقويم |
| `max` | Höchstens drei Kalender. | Three calendars at most. | ثلاثة تقويمات كحد أقصى. |
| `empty` | Noch kein Kalender. | No calendar yet. | لا يوجد تقويم بعد. |
| `reading` | Wird gelesen … | Reading … | جارٍ القراءة … |
| `readAt` | Gelesen um {time} · {count, plural, =0 {keine belegten Zeiten} one {# belegte Zeit} other {# belegte Zeiten}} | Read at {time} · {count, plural, =0 {no busy times} one {# busy time} other {# busy times}} | قُرئ في {time} · {count, plural, =0 {لا أوقات مشغولة} one {وقت مشغول واحد} two {وقتان مشغولان} few {# أوقات مشغولة} many {# وقتًا مشغولًا} other {# وقت مشغول}} |
| `stale` | Kalender seit {since} nicht gelesen | Calendar not read since {since} | لم يُقرأ التقويم منذ {since} |
| `staleNever` | Kalender noch nicht gelesen | Calendar not read yet | لم يُقرأ التقويم بعد |
| `staleOpen` | Bis er wieder gelesen wird, kann jemand eine Zeit buchen, die dort belegt ist. | Until it is read again, someone can book a time that is busy there. | حتى تتم قراءته مجددًا، يمكن لأحد حجز وقت مشغول فيه. |
| `staleClosed` | Bis er wieder gelesen wird, bietet deine Seite keine Zeiten an. | Until it is read again, your page offers no times. | حتى تتم قراءته مجددًا، لا تعرض صفحتك أي أوقات. |
| `errors.gone` | Die Adresse gilt nicht mehr. Kopier sie neu aus deinem Kalender. | The address no longer works. Copy it again from your calendar. | العنوان لم يعد يعمل. انسخه من جديد من تقويمك. |
| `errors.not_found` | Diese Adresse gibt es nicht. | This address does not exist. | هذا العنوان غير موجود. |
| `errors.not_calendar` | Unter dieser Adresse liegt kein Kalender. | There is no calendar at this address. | لا يوجد تقويم على هذا العنوان. |
| `errors.blocked` | Diese Adresse kann Linkyo nicht lesen. | Linkyo cannot read this address. | لا يستطيع Linkyo قراءة هذا العنوان. |
| `errors.too_large` | Der Kalender ist zu groß (mehr als 8 MB). | The calendar is too large (over 8 MB). | التقويم كبير جدًا (أكثر من 8 ميغابايت). |
| `errors.timeout` | Der Kalender hat zu lange nicht geantwortet. | The calendar took too long to answer. | استغرق التقويم وقتًا طويلًا للرد. |
| `errors.http_error` | Der Kalender hat mit einem Fehler geantwortet. | The calendar answered with an error. | ردّ التقويم بخطأ. |
| `errors.parse_timeout` | Der Kalender ist zu umfangreich zum Lesen. | The calendar holds too much to read. | يحتوي التقويم على الكثير لقراءته. |
| `readAgain` | Neu lesen | Read again | إعادة القراءة |
| `readTooSoon` | Gerade erst gelesen. Versuch es in einer Minute noch mal. | Just read. Try again in a minute. | قُرئ للتو. حاول مرة أخرى بعد دقيقة. |
| `remove` | Entfernen | Remove | إزالة |
| `removeTitle` | „<bdi>{label}</bdi>“ entfernen? | Remove “<bdi>{label}</bdi>”? | إزالة «<bdi>{label}</bdi>»؟ |
| `removeText` | Linkyo löscht die Adresse und die gelesenen Zeiten. | Linkyo deletes the address and the times it read. | يحذف Linkyo العنوان والأوقات التي قرأها. |
| `removed` | Kalender entfernt | Calendar removed | تمت إزالة التقويم |
| `added` | Kalender hinzugefügt | Calendar added | تمت إضافة التقويم |
| `allDay` | Ganztägige Termine blockieren den Tag | All-day events block the day | المواعيد التي تستغرق اليوم كله تحجز اليوم |
| `allDayHelp` | Zum Beispiel Urlaub. Aus: Linkyo beachtet nur Termine mit Uhrzeit. | For example a holiday. Off: Linkyo only counts events with a time. | مثل الإجازة. عند الإيقاف: يراعي Linkyo المواعيد ذات الوقت المحدد فقط. |
| `staleChoice` | Wenn ein Kalender nicht gelesen werden kann | When a calendar cannot be read | عندما تتعذر قراءة تقويم |
| `staleChoiceOpen` | Weiter Zeiten anbieten | Keep offering times | الاستمرار في عرض الأوقات |
| `staleChoiceClosed` | Keine Zeiten anbieten | Offer no times | عدم عرض أي أوقات |
| `staleChoiceHelp` | Nach 30 Minuten ohne Lesen gilt ein Kalender als veraltet. Nach 6 Stunden bekommst du eine E-Mail, höchstens eine am Tag. | After 30 minutes without a read, a calendar counts as out of date. After 6 hours you get an e-mail, at most one a day. | بعد 30 دقيقة دون قراءة يُعدّ التقويم قديمًا. بعد 6 ساعات تصلك رسالة بريد إلكتروني، رسالة واحدة في اليوم على الأكثر. |
| `saved` | Gespeichert | Saved | تم الحفظ |
| `helpLink` | Mehr in der Hilfe | More in Help | المزيد في المساعدة |
| `sheet.title` | Kalender hinzufügen | Add calendar | إضافة تقويم |
| `sheet.url` | Geheime iCal-Adresse | Secret iCal address | عنوان iCal السري |
| `sheet.urlHelp` | Beginnt mit https:// oder webcal:// | Starts with https:// or webcal:// | يبدأ بـ https:// أو webcal:// |
| `sheet.label` | Name (optional) | Name (optional) | الاسم (اختياري) |
| `sheet.labelHelp` | Zum Beispiel „Privat“. Höchstens 40 Zeichen. | For example “Private”. 40 characters at most. | مثل «خاص». 40 حرفًا كحد أقصى. |
| `sheet.where` | Wo finde ich die Adresse? | Where do I find the address? | أين أجد العنوان؟ |
| `sheet.whereGoogle` | Google Kalender am Computer: Einstellungen › dein Kalender › Kalender integrieren › Geheime Adresse im iCal-Format. | Google Calendar on a computer: Settings › your calendar › Integrate calendar › Secret address in iCal format. | تقويم Google على الكمبيوتر: الإعدادات › تقويمك › دمج التقويم › العنوان السري بتنسيق iCal. |
| `sheet.whereOutlook` | Outlook im Web: Einstellungen › Kalender › Freigegebene Kalender › Kalender veröffentlichen › ICS-Link. | Outlook on the web: Settings › Calendar › Shared calendars › Publish a calendar › ICS link. | Outlook على الويب: الإعدادات › التقويم › التقويمات المشتركة › نشر تقويم › رابط ICS. |
| `sheet.whereIcloud` | iCloud: In der Kalender-App den Kalender teilen › Öffentlicher Kalender › Link kopieren. | iCloud: in the Calendar app, share the calendar › Public calendar › copy the link. | iCloud: في تطبيق التقويم، شارك التقويم › تقويم عام › انسخ الرابط. |
| `sheet.icloudWarning` | Ein iCloud-Link ist öffentlich: Wer ihn kennt, sieht deine Termine. Linkyo zeigt ihn nie wieder an. | An iCloud link is public: anyone who has it sees your events. Linkyo never shows it again. | رابط iCloud عام: من يعرفه يرى مواعيدك. لن يعرضه Linkyo مرة أخرى. |
| `sheet.secretNote` | Linkyo speichert die Adresse verschlüsselt und zeigt danach nur den Namen und den Server. | Linkyo stores the address encrypted and afterwards shows only the name and the server. | يحفظ Linkyo العنوان مشفّرًا ولا يعرض بعدها إلا الاسم والخادم. |
| `sheet.submit` | Hinzufügen | Add | إضافة |
| `sheet.errors.url` | Bitte eine Adresse einfügen, die mit https:// oder webcal:// beginnt. | Paste an address that starts with https:// or webcal://. | ألصق عنوانًا يبدأ بـ https:// أو webcal://. |
| `sheet.errors.duplicate` | Diesen Kalender hast du schon hinzugefügt. | You have already added this calendar. | لقد أضفت هذا التقويم بالفعل. |
| `sheet.errors.limit` | Du hast heute schon oft Kalender hinzugefügt. Versuch es morgen wieder. | You have added calendars many times today. Try again tomorrow. | أضفت تقويمات كثيرة اليوم. حاول مرة أخرى غدًا. |

**Help:** add the article `kalender` to `features/help/articles.ts`:
`{ slug: "kalender", group: "page", requires: "bookings" }`, placed after `sprachen`. Its messages go in
`help.articles.kalender`.
- `title`: de "Buchungen und dein Kalender", en "Bookings and your calendar", ar "الحجوزات وتقويمك".
- `summary`: de "Buchungen im eigenen Kalender sehen und belegte Zeiten sperren.", en "See bookings in your own calendar
  and block busy times.", ar "شاهد الحجوزات في تقويمك واحجب الأوقات المشغولة.".
- `body`, five paragraphs. de:
  1. "Unter Buchungen › Optionen › Kalender erstellst du eine Adresse für dein Kalender-Abo. Dein Kalender zeigt dann
     deine Buchungen, ohne E-Mail-Adressen, Telefonnummern oder Anschriften. Leistung und Vorname zeigt er nur, wenn du
     das einschaltest."
  2. "Google Kalender liest Abos nur alle paar Stunden. Ob eine Zeit frei ist, prüft Linkyo deshalb immer mit seinen
     eigenen Daten."
  3. "Belegte Zeiten: Füg die geheime iCal-Adresse von bis zu drei Kalendern hinzu, zum Beispiel aus Google Kalender,
     Outlook oder iCloud. Linkyo liest sie alle 15 Minuten und merkt sich nur Beginn und Ende, keine Titel. Zu diesen
     Zeiten bietet deine Seite nichts an, mit deinen Puffern und Wegzeiten davor und danach."
  4. "Kann ein Kalender länger als 30 Minuten nicht gelesen werden, siehst du einen Hinweis. Du entscheidest, ob deine
     Seite dann weiter Zeiten anbietet. Nach 6 Stunden bekommst du eine E-Mail, höchstens eine am Tag."
  5. "Die Adresse wird verschlüsselt gespeichert und nie wieder angezeigt. Ein iCloud-Link ist öffentlich: Wer ihn
     kennt, sieht deine Termine."

  en:
  1. "Under Bookings › Options › Calendars you create an address for a calendar subscription. Your calendar then shows
     your bookings, without e-mail addresses, phone numbers or postal addresses. It shows the service and first name
     only if you switch that on."
  2. "Google Calendar reads subscriptions only every few hours. Linkyo therefore always checks with its own data whether
     a time is free."
  3. "Busy times: add the secret iCal address of up to three calendars, for example from Google Calendar, Outlook or
     iCloud. Linkyo reads them every 15 minutes and keeps only start and end, never titles. At those times your page
     offers nothing, with your buffers and travel times before and after."
  4. "If a calendar cannot be read for more than 30 minutes, you see a note. You decide whether your page keeps offering
     times then. After 6 hours you get an e-mail, at most one a day."
  5. "The address is stored encrypted and never shown again. An iCloud link is public: anyone who has it sees your
     events."

  ar:
  1. "في الحجوزات › الخيارات › التقويمات تنشئ عنوانًا للاشتراك في التقويم. يعرض تقويمك بعدها حجوزاتك، دون عناوين بريد
     إلكتروني أو أرقام هواتف أو عناوين سكن. ولا يعرض الخدمة والاسم الأول إلا إذا فعّلت ذلك."
  2. "يقرأ تقويم Google الاشتراكات كل بضع ساعات فقط. لذلك يتحقق Linkyo دائمًا من بياناته الخاصة من أن الوقت متاح."
  3. "الأوقات المشغولة: أضف عنوان iCal السري لما يصل إلى ثلاثة تقويمات، مثل تقويم Google أو Outlook أو iCloud. يقرأها
     Linkyo كل 15 دقيقة ولا يحتفظ إلا بالبداية والنهاية، دون العناوين. في هذه الأوقات لا تعرض صفحتك شيئًا، مع فترات
     الاستراحة ووقت التنقل قبلها وبعدها."
  4. "إذا تعذرت قراءة تقويم لأكثر من 30 دقيقة، تظهر لك ملاحظة. وتقرر أنت ما إذا كانت صفحتك تواصل عرض الأوقات عندها.
     بعد 6 ساعات تصلك رسالة بريد إلكتروني، رسالة واحدة في اليوم على الأكثر."
  5. "يُحفظ العنوان مشفّرًا ولا يُعرض مرة أخرى. رابط iCloud عام: من يعرفه يرى مواعيدك."

These words avoid the verb "verbinden"/"connect" on purpose (§D.4).

### D.4 Tests that builder D owns

- **`features/app/bookings/messages.test.ts`** (extend):
  - every new key exists in de, en and ar with the same ICU arguments;
  - **no string** under `app.bookings`, `help.articles.kalender`, `email.booking` or `booking.ics` matches
    `/(google|microsoft|outlook|icloud)[^.]{0,40}(verbinden|connect|ربط)/i` or the reverse order;
  - no "Verbinden"/"Connect" string under `app.bookings.options.calendars`.
- **`calendar-providers.test.ts`**: `calendarProviders()` is `[]`.
- **demo-client and read unit tests** for the new methods and fields.
- **`e2e/bookings-calendars-app.spec.ts`** (demo build with `NEXT_PUBLIC_BOOKINGS=1`; desktop and mobile):
  - Optionen shows Kalender in de, en and ar (Arabic: `dir=rtl`, hosts LTR);
  - add a calendar → `readAt` row;
  - add `https://fail.example.org/x.ics` → after the demo clock moves the stale note `stale` shows, and
    `staleChoiceClosed` changes its sentence;
  - remove with confirm;
  - the 4th add is disabled with `max`;
  - create feed → address shown once, copy announces;
  - reload → `feedActive`;
  - rotate with confirm;
  - the iCloud warning appears for an `icloud.com` host;
  - **no "Verbinden"**: no button or link whose accessible name matches
    `/(google|microsoft|outlook).*(verbinden|connect|ربط)|(verbinden|connect|ربط).*(google|microsoft|outlook)/i`, and
    no `href` to `accounts.google.com`, `login.microsoftonline.com` or `login.live.com`, on every booking pane in all
    three languages;
  - week view shows `Belegt` cells;
  - reflow at 320 px;
  - **SA-3:** axe (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) with 0 violations on the pane and the open sheet,
    with `reducedMotion` `reduce` and `no-preference`;
  - **SA-4:** `forcedColors: "active"`, where the selected `staleChoice` option and the toggles' on state stay visible
    (a glyph, a border or a word).
- **`e2e/bookings-calendars-real-app.spec.ts`** (`@real`; the local stack; mocks on):
  - "add, read, stale note, busy_stale, remove" through the UI against `calendar.handler.mjs`, with times arranged via
    the service client;
  - `/de/hilfe#kalender` lists the article and has no Google or Microsoft "Verbinden";
  - the stale note's text equals `stale` with the date.
- **SA-2:** screenshots through the G.8 matrix helper.
  - Widths 320, 360, 390, 768, 1024, 1440 and 1920.
  - Languages de, en and ar; light and dark.
  - States: Kalender empty; with three calendars (ok, stale, broken); with the feed just created; the add sheet with
    the iCloud warning.
  - Store them under the scratch dir and list them in D's output for a person to review.

### D.5 Docs and the skill (builder D, last)

- **`docs/DECISIONS/0110-appointments.md`:**
  - slice-7 merge notes (what landed, the decisions of §8, the test seam);
  - EG16a–e marked Verified with test names;
  - §13 feed address `webcal://<host>/api/booking-feed/<token>` (D-3);
  - feed window "upcoming plus the last 30 days" (D-1).
- **`docs/PROGRAMME.md`**, B7:
  - status per item;
  - **item 5 stays open (owner item): synthetic fixtures until real exports exist**;
  - SA-7's row count updated with C's measured number.
- **`.claude/skills/linkyo-bookings/SKILL.md`:**
  - a B7 section: tables, functions and grants; the job; the after() refresh; the feed route and its privacy rules;
    the test seam `BOOKING_CALENDAR_TEST_PORT`; the mock;
  - "A new route": the feed lives outside `/api/bookings/` by that rule;
  - the parity test now covers busy.
- **`docs/SUPABASE_SETUP.md`:** the B7 migration in the apply order; nothing new in Vault (the job uses `worker_origin`
  and `worker_secret`).
- **`docs/ARCHITECTURE.md:111`:** `connections` now also holds `ics` rows (a Vault URL). Add a `booking_busy` row.
- **`.claude/skills/linkyo-qa-release/SKILL.md`:** any spec list or row count it names.

---

## 4. File ownership (no overlap)

| Builder | Owns (creates or edits) |
|---|---|
| **A** | `supabase/migrations/20261223100000_booking_calendars.sql`; `supabase/tests/bookings_calendars.test.sql`; `supabase/tests/ai.test.sql`; `supabase/tests/bookings_scheduler.test.sql`; `supabase/tests/bookings.test.sql`; `apps/web/src/lib/supabase/database.types.ts`; `apps/web/src/features/bookings/limits.ts` (and `limits.test.ts` only if it needs a touch). |
| **B** | `apps/web/src/features/ai/server/safe-fetch.ts`, `safe-fetch.test.ts`; `apps/web/src/features/bookings/server/{ical-import,calendar-fetch,windows-zones}.ts` and their `.test.ts`; `apps/web/src/features/bookings/__fixtures__/ical/*` (3 × `*.synthetic.ics` + `README.md`). |
| **C** | `app/api/maintenance/booking-calendars/route.ts` (+test); `app/api/booking-feed/[token]/route.ts` (+test); `app/api/bookings/[username]/slots/route.ts` (+test); `app/api/bookings/owner/route.ts`; `app/api/limits.test.ts`; `features/bookings/server/{calendars,feed,availability,owner,guard,outbox}.ts` (+tests); `features/bookings/visitor/server/read.ts` (and the visitor `busy` wording check); `features/bookings/slots.ts`, `slots.test.ts`, `slots-sql.test.ts`; `lib/ics.ts`, `lib/ics.test.ts`; `features/email/types.ts`; `features/email/templates/booking-mail.ts` (+tests); `lib/server/maintenance.test.ts`; `messages/{de,en,ar}.json` **only** the keys `email.booking.subject.calendar_stale`, `email.booking.lead.calendar_stale`, `email.booking.calendarStale.*`, `booking.ics.feedTitle`, `booking.ics.feedEvent`; `e2e/mocks/calendar.handler.mjs`; `e2e/bookings-calendars-real.spec.ts`; `e2e/bookings-load-real.spec.ts`; `e2e/bookings-http-real.spec.ts`; `e2e/production-shape.spec.ts`; `.github/workflows/ci.yml`; `turbo.json`; `apps/web/.env.example`. |
| **D** | `features/app/bookings/{types,real-client,demo-client,read,options-pane,time-grid}.ts(x)` and their tests; new `features/app/bookings/{calendars-group,calendar-add-sheet}.tsx`; `features/app/bookings/messages.test.ts`; `features/bookings/calendar-providers.ts` (+test); `features/help/articles.ts` (+help tests); `messages/{de,en,ar}.json` **all other new keys** (`app.bookings.options.calendars.*`, `help.articles.kalender.*`); `e2e/bookings-calendars-app.spec.ts`, `e2e/bookings-calendars-real-app.spec.ts`; `apps/web/scripts/check-route-budgets.mjs` (only if a measured ratchet must move, with the measurement); docs (`docs/DECISIONS/0110-appointments.md`, `docs/PROGRAMME.md`, `docs/SUPABASE_SETUP.md`, `docs/ARCHITECTURE.md`) and the skills (`.claude/skills/linkyo-bookings/SKILL.md`, `.claude/skills/linkyo-qa-release/SKILL.md`). |

- **Messages:** C and D both edit `messages/*.json`, but in different key regions and never at the same time (C ends
  before D starts). D rebases nothing; D edits on top of C's commit.
- **`database.types.ts`:** A only. C and D read it.
- **Docs and skills:** D only. A, B and C put what D must write in their `forNext`.
- Nobody else touches a file in another builder's row. A builder that finds it must change a file outside its row
  stops and says so in `notDone`/`forNext`, rather than editing.

---

## 5. Acceptance mapped to tests

| Acceptance (PROGRAMME B7 / ADR) | Test |
|---|---|
| Parser: RRULE, EXDATE, RECURRENCE-ID, transparent, cancelled, all-day, Windows zones, own UIDs dropped | `ical-import.test.ts` 1–9, 11 (B) |
| An 8 MiB file within the budget (EG16a) | `ical-import.test.ts` 14; `safe-fetch.test.ts` 8 MiB pass and 8 MiB + 1 `tooLarge` (B) |
| safe-fetch accepts `text/calendar; charset=UTF-8` (EG16d, a test only) | `safe-fetch.test.ts` (B) |
| Conditional requests | `safe-fetch.test.ts` 304 (B); `bookings_calendars.test.sql` 7 (A); `bookings-calendars-real` 3 (C) |
| Slots exclude every busy instance; buffers and travel apply (EG16e) | `bookings_calendars.test.sql` 10 (A); `slots.test.ts` (C); `slots-sql.test.ts` parity with busy (C); `bookings-calendars-real` 1 (C) |
| A slot request never fetches; an old copy schedules a refresh in `after()` and is served (EG16c) | `slots/route.test.ts` (C); `bookings-calendars-real` 2 (C) |
| Slot p95 unchanged with three calendars (ADR §24 ≤ 300 ms) | `bookings-load-real.spec.ts` "with three calendars" (C) |
| Stale note "Kalender seit … nicht gelesen" | `bookings-calendars-app` (demo) and `bookings-calendars-real-app` (D); `my_booking_calendars.stale` boundary in pgTAP 4 (A) |
| After 6 h one `calendar_stale` row and e-mail a day; a second run the same day inserts nothing | pgTAP 9 (A); `bookings-calendars-real` 5 with captured mail (C); mail render tests (C) |
| `busy_stale` open keeps days bookable, closed offers nothing (EG16b) | pgTAP 10 (A); `slots.test.ts` `busyClosed` (C); `bookings-calendars-real` 5 (C) |
| Feed: rotated token 404; no contact data, no manage link (EW13); names only when on | `feed.test.ts` (C); feed `route.test.ts` (C); pgTAP 12 exact keys (A); `bookings-calendars-real` 4 (C) |
| Feed ETag/304, `private, max-age=300`, rate limited, `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` PT1H | feed `route.test.ts`, `limits.test.ts` (C) |
| No "Verbinden" for Google or Microsoft (dashboard and help) | `messages.test.ts` (D); `bookings-calendars-app` and `-real-app` (D); `calendar-providers.test.ts` (D) |
| iCal address in Vault; never returned in full; never logged | pgTAP 3–6 (A); `calendar-fetch.test.ts` log spy (B); C's job test spies `console.*` for host and path |
| Job every 15 minutes through `worker_call`; cron list | pgTAP 14 (A); `ai.test.sql`, `bookings.test.sql` (A); `maintenance/booking-calendars/route.test.ts` (C) |
| Flag off: every new route 404 (SA-7) | `production-shape.spec.ts` rows + forced run (C); `bookings-http-real` "bookings off" (C) |
| SA-1 gates | each builder (§6) |
| SA-2 to SA-4 on the Kalender pane | `bookings-calendars-app` + matrix screenshots (D) |
| SA-6 real mode | A's pgTAP; C's and D's `@real` specs |
| Item 5: provider fixtures | synthetic fixtures + README (B); **owner item stays open** (D in PROGRAMME) |

---

## 6. Order, hand-offs and gates

**Phase 1: A and B in parallel.** They have no shared file.

- **A** writes pgTAP first, then the migration.
  - Gates (each under `flock /tmp/linkyo-db.lock`): `pnpm db:reset`, `pnpm db:test` (all pgTAP files),
    `pnpm db:lint`, `pnpm db:types`.
  - Then `pnpm --filter @linkyo/web exec vitest run src/features/bookings/limits.test.ts src/features/account/reserved.test.ts`,
    plus `pnpm typecheck`.
  - Commits: `test(db): …` and `feat(db): …` (or one commit with both). Then the types: `chore(db): regenerate types`.
  - **Leaves for C:** the migration applied on the local stack; the exact signatures of A.4; any deviation listed in
    `forNext`.
- **B** writes unit tests first.
  - Gates: the `vitest` files of B, `pnpm lint`, `pnpm typecheck`, and the existing safe-fetch consumers' tests
    (`import-links`, `sources/website`, `linkinbio`).
  - Commits: `feat(ai): conditional requests in safe-fetch`, `feat(bookings): iCalendar busy import`,
    `test(bookings): synthetic provider fixtures`.
  - **Leaves for C:** `readCalendar`, `calendarFetcher` and `parseBusy` with the B.2 and B.3 signatures.

**Phase 2: C** (needs A's database and B's reader).
- Gates:
  - unit tests of C's files and `app/api/limits.test.ts`;
  - `slots-sql.test.ts` with `LINKYO_LOCAL_DB=1` (flock);
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`;
  - a production build with the flag and real accounts (the env list of the bookings skill), checking that no secret
    is in `.next/static`;
  - `playwright test e2e/bookings-calendars-real e2e/bookings-load-real e2e/bookings-http-real --grep @real --project desktop`
    (flock, mocks on, lane ports);
  - the production-shape build and spec, and `check-production-shape-forced.mjs`, reporting N of M.
- **Leaves for D:** the owner action `calendarRead` (200 `{ok:true}`, 429 `{ok:false,error:"tooSoon"}`, 404); the feed
  URL `webcal://<host>/api/booking-feed/<token>`; the measured production-shape counts; the CI spec name
  `e2e/bookings-calendars-real-app` already in `ci.yml`.

**Phase 3: D.**
- Gates:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`;
  - builds: demo with the flag, and real with the flag;
  - `node scripts/check-route-budgets.mjs` on both. The Optionen pane stays ≤ 420 KB; Home stays at its ratchet;
  - `playwright test e2e/bookings-calendars-app e2e/bookings-dashboard-app --project desktop --project mobile`;
  - `@real`: `e2e/bookings-calendars-real-app e2e/bookings-dashboard-real-app` (flock);
  - SA-2 screenshots, SA-3 axe, SA-4 forced colours;
  - SA-8 is not affected (no creator page changes). Say so.
- Then the docs commit. Then stop `dockerd` if `/tmp/claude-0/s/509483691123/scratchpad/b7/dockerd.pid` exists and the
  process is the one recorded.

Every builder restores `apps/web/next-env.d.ts` after a build. They kill only the servers they started.

---

## 7. Risks

1. **`ALTER TYPE … ADD VALUE` in the migration's transaction.** It is safe only while nothing uses the value in that
   transaction (A.1). pgTAP proves `worker_call('booking-calendars')` in a later one. If `supabase db reset` still
   complains, split the enum value into `20261223095900_worker_job_calendars.sql`. That is the only allowed second
   file, and the header must say why.
2. **Vault rows cannot be deleted by postgres.** Removed and deleted calendars leave emptied entries named
   `calendar-removed:<id>`. They are harmless, but they accumulate: note it for B8's purge.
3. **The feed token is in the URL path**, so platform access logs may hold it (ADR §13 accepted this: subscribing
   needs a URL). Our own logs never print it. Rotation and stop exist. Names are off by default.
4. **Job capacity.** Each 15-minute run reads about 80 calendars (40 s, 4 at a time, about 2 s each). Past that,
   copies age. The visitor refresh covers busy accounts. Watch `booking-calendars` heartbeat and counts; B8/H3.3 shows
   them.
5. **Provider quirks.** Google answers 404 for a reset secret address (`gone`, broken). Some servers ignore ETag
   (always a full read). Outlook's Windows zones need the table. RRULE parts outside the subset are counted and only
   the first instance blocks: under-blocking is possible. The README says so; the `unsupported` count is logged.
6. **Time-based tests.**
   - The parse-budget test (3 s) and the p95 (300 ms) can flake on a loaded runner. Both log their numbers.
   - The parse test uses about 1/3 of the budget on a dev machine; builder B reports the measured time.
   - The 6-hour and Berlin-day tests use the replaced `booking_clock`, not sleep.
7. **A test switch in production code** (`BOOKING_CALENDAR_TEST_PORT`). It is ignored when `VERCEL` is set (unit
   test). It never reaches the browser (server module).
8. **Slot p95 with spans.** It depends on the gist index `(profile_id, span)` and on the merge in the parser (fewer
   rows).
9. **`after()` and duration.** The visitor refresh runs up to about 20 s after the response. The slot route needs no
   `maxDuration` change on Fluid compute; C checks the platform default and sets `maxDuration = 30` if the route has
   none.
10. **Window and 304.** A 304 is trusted only up to `window_end`. The claim sends no condition when the window grows,
    the zone changes or the last read was not ok (A.4 #7).
11. **Synthetic fixtures** may differ from real exports in ways the tests cannot see. PROGRAMME item 5 stays open.

---

## 8. Unclear contract points and my decisions

| # | Point | Decision |
|---|---|---|
| D-1 | The feed window: the PROGRAMME says "upcoming plus 30 days"; ADR §13 and the skill say "upcoming plus the **last** 30 days". | ADR wins: everything upcoming plus the last 30 days. D fixes the PROGRAMME text. |
| D-2 | The task asks for German "Sie". `docs/BRAND_IDENTITY.md:39` says "Use du … Never corporate (Sie)", and all ~920 existing dashboard and booking strings use "du". | Write "du" (the tables above), so the Kalender pane matches the rest of Buchungen. **Flagged for the owner.** Switching to "Sie" later means rewriting the whole booking dashboard, not just B7. |
| D-3 | The plan names `app/api/bookings/feed/[token]/route.ts`. The bookings skill (written in B3, after the plan) says: "Never another static segment beside `[username]` without reserving the name … Prefer a segment no name can take". `feed` is a valid, unreserved username, so a creator named "feed" would lose `/api/bookings/feed/slots` and the rest. Reserving it needs the owner's hosted count (O.7a), and the plan says "Owner: nothing". | **`app/api/booking-feed/[token]/route.ts`**, so the address is `webcal://<host>/api/booking-feed/<token>`. Nothing is reserved and no username can collide. The address is chosen once, because subscribers keep it. D updates ADR §13 and the PROGRAMME path. |
| D-4 | "Stale" for `busy_stale = closed`: 30 min (the note) or 6 h (the e-mail)? | 30 min (`calendar_stale_minutes`): the same moment the note appears. 6 h only triggers the e-mail. The help text says so. |
| D-5 | Showing the feed address: the token is stored hashed and B6 says "never read back". | Show it once, right after create or rotate. Afterwards show "active since" (`feed_rotated_at`) and offer a new address. Add `booking_feed_stop()` so the owner can revoke without a new address. |
| D-6 | Fixtures "made once by a person on the team". | Hand-written **synthetic** files `*.synthetic.ics` with a README. PROGRAMME B7 item 5 **stays open** as an owner item ("replace with real exports later"). |
| D-7 | "All-day busy by a setting": no column exists. | New `booking_settings.busy_all_day boolean default true`. All-day spans are stored flagged and filtered when read, so switching needs no re-fetch. |
| D-8 | A day whose times fail only for busy: `full` or `closed`? | `full`, like `taken`: the creator is busy, so the day looks booked out. |
| D-9 | RRULE coverage. | The subset in B.3 #7. Other parts → only the first instance, counted. |
| D-10 | When is the first read after adding? | Immediately: the dashboard calls `calendarRead` (owner route, inline, at most once a minute per calendar). "Neu lesen" uses the same path. |
| D-11 | `AvailabilityRows` gains fields, and the demo, examples and previews build rows by hand. | The new fields are **optional** in TS, so C does not touch D's demo files. SQL always sends them. |
| D-12 | Which bookings the feed holds. | `requested` (TENTATIVE) and `confirmed` (CONFIRMED) upcoming and in the past window, plus `completed` and `no_show` in the past window. Never `pending_code`, cancelled, declined or expired. A cancelled booking leaves the feed, so subscribers drop it. |
| D-13 | "Service and first name". | SUMMARY = `"<service> · <first word of visitor_name>"` only with `feed_includes_names`. Otherwise the localized "Buchung"/"Booking"/"حجز" in `owner_locale`. Nothing else. |
| D-14 | Which accounts the 15-minute job reads. | Only accounts with bookings enabled. The owner's own read works anyway, so a calendar can be checked before switching bookings on. Alerts go only to enabled accounts. |
| D-15 | Where the iCloud warning shows. | In the add sheet, when the typed host ends with `icloud.com`, and in the help text. |
| D-16 | An alert queued while the calendar recovers. | A good read (`store` or `not_modified`) and `remove` supersede the connection's queued, unclaimed `calendar_stale` rows. |
| D-17 | Add limits. | At most 3 calendars; 10 adds per account per 24 h (`booking_limits` scope `calendar_add`); the owner's read at most once a minute per calendar. |
| D-18 | Outlook's busy status. | `X-MICROSOFT-CDO-BUSYSTATUS:FREE` is free. `TENTATIVE`, `BUSY` and `OOF` are busy. |
| D-19 | How `@real` specs read calendars without the internet. | A server-only seam, `BOOKING_CALENDAR_TEST_PORT` (ignored with `VERCEL` set), plus `e2e/mocks/calendar.handler.mjs`, following the Ticketmaster precedent (`TICKETMASTER_API_BASE`). |
| D-20 | Week view busy (ADR §14: "the week view tells busy spans apart"). | A new owner read `my_booking_busy(from, to)`. The grid already has the `busy` cell and legend. |
