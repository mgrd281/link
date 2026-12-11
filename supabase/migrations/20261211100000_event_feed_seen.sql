-- "New show" for tour dates: when Linkyo first read each show of a connected artist (ADR 0104, "Follow-up: new shows";
-- the follow-up §13 names; docs/DECISIONS/0104-event-feeds.md).
--
-- A show is new when a read of a connected artist lists an id the feed never listed before. Remembering only the last
-- list is not enough: event_feed_store's boolean is true after every sweep that trimmed a past show (the sweep clears
-- items_hash), and after any time or venue change, and a read can store an empty list (a spent share, a failed lookup)
-- that the next full read follows. So this file keeps one row per feed and show id, written once, the first time a
-- read listed it: public.event_feed_seen. Rows written by a connect (and the backfill below) are `at_connect`: the
-- artist's tour as it stood when it was connected is never new. So are the shows a read after a cut list brings in from
-- beyond that list's end (event_feed_store below): `at_connect` means "never new". The dashboard reads the account's rows that are not
-- `at_connect` and were first seen in the last FRESH_DAYS (apps/web/src/features/event-feeds/limits.ts; the routes pass
-- the bound, SQL holds no copy of it) and marks such a show "Neu" only where the merged list puts it on the page. A
-- later mailing would read the same rows and check each show again through the merged public page when it sends
-- (ADR 0104); nothing here sends, calls a provider or writes a page. No fan data, no visitor data.
--
-- New:
-- - table event_feed_seen (owners and the team with customers.view read; no client writes);
-- - a one-time backfill: every existing feed's shows as seen at connect.
-- Replaced (each body copied whole from 20261207100000_event_feeds.sql, the newest migration that defines it; signature,
-- return type, volatility, security definer, search_path and grants unchanged):
-- - event_feed_connect: also records the connect read's shows as seen at connect (a show already seen keeps its row);
-- - event_feed_store: also records the stored shows, only when the stored hash differs from the previous one (an
--   unchanged read stays the cheap path it was); an id seen before keeps its row. When the previous read was cut at
--   the provider's page of 100 (its upstream_total counts more), a show dated from two days before that list's last
--   date on is recorded as never new (at_connect): the provider may have listed it beyond the cut, and an artist with
--   more than 100 upcoming shows would otherwise get a "new" show almost every day as the window moves forward;
-- - event_feeds_sweep: also forgets the rows of shows dated before the cutoff it trims shows by (yesterday, UTC), so a
--   row is kept no longer than its show. FEED_SWEEP_DAYS stays `interval '7 days'` once (limits.test.ts).
-- A row that exists keeps first_seen_at and at_connect for good; only its show_date follows the provider (a moved show),
-- so a postponed show is not forgotten at its old date and read as new afterwards.
-- Names: no new function, so event_feeds.test.sql's list of the eight security-definer entry points stays true.
-- Mirrored: EVENT_FEED_ID (packages/blocks/src/rules.ts) by the check show_id_format and the inserts' filter (rows.test.ts);
-- MAX_EVENT_DATES (the same file; the provider's page size, ticketmaster.ts) by event_feed_store's `> 100`
-- (limits.test.ts).
-- Postgres 16 or later: event_feed_store guards its date casts with pg_input_is_valid (the first statement refuses
-- older servers).
-- Tests: supabase/tests/event_feed_seen.test.sql (every earlier file unchanged).
-- Go-live: after 20261207100000_event_feeds.sql (the first statement refuses otherwise), in name order after
-- 20261210100000_feed_show_zones.sql, which it does not need. The app reads a missing table as "nothing new"
-- (missingInDatabase), and the replaced functions keep their contract, so app and database may go live in either
-- order. TICKETMASTER_API_KEY stays unset until E7. Never apply it to the hosted project without the founder's go-ahead.
--
-- Rollback: run event_feed_connect, event_feed_store and event_feeds_sweep from 20261207100000_event_feeds.sql again
-- (create or replace, same revoke and grant), then
--   drop table public.event_feed_seen;
-- Nothing else depends on this file.

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.event_feeds') is null
    or to_regprocedure('public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text)') is null
    or to_regprocedure('public.event_feed_store(uuid, uuid, jsonb, text, integer, integer)') is null
    or to_regprocedure('public.event_feeds_sweep()') is null then
    raise exception 'event_feed_seen needs 20261207100000_event_feeds.sql first (public.event_feeds or a function it replaces is missing)';
  end if;
  -- A plpgsql body is resolved only when it first runs: without this check an older server would take the migration
  -- and then fail every changed read of a feed whose last read was cut.
  if to_regprocedure('pg_catalog.pg_input_is_valid(text, text)') is null then
    raise exception 'event_feed_seen needs Postgres 16 or later (pg_catalog.pg_input_is_valid is missing; this server is %)', current_setting('server_version');
  end if;
end;
$$;

-- ── When each show was first read ───────────────────────────────────────────────────────────
-- One row per feed and show id, written by our server's functions only (event_feed_connect, event_feed_store) and
-- deleted by the sweep once the show's date has passed, with the feed (the 7-day orphan sweep, a disconnect) and with
-- the account (both through the foreign key). The show's id and date as the provider gives them, when Linkyo first read
-- it, and whether that read was the connect (or the backfill): nothing else.
create table public.event_feed_seen (
  feed_id uuid not null references public.event_feeds (id) on delete cascade,
  show_id text not null constraint show_id_format check (show_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  show_date text not null constraint show_date_format check (show_date ~ '^\d{4}-\d{2}-\d{2}$'),
  first_seen_at timestamptz not null default now(),
  at_connect boolean not null default false,
  constraint event_feed_seen_pkey primary key (feed_id, show_id)
);
comment on table public.event_feed_seen is
  'When a connected artist''s show was first read, per feed and show id (ADR 0104, new shows); kept until its date has passed. No fan data.';
comment on column public.event_feed_seen.at_connect is
  'Never new: listed by the connect read (or the backfill), or brought in from beyond the end of a read cut at the provider''s 100.';
-- The sweep deletes by date.
create index event_feed_seen_date on public.event_feed_seen (show_date);

alter table public.event_feed_seen enable row level security;
create policy "owners read the shows their feeds have seen" on public.event_feed_seen
  for select to authenticated
  using (exists (select 1 from public.event_feeds f where f.id = event_feed_seen.feed_id and f.profile_id = (select auth.uid())));
create policy "team reads the shows feeds have seen" on public.event_feed_seen
  for select to authenticated using (public.has_permission('customers.view'));
revoke all on public.event_feed_seen from authenticated, anon;
grant select (feed_id, show_id, show_date, first_seen_at, at_connect) on public.event_feed_seen to authenticated;

-- ── The feeds connected before this file: their shows count as seen at connect ─────────────
-- (first_seen_at is this migration's time: when Linkyo first read them is not known, and at_connect keeps them from
-- ever being new.)
insert into public.event_feed_seen (feed_id, show_id, show_date, at_connect)
  select distinct on (f.id, i.item ->> 'id') f.id, i.item ->> 'id', i.item ->> 'date', true
  from public.event_feeds f
  cross join lateral jsonb_array_elements(f.items) as i (item)
  where i.item ->> 'id' ~ '^[A-Za-z0-9_-]{1,64}$' and i.item ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$'
  order by f.id, i.item ->> 'id'
on conflict on constraint event_feed_seen_pkey do nothing;

-- ── event_feed_connect, replaced: the same answer, plus the connect read's shows as seen at connect ──
/**
 * Connects (or re-connects) an artist for an account with its first shows: POST /api/event-feeds, after the provider
 * confirmed the artist. At most `max_feeds` artists per account (linkyo:tooMany); only active accounts
 * (linkyo:inactive). The profile row is locked first, so two connects never pass the cap together.
 * The cap counts the artists that the account's saved page names (working or published copy, account_names_feed),
 * plus artists connected in the last `recent_minutes` (an open sheet that is not saved yet, a cancelled try). An artist
 * taken off the page and saved frees its place at once; an orphan stops counting after `recent_minutes` and is swept
 * after 7 days. The artist being connected never counts against itself, so reconnecting one never throws. Undo of an
 * old disconnect can bring a page to six named artists for a while; the next connect counts them all.
 * `feed_url` (the artist's page at the provider) may be null and comes last, so the generated type makes it optional.
 * Answers the feed as the dashboard reads it: {provider, id, name, url, items, total, status, lastError, syncedAt}.
 * New shows (20261211100000_event_feed_seen.sql): every show this read lists is recorded in event_feed_seen as seen at
 * connect; a show already seen (a reconnect) keeps its row, only its date follows the provider's.
 */
create or replace function public.event_feed_connect(
  account uuid, feed_provider text, feed_id text, feed_name text, feed_items jsonb, feed_hash text,
  feed_total integer, max_feeds integer, interval_hours integer, recent_minutes integer, feed_url text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  saved public.event_feeds;
begin
  if not public.is_active(account) then
    raise exception 'linkyo:inactive' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = account for update;
  if (
    select count(*) from public.event_feeds f
    where f.profile_id = account
      and not (f.provider = feed_provider and f.external_id = feed_id)
      and (public.account_names_feed(account, f.provider, f.external_id)
        or f.connected_at > now() - make_interval(mins => recent_minutes))
  ) >= max_feeds then
    raise exception 'linkyo:tooMany' using errcode = 'P0001';
  end if;
  insert into public.event_feeds as f (profile_id, provider, external_id, name, url, items, items_hash, upstream_total,
      status, fail_count, last_error, synced_at, attempted_at, next_sync_at, claim, claimed_until, unreferenced_since,
      connected_at)
    values (account, feed_provider, feed_id, feed_name, feed_url, feed_items, feed_hash, feed_total,
      'ok', 0, null, now(), now(), now() + make_interval(hours => interval_hours), null, null, null, now())
  on conflict (profile_id, provider, external_id) do update set
    name = excluded.name, url = excluded.url, items = excluded.items, items_hash = excluded.items_hash,
    upstream_total = excluded.upstream_total, status = 'ok', fail_count = 0, last_error = null, synced_at = now(),
    attempted_at = now(), next_sync_at = excluded.next_sync_at, claim = null, claimed_until = null,
    unreferenced_since = null, connected_at = now()
  returning * into saved;
  -- New shows: the tour as it stands at the connect is never new. (ON CONSTRAINT: the argument feed_id shares a
  -- column's name, which a plain conflict target would read as the argument.)
  insert into public.event_feed_seen as s (feed_id, show_id, show_date, at_connect)
    select distinct on (i.item ->> 'id') saved.id, i.item ->> 'id', i.item ->> 'date', true
    from jsonb_array_elements(saved.items) as i (item)
    where i.item ->> 'id' ~ '^[A-Za-z0-9_-]{1,64}$' and i.item ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$'
    order by i.item ->> 'id'
  on conflict on constraint event_feed_seen_pkey do update set show_date = excluded.show_date
    where s.show_date is distinct from excluded.show_date;
  return jsonb_build_object('provider', saved.provider, 'id', saved.external_id, 'name', saved.name, 'url', saved.url,
    'items', saved.items, 'total', saved.upstream_total, 'status', saved.status, 'lastError', saved.last_error,
    'syncedAt', saved.synced_at);
end;
$$;

-- ── event_feed_store, replaced: the same answer, plus the stored shows when they changed ─────
/**
 * Stores a successful read under its claim: true when the shows changed (their hash differs), false when not, null
 * when the claim was lost (nothing written). The next sync is due after `interval_hours` plus up to 30 minutes, so feeds
 * spread over the hours.
 * New shows (20261211100000_event_feed_seen.sql): when the hash differs, every show this read lists gets a row in
 * event_feed_seen, first seen now and not at connect, unless the feed has listed it before (its row stays as it is,
 * only its date follows the provider's). An unchanged read writes nothing more than before. A read that lists fewer
 * shows forgets none: the rows of shows that dropped out stay until their date has passed (the sweep).
 * A cut list: the provider is asked for one page of 100 shows (MAX_EVENT_DATES), so when the previous read's
 * upstream_total counts more than 100, shows after that page were never read, and as the earliest shows end, a show
 * on sale for months enters the list at its end. Such a show is recorded as never new (at_connect): every show dated
 * on or after two days before the previous list's last date (a day's shows can be split at the cut, and the provider
 * may order by an instant whose venue days lie a day either side). Without a date in the previous list (an empty read
 * between, which stores total 0, or a list the sweep emptied), the latest date the feed's rows remember stands in for
 * it, and the cut is taken from this read's total; with neither, every show this read adds is never new. A show added
 * within the previous list's dates is new as before.
 */
create or replace function public.event_feed_store(
  feed uuid, feed_claim uuid, feed_items jsonb, feed_hash text, feed_total integer, interval_hours integer
) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  previous_hash text;
  -- When the previous read was cut: shows dated on or after this day are never new ('' takes every date). Else null.
  beyond_from text;
begin
  select f.items_hash into previous_hash from public.event_feeds f
    where f.id = feed and f.claim = feed_claim
    for update;
  if not found then
    return null;
  end if;
  -- Read under the lock, before the update below replaces the list; only for a read that changed (the cheap path stays).
  if previous_hash is distinct from feed_hash then
    select case
        when coalesce(f.upstream_total, 0) > 100 or (jsonb_array_length(f.items) = 0 and coalesce(feed_total, 0) > 100) then
          coalesce(to_char(coalesce(
            (select max(i.item ->> 'date') from jsonb_array_elements(f.items) as i (item)
              where i.item ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(i.item ->> 'date', 'date')),
            (select max(s.show_date) from public.event_feed_seen s
              where s.feed_id = f.id and pg_input_is_valid(s.show_date, 'date'))
          )::date - 2, 'YYYY-MM-DD'), '')
      end
    into beyond_from
    from public.event_feeds f
    where f.id = feed;
  end if;
  update public.event_feeds f set
    items = feed_items, items_hash = feed_hash, upstream_total = feed_total, status = 'ok', fail_count = 0,
    last_error = null, synced_at = now(), attempted_at = now(),
    next_sync_at = now() + make_interval(hours => interval_hours) + make_interval(secs => floor(random() * 1800)::integer),
    claim = null, claimed_until = null
  where f.id = feed;
  if previous_hash is distinct from feed_hash then
    insert into public.event_feed_seen as s (feed_id, show_id, show_date, at_connect)
      select distinct on (i.item ->> 'id') feed, i.item ->> 'id', i.item ->> 'date',
        beyond_from is not null and i.item ->> 'date' >= beyond_from
      from jsonb_array_elements(feed_items) as i (item)
      where i.item ->> 'id' ~ '^[A-Za-z0-9_-]{1,64}$' and i.item ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$'
      order by i.item ->> 'id'
    on conflict on constraint event_feed_seen_pkey do update set show_date = excluded.show_date
      where s.show_date is distinct from excluded.show_date;
  end if;
  return previous_hash is distinct from feed_hash;
end;
$$;

-- ── event_feeds_sweep, replaced: also forgets when the shows that are over were first seen ───
/**
 * Daily housekeeping (pure SQL, pg_cron at 03:33 UTC): a feed no page of its account names any more (neither the
 * working nor the published copy, account_names_feed) starts a clock and is deleted after 7 days (FEED_SWEEP_DAYS in
 * apps/web/src/features/event-feeds/limits.ts; undo and a cancelled sheet keep it meanwhile); named again, the clock
 * stops. Shows dated before yesterday (UTC) leave the stored list, so a show of day D survives the sweep of D+1 and
 * leaves with the sweep of D+2 (as the Datenschutz says); its hash is cleared, so the next read counts as a change.
 * Quota rows older than 30 days go. Answers how many feeds were deleted.
 * New shows (20261211100000_event_feed_seen.sql): event_feed_seen's rows of shows dated before the same cutoff go too,
 * so when a show was first seen is kept no longer than the show.
 */
create or replace function public.event_feeds_sweep() returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  removed integer;
  cutoff text := to_char((now() at time zone 'UTC')::date - 1, 'YYYY-MM-DD');
begin
  update public.event_feeds f set unreferenced_since = null
    where f.unreferenced_since is not null
      and public.account_names_feed(f.profile_id, f.provider, f.external_id);
  update public.event_feeds f set unreferenced_since = now()
    where f.unreferenced_since is null
      and not public.account_names_feed(f.profile_id, f.provider, f.external_id);
  delete from public.event_feeds f where f.unreferenced_since < now() - interval '7 days';
  get diagnostics removed = row_count;
  update public.event_feeds f set
      items = coalesce((
        select jsonb_agg(i.item order by i.position)
        from jsonb_array_elements(f.items) with ordinality as i (item, position)
        where i.item ->> 'date' >= cutoff), '[]'::jsonb),
      items_hash = null
    where exists (select 1 from jsonb_array_elements(f.items) as i (item) where i.item ->> 'date' < cutoff);
  delete from public.event_feed_seen s where s.show_date < cutoff;
  delete from public.event_feed_calls c where c.day < (now() at time zone 'UTC')::date - 30;
  delete from public.event_feed_account_calls a where a.day < (now() at time zone 'UTC')::date - 30;
  return removed;
end;
$$;

-- The same as 20261207100000_event_feeds.sql: our server only.
revoke execute on function
  public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text),
  public.event_feed_store(uuid, uuid, jsonb, text, integer, integer), public.event_feeds_sweep()
  from public, anon, authenticated;
grant execute on function
  public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text),
  public.event_feed_store(uuid, uuid, jsonb, text, integer, integer), public.event_feeds_sweep()
  to service_role;
