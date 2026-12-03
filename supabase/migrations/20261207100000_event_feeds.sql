-- Tour dates from ticket providers (ADR 0104, feature "ticketmaster" wave 1; docs/DECISIONS/0104-event-feeds.md).
--
-- A creator connects an artist in an events block's sheet ("Künstler verbinden"); from then on the artist's upcoming
-- Ticketmaster dates join the block's own dates. The shows are their own data, never page content: the page only names
-- the feed on the block (`feed: { provider, id, name, hidden? }`), and this file keeps one row per account, provider
-- and artist with the provider's upcoming shows (public.event_feeds). It is a cache of public tour data keyed by
-- artist, not an account connection: Linkyo's own API key reads it, no credential of the creator is involved and none
-- is stored here (per-account OAuth connections are auto-dms' public.connections, build plan I-8).
--
-- New:
-- - tables event_feeds (owners and the team with customers.view read granted columns; no client writes),
--   event_feed_calls and event_feed_account_calls (the provider quota per UTC day; service only);
-- - page_names_feed(page, provider, id) and account_names_feed(account, provider, id) (internal);
-- - public_event_feeds(handle, stale_days) for visitors: the shows of the feeds a public page names, read through
--   public_page(), which is not replaced;
-- - event_feed_connect, event_feeds_claim, event_feed_claim_one, event_feed_store, event_feed_failed,
--   event_feed_quota_take (service role only) and event_feeds_sweep (pg_cron 'linkyo-event-feeds-sweep', 03:33 UTC).
-- Manual publishing (ADR 0098, 20261204100000_manual_publishing.sql): a feed counts as named when the working copy
-- (sites.page) or the published copy (site_releases.page) of the same account names it, in the claim, the sweep and
-- the connect cap (account_names_feed). Visitors' feeds follow the published copy by themselves, since
-- public_event_feeds reads public_page().
--
-- Mirrored numbers: FEED_SWEEP_DAYS (`interval '7 days'` in event_feeds_sweep) and FEED_STALE_DAYS (the clamp's upper
-- bound 14 in public_event_feeds) in apps/web/src/features/event-feeds/limits.ts; limits.test.ts reads the newest
-- migration that defines each function. Every other number (cap, intervals, shares, leases) is an argument the server
-- passes in from limits.ts, so SQL holds no copy of it. EVENT_FEED_ID (packages/blocks/src/rules.ts) is mirrored by the
-- check external_id_format, and namedFeeds() (packages/blocks/src/event-feeds.ts) by page_names_feed().
-- Tests: supabase/tests/event_feeds.test.sql (every earlier file unchanged but ai.test.sql's list of cron jobs).
-- Go-live: the app degrades to own dates without it (PGRST202/PGRST205/42883/42P01 read as "not there yet"). It needs
-- 20261204100000_manual_publishing.sql first (the first statement refuses to run without shown_page and
-- site_releases). TICKETMASTER_API_KEY is set on Vercel only after a read-only check that this file is on the hosted
-- project. Never apply it there without the founder's go-ahead.
--
-- Rollback (nothing else depends on this file; account deletion needs no change, the foreign keys cascade):
--   select cron.unschedule('linkyo-event-feeds-sweep');
--   drop function public.event_feeds_sweep(), public.event_feed_quota_take(integer, text, integer, uuid, integer),
--     public.event_feed_failed(uuid, uuid, text), public.event_feed_store(uuid, uuid, jsonb, text, integer, integer),
--     public.event_feed_claim_one(uuid, text, text, integer, integer), public.event_feeds_claim(integer, integer),
--     public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text),
--     public.public_event_feeds(text, integer), public.account_names_feed(uuid, text, text),
--     public.page_names_feed(jsonb, text, text);
--   drop table public.event_feed_account_calls, public.event_feed_calls, public.event_feeds;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.shown_page(jsonb, jsonb)') is null or to_regclass('public.site_releases') is null then
    raise exception 'event_feeds needs 20261204100000_manual_publishing.sql first (public.shown_page or public.site_releases is missing)';
  end if;
end;
$$;

-- ── Connected artists and their upcoming shows ──────────────────────────────────────────────
-- One row per account, provider and artist. Written only by the server (service role) through the functions below:
-- the browser can read its own rows (and the team with customers.view), never write them, so no account can put
-- made-up shows under a provider's name. Shows are public tour data; only upcoming ones are kept.
create table public.event_feeds (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null constraint provider_known check (provider in ('ticketmaster')),
  external_id text not null constraint external_id_format check (external_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  name text not null constraint name_length check (char_length(name) between 1 and 120),
  url text constraint url_https check (url is null or (url ~ '^https://' and char_length(url) <= 2048)),
  items jsonb not null default '[]'::jsonb,
  items_hash text constraint items_hash_format check (items_hash is null or items_hash ~ '^[0-9a-f]{64}$'),
  upstream_total integer constraint upstream_total_positive check (upstream_total is null or upstream_total >= 0),
  status text not null default 'ok' constraint status_known check (status in ('ok', 'error', 'gone')),
  fail_count integer not null default 0 constraint fail_count_positive check (fail_count >= 0),
  last_error text constraint last_error_known check (
    last_error is null or last_error in ('rateLimited', 'upstream', 'timeout', 'unauthorized', 'notFound', 'quota')),
  synced_at timestamptz,
  attempted_at timestamptz,
  next_sync_at timestamptz not null default now(),
  claim uuid,
  claimed_until timestamptz,
  unreferenced_since timestamptz,
  -- Set on every connect (insert or reconnect), never by a sync: the cap counts rows connected in the last hour.
  connected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint one_feed_per_artist unique (profile_id, provider, external_id),
  constraint items_array check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100),
  constraint items_size check (pg_column_size(items) < 200000)
);
comment on table public.event_feeds is
  'Upcoming shows of an artist an account connected (ADR 0104): a cache of public tour data keyed by artist, no credential.';
create index event_feeds_due on public.event_feeds (next_sync_at) where status <> 'gone';
create trigger event_feeds_touch before update on public.event_feeds
  for each row execute function public.touch_updated_at();

alter table public.event_feeds enable row level security;
create policy "owners read their event feeds" on public.event_feeds
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "team reads event feeds" on public.event_feeds
  for select to authenticated using (public.has_permission('customers.view'));
revoke all on public.event_feeds from authenticated, anon;
-- Never the job's bookkeeping (claim, lease, hash, failures, schedule).
grant select (id, profile_id, provider, external_id, name, url, items, upstream_total, status, last_error, synced_at,
  created_at) on public.event_feeds to authenticated;

-- Calls to the providers per UTC day and share of the daily quota: 'sync' (the job and the dashboard's refresh on
-- open) and 'interactive' (lookups, connects, "update now"). Each share has its own cap, so neither can use up the
-- other. Service only: RLS on, no policy.
create table public.event_feed_calls (
  day date not null,
  bucket text not null constraint bucket_known check (bucket in ('sync', 'interactive')),
  calls integer not null default 0 constraint calls_positive check (calls >= 0),
  primary key (day, bucket)
);
alter table public.event_feed_calls enable row level security;
revoke all on public.event_feed_calls from authenticated, anon;

-- Calls per account and UTC day (lookups, connects, "update now", refresh on open), so one account cannot spend a
-- share that other creators need. The in-route limiter counts per instance only (apps/web/src/lib/rate-limit.ts); this
-- holds across instances. An account id, a day and a number, nothing else. Service only; deleted with the account.
create table public.event_feed_account_calls (
  day date not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  calls integer not null default 0 constraint calls_positive check (calls >= 0),
  primary key (day, profile_id)
);
alter table public.event_feed_account_calls enable row level security;
revoke all on public.event_feed_account_calls from authenticated, anon;

-- ── Helpers (internal) ──────────────────────────────────────────────────────────────────────
/**
 * Whether a page has an events block that names this feed, whatever the block's visibility (a block switched off or
 * outside its schedule still holds its artist). Mirrors namedFeeds() in packages/blocks/src/event-feeds.ts.
 */
create function public.page_names_feed(page jsonb, feed_provider text, feed_id text) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(page -> 'blocks') = 'array' then exists (
      select 1 from jsonb_array_elements(page -> 'blocks') as e (block)
      where jsonb_typeof(e.block) = 'object' and e.block ->> 'type' = 'events'
        and e.block #>> '{feed,provider}' = feed_provider and e.block #>> '{feed,id}' = feed_id)
    else false end;
$$;
revoke execute on function public.page_names_feed(jsonb, text, text) from public, anon, authenticated;
grant execute on function public.page_names_feed(jsonb, text, text) to service_role;

/**
 * Whether an account's page names this feed: its working copy (public.sites) or, with manual publishing on (ADR 0098),
 * its published copy (public.site_releases). A feed named only by the published copy is what visitors see, so it keeps
 * syncing, counts towards the cap and is never swept; one named only by the working copy is about to be published.
 */
create function public.account_names_feed(account uuid, feed_provider text, feed_id text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
      select 1 from public.sites s
      where s.profile_id = account and public.page_names_feed(s.page, feed_provider, feed_id))
    or exists (
      select 1 from public.site_releases r
      where r.profile_id = account and public.page_names_feed(r.page, feed_provider, feed_id));
$$;
revoke execute on function public.account_names_feed(uuid, text, text) from public, anon, authenticated;
grant execute on function public.account_names_feed(uuid, text, text) to service_role;

-- ── What visitors may see ───────────────────────────────────────────────────────────────────
/**
 * The upcoming shows of the feeds that the page's visible events blocks name, read through public_page() so every rule
 * of who and what is public applies unchanged (account, onboarding, confirmation, unpublish, hidden/scheduled/team-
 * hidden blocks, and since ADR 0098 the published copy). public_page() keeps a paused page's blocks (the app cuts it
 * down), so the pause is checked here: a paused page hands out no synced dates. Not a feed that is gone or whose last
 * success is older than `stale_days` (the app passes FEED_STALE_DAYS from apps/web/src/features/event-feeds/
 * limits.ts). The argument is clamped to 1–14 days: a caller can only shorten the window (for example if the
 * provider's terms require fresher data, without a migration), never show older data than the 14 days decided here
 * (limits.test.ts reads this body for the 14). Null acts as 14. '[]' for an unknown or non-public page.
 * Each feed: {provider, id, items, total, syncedAt}, in provider and id order.
 */
create function public.public_event_feeds(handle text, stale_days integer default 14) returns jsonb
language sql stable security definer set search_path = '' as $$
  with shown as (select public.public_page(handle) -> 'page' as page)
  select coalesce(jsonb_agg(jsonb_build_object(
      'provider', f.provider, 'id', f.external_id, 'items', f.items, 'total', f.upstream_total, 'syncedAt', f.synced_at)
      order by f.provider, f.external_id), '[]'::jsonb)
  from shown
  join public.profiles p on p.username = lower(trim(handle))::extensions.citext
  join public.event_feeds f on f.profile_id = p.id
  where shown.page is not null
    and coalesce(shown.page #> '{profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
    and f.status <> 'gone'
    and f.synced_at > now() - make_interval(days => least(greatest(coalesce(stale_days, 14), 1), 14))
    and public.page_names_feed(shown.page, f.provider, f.external_id);
$$;
revoke execute on function public.public_event_feeds(text, integer) from public;
grant execute on function public.public_event_feeds(text, integer) to anon, authenticated, service_role;

-- ── Server (service role only) ──────────────────────────────────────────────────────────────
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
 */
create function public.event_feed_connect(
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
  return jsonb_build_object('provider', saved.provider, 'id', saved.external_id, 'name', saved.name, 'url', saved.url,
    'items', saved.items, 'total', saved.upstream_total, 'status', saved.status, 'lastError', saved.last_error,
    'syncedAt', saved.synced_at);
end;
$$;

/**
 * The scheduled job takes up to `max_feeds` feeds that are due: next_sync_at passed, not gone, not leased, the account
 * active and onboarded, its page not paused (a live setting of the working copy) and still naming the feed (working or
 * published copy, account_names_feed). Each is leased for `lease_seconds` with a fresh claim, so overlapping runs
 * never take the same feed (skip locked) and a late answer of an old run cannot overwrite a newer one
 * (event_feed_store checks the claim). At most 500 a call.
 */
create function public.event_feeds_claim(max_feeds integer, lease_seconds integer)
returns table (feed uuid, claim uuid, username text, provider text, external_id text, fail_count integer)
language sql volatile security definer set search_path = '' as $$
  with due as (
    select f.id, f.profile_id
    from public.event_feeds f
    join public.profiles p on p.id = f.profile_id
    join public.sites s on s.profile_id = f.profile_id
    where f.next_sync_at <= now() and f.status <> 'gone'
      and (f.claimed_until is null or f.claimed_until < now())
      and p.status = 'active' and s.onboarded
      and coalesce(s.page #> '{profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
      and public.account_names_feed(f.profile_id, f.provider, f.external_id)
    order by f.next_sync_at
    limit greatest(1, least(max_feeds, 500))
    for update of f skip locked
  )
  update public.event_feeds f
    set claim = gen_random_uuid(), claimed_until = now() + make_interval(secs => lease_seconds)
  from due join public.profiles p on p.id = due.profile_id
  where f.id = due.id
  returning f.id, f.claim, p.username::text, f.provider, f.external_id, f.fail_count;
$$;

/**
 * "Update now" (and the dashboard's refresh on open) for one feed of one account: {feed, claim, username}, or
 * {error: 'inactive'} / {error: 'notFound'} / {error: 'tooSoon' | 'busy', retryAfter: seconds}. A suspended account
 * calls no provider and takes no quota, as it connects none (event_feed_connect) and the job skips its paused page.
 * At most once per `min_gap_seconds` (attempted_at is set here, so failures count too); 'busy' while the job or
 * another tap holds the lease.
 */
create function public.event_feed_claim_one(
  account uuid, feed_provider text, feed_id text, min_gap_seconds integer, lease_seconds integer
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  target public.event_feeds;
  fresh uuid := gen_random_uuid();
begin
  if not public.is_active(account) then
    return jsonb_build_object('error', 'inactive');
  end if;
  select * into target from public.event_feeds f
    where f.profile_id = account and f.provider = feed_provider and f.external_id = feed_id
    for update;
  if target.id is null then
    return jsonb_build_object('error', 'notFound');
  end if;
  if target.attempted_at is not null and target.attempted_at > now() - make_interval(secs => min_gap_seconds) then
    return jsonb_build_object('error', 'tooSoon', 'retryAfter',
      ceil(extract(epoch from (target.attempted_at + make_interval(secs => min_gap_seconds) - now())))::integer);
  end if;
  if target.claimed_until is not null and target.claimed_until > now() then
    return jsonb_build_object('error', 'busy', 'retryAfter',
      ceil(extract(epoch from (target.claimed_until - now())))::integer);
  end if;
  update public.event_feeds f
    set claim = fresh, claimed_until = now() + make_interval(secs => lease_seconds), attempted_at = now()
    where f.id = target.id;
  return jsonb_build_object('feed', target.id, 'claim', fresh,
    'username', (select p.username::text from public.profiles p where p.id = account));
end;
$$;

/**
 * Stores a successful read under its claim: true when the shows changed (their hash differs), false when not, null
 * when the claim was lost (nothing written). The next sync is due after `interval_hours` plus up to 30 minutes, so feeds
 * spread over the hours.
 */
create function public.event_feed_store(
  feed uuid, feed_claim uuid, feed_items jsonb, feed_hash text, feed_total integer, interval_hours integer
) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  previous_hash text;
begin
  select f.items_hash into previous_hash from public.event_feeds f
    where f.id = feed and f.claim = feed_claim
    for update;
  if not found then
    return null;
  end if;
  update public.event_feeds f set
    items = feed_items, items_hash = feed_hash, upstream_total = feed_total, status = 'ok', fail_count = 0,
    last_error = null, synced_at = now(), attempted_at = now(),
    next_sync_at = now() + make_interval(hours => interval_hours) + make_interval(secs => floor(random() * 1800)::integer),
    claim = null, claimed_until = null
  where f.id = feed;
  return previous_hash is distinct from feed_hash;
end;
$$;

/**
 * Records a failed read under its claim (a wrong or lost claim changes nothing). Our own problems (quota, rate limit,
 * key) do not count against the feed; 'notFound' (the provider no longer knows the artist) makes it 'gone'; three
 * other failures in a row make it 'error'. Back-off: 1, 2, 4, 8, 16, then 24 hours; after 'quota' the next UTC day
 * (plus up to an hour); after our other problems one hour. An unknown code throws linkyo:invalid.
 */
create function public.event_feed_failed(feed uuid, feed_claim uuid, code text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  ours boolean;
begin
  if code is null or code not in ('rateLimited', 'upstream', 'timeout', 'unauthorized', 'notFound', 'quota') then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  ours := code in ('quota', 'rateLimited', 'unauthorized');
  update public.event_feeds f set
    attempted_at = now(), claim = null, claimed_until = null, last_error = code,
    fail_count = case when ours then f.fail_count else f.fail_count + 1 end,
    status = case
      when code = 'notFound' then 'gone'
      when not ours and f.fail_count + 1 >= 3 then 'error'
      else f.status end,
    next_sync_at = case
      when code = 'quota' then (((now() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC')
        + make_interval(mins => floor(random() * 60)::integer)
      when ours then now() + interval '1 hour'
      else now() + least(interval '24 hours', interval '1 hour' * power(2, least(f.fail_count, 5)))
    end
  where f.id = feed and f.claim = feed_claim;
end;
$$;

/**
 * Takes `wanted` calls from today's (UTC) quota share `share` ('sync' or 'interactive') when they fit under `cap` and,
 * with an `account`, from that account's calls of the day when they fit under `account_cap` (no cap when null). Both
 * or neither: 'ok'; 'quota' when the share is spent (nothing taken); 'accountQuota' when the account's day is spent
 * (nothing taken). The account row is locked before the share row, always in that order, so concurrent calls never
 * deadlock. (The argument is not called `bucket`: a variable named like a column breaks the ON CONFLICT target in
 * plpgsql.) `account` and `account_cap` default to null, so the generated type makes them optional.
 */
create function public.event_feed_quota_take(
  wanted integer, share text, cap integer, account uuid default null, account_cap integer default null
) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
  mine integer;
  taken integer;
begin
  if share is null or share not in ('sync', 'interactive') or wanted is null or wanted < 1 then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  if account is not null then
    insert into public.event_feed_account_calls (day, profile_id, calls) values (today, account, 0)
      on conflict (day, profile_id) do nothing;
    select a.calls into mine from public.event_feed_account_calls a
      where a.day = today and a.profile_id = account
      for update;
    if mine::bigint + wanted > coalesce(account_cap, 2147483647) then
      return 'accountQuota';
    end if;
  end if;
  insert into public.event_feed_calls (day, bucket, calls) values (today, share, 0)
    on conflict (day, bucket) do nothing;
  update public.event_feed_calls c set calls = c.calls + wanted
    where c.day = today and c.bucket = share and c.calls::bigint + wanted <= cap
    returning c.calls into taken;
  if taken is null then
    return 'quota';
  end if;
  if account is not null then
    update public.event_feed_account_calls a set calls = a.calls + wanted
      where a.day = today and a.profile_id = account;
  end if;
  return 'ok';
end;
$$;

/**
 * Daily housekeeping (pure SQL, pg_cron at 03:33 UTC): a feed no page of its account names any more (neither the
 * working nor the published copy, account_names_feed) starts a clock and is deleted after 7 days (FEED_SWEEP_DAYS in
 * apps/web/src/features/event-feeds/limits.ts; undo and a cancelled sheet keep it meanwhile); named again, the clock
 * stops. Shows dated before yesterday (UTC) leave the stored list, so a show of day D survives the sweep of D+1 and
 * leaves with the sweep of D+2 (as the Datenschutz says); its hash is cleared, so the next read counts as a change.
 * Quota rows older than 30 days go. Answers how many feeds were deleted.
 */
create function public.event_feeds_sweep() returns integer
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
  delete from public.event_feed_calls c where c.day < (now() at time zone 'UTC')::date - 30;
  delete from public.event_feed_account_calls a where a.day < (now() at time zone 'UTC')::date - 30;
  return removed;
end;
$$;

revoke execute on function
  public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text),
  public.event_feeds_claim(integer, integer), public.event_feed_claim_one(uuid, text, text, integer, integer),
  public.event_feed_store(uuid, uuid, jsonb, text, integer, integer), public.event_feed_failed(uuid, uuid, text),
  public.event_feed_quota_take(integer, text, integer, uuid, integer), public.event_feeds_sweep()
  from public, anon, authenticated;
grant execute on function
  public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text),
  public.event_feeds_claim(integer, integer), public.event_feed_claim_one(uuid, text, text, integer, integer),
  public.event_feed_store(uuid, uuid, jsonb, text, integer, integer), public.event_feed_failed(uuid, uuid, text),
  public.event_feed_quota_take(integer, text, integer, uuid, integer), public.event_feeds_sweep()
  to service_role;

-- 03:33 UTC: between the purges at 03:27 and 03:37, before the sync's Vercel cron at 04:17 (build plan §4.3).
select cron.schedule('linkyo-event-feeds-sweep', '33 3 * * *', 'select public.event_feeds_sweep()');
