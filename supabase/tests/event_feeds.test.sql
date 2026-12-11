-- Tour dates from ticket providers (20261207100000_event_feeds.sql, ADR 0104): connected artists live in their own
-- table, written only by our server through its functions; visitors get the shows of the feeds a public page names,
-- read through public_page(); the job claims, stores and fails feeds under leases; the quota has two shares and a
-- per-account day; the nightly sweep forgets orphans, ended shows and old counters. With manual publishing (ADR 0098)
-- a feed named only by the published copy counts as named.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** The ids of this file's people. */
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'ana' then 'a7000000-0000-4000-8000-000000000001'
    when 'ben' then 'a7000000-0000-4000-8000-000000000002'
    when 'sue' then 'a7000000-0000-4000-8000-000000000003'
    when 'neo' then 'a7000000-0000-4000-8000-000000000004'
    when 'pia' then 'a7000000-0000-4000-8000-000000000005'
    when 'cara' then 'a7000000-0000-4000-8000-000000000006'
    when 'dora' then 'a7000000-0000-4000-8000-000000000007'
    when 'tess' then 'a7000000-0000-4000-8000-000000000008'
    when 'eddie' then 'a7000000-0000-4000-8000-000000000009'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** How far ahead a time is, in whole hours ('1 h'; the exact interval when it is not whole hours). */
create function pg_temp.hours_ahead(at timestamptz) returns text
language sql stable as $$
  select case when extract(epoch from at - now()) % 3600 = 0 then (extract(epoch from at - now()) / 3600)::int::text || ' h'
    else (at - now())::text end;
$$;

/** Today in UTC (the quota's day and the sweep's clock). */
create function pg_temp.today() returns date
language sql stable as $$
  select (now() at time zone 'UTC')::date;
$$;

/** A show as the provider lists it (fictional). */
create function pg_temp.show(show_id text, day date) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', show_id, 'date', to_char(day, 'YYYY-MM-DD'), 'time', '20:00', 'timezone', 'Europe/Berlin',
    'city', 'Hamburg', 'venue', 'Docks', 'country', 'DE', 'url', 'https://www.ticketmaster.de/event/' || show_id, 'status', 'onsale');
$$;

/** An events block that names a Ticketmaster artist. */
create function pg_temp.events_block(block_id text, artist text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', block_id, 'type', 'events', 'items', '[]'::jsonb,
    'feed', jsonb_build_object('provider', 'ticketmaster', 'id', artist, 'name', 'Artist ' || artist));
$$;

/** A feed row as the server would have left it: synced, due tomorrow, connected two hours ago (counts only if named). */
create function pg_temp.add_feed(handle text, artist text, shows jsonb default '[]'::jsonb) returns uuid
language sql as $$
  insert into public.event_feeds (profile_id, provider, external_id, name, url, items, items_hash, upstream_total,
      synced_at, attempted_at, next_sync_at, connected_at)
    values (pg_temp.uid(handle), 'ticketmaster', artist, 'Artist ' || artist, 'https://www.ticketmaster.de/artist/' || artist,
      shows, repeat('a', 64), jsonb_array_length(shows), now(), now() - interval '1 hour', now() + interval '1 day',
      now() - interval '2 hours')
  returning id;
$$;

/** One feed row (read as postgres). */
create function pg_temp.feed(handle text, artist text) returns public.event_feeds
language sql stable as $$
  select * from public.event_feeds where profile_id = pg_temp.uid(handle) and provider = 'ticketmaster' and external_id = artist;
$$;

/** Leases a feed as the job would (a fresh claim, five minutes); answers the claim. */
create function pg_temp.lease(handle text, artist text) returns uuid
language sql as $$
  update public.event_feeds set claim = gen_random_uuid(), claimed_until = now() + interval '5 minutes'
  where profile_id = pg_temp.uid(handle) and provider = 'ticketmaster' and external_id = artist
  returning claim;
$$;

/** Connects an artist as POST /api/event-feeds does (named notation; the cap is 5, one hour counts as recent). */
create function pg_temp.connect(handle text, artist text) returns jsonb
language sql as $$
  select public.event_feed_connect(account => pg_temp.uid(handle), feed_provider => 'ticketmaster', feed_id => artist,
    feed_name => 'Artist ' || artist, feed_items => jsonb_build_array(pg_temp.show(artist || '-1', pg_temp.today() + 30)),
    feed_hash => repeat('c', 64), feed_total => 1, max_feeds => 5, interval_hours => 6, recent_minutes => 60,
    feed_url => 'https://www.ticketmaster.de/artist/' || artist);
$$;

/** Editing the working copy as the editor's autosave does (sites_guard runs as for every save). */
create function pg_temp.patch_block(handle text, block_id text, patch jsonb) returns void
language sql as $$
  update public.sites s set page = jsonb_set(s.page, '{blocks}', (
    select jsonb_agg(case when b.block ->> 'id' = block_id then b.block || patch else b.block end order by b.position)
    from jsonb_array_elements(s.page -> 'blocks') with ordinality as b (block, position)))
  where s.profile_id = pg_temp.uid(handle);
$$;

create function pg_temp.drop_block(handle text, block_id text) returns void
language sql as $$
  update public.sites s set page = jsonb_set(s.page, '{blocks}', coalesce((
    select jsonb_agg(b.block order by b.position)
    from jsonb_array_elements(s.page -> 'blocks') with ordinality as b (block, position)
    where b.block ->> 'id' is distinct from block_id), '[]'::jsonb))
  where s.profile_id = pg_temp.uid(handle);
$$;

create function pg_temp.set_paused(handle text, paused boolean) returns void
language sql as $$
  update public.sites set page = jsonb_set(page, '{profile,visibility}', jsonb_build_object('paused', paused), true)
  where profile_id = pg_temp.uid(handle);
$$;

/** The artist ids public_event_feeds() hands out for a page, in order. */
create function pg_temp.public_ids(handle text, stale_days integer default 14) returns text[]
language sql stable as $$
  select coalesce(array_agg(f ->> 'id' order by p), '{}'::text[])
  from jsonb_array_elements(public.public_event_feeds(handle, stale_days)) with ordinality as e (f, p);
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Ana tours and has a public page with an events block naming artist K1; Ben names K9 and also connected K1 (not on
-- his page); Sue's account is suspended; Neo has not finished the welcome flow; Pia publishes by hand: her published
-- copy names P1, her working copy P2 to P5; Cara names five artists; Dora names none; Tess owns the team (customers.view)
-- and Eddie is an editor (no customers.view).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('ana'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.com', '{"username":"ana-feeds","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('ben'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.com', '{"username":"ben-feeds","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('sue'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sue@example.com', '{"username":"sue-feeds","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('neo'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'neo@example.com', '{"username":"neo-feeds","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('pia'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia@example.com', '{"username":"pia-feeds","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('cara'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cara@example.com', '{"username":"cara-feeds","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('dora'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dora@example.com', '{"username":"dora-feeds","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('tess'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tess@example.com', '{"username":"tess-feeds","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('eddie'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eddie@example.com', '{"username":"eddie-feeds","locale":"de"}', '{}', now(), now(), now());
insert into public.team_members (user_id, role) values (pg_temp.uid('tess'), 'owner'), (pg_temp.uid('eddie'), 'editor');

insert into public.sites (profile_id, onboarded, theme, page) values
  (pg_temp.uid('ana'), true, '{"template":"nocturne"}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Ana Tour', 'visibility', jsonb_build_object('paused', false)),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'shop', 'type', 'link', 'title', 'Shop', 'url', 'https://example.com/shop'),
      pg_temp.events_block('tour', 'K1')))),
  (pg_temp.uid('ben'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Ben'),
    'blocks', jsonb_build_array(pg_temp.events_block('dates', 'K9')))),
  (pg_temp.uid('sue'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Sue'),
    'blocks', jsonb_build_array(pg_temp.events_block('dates', 'K1')))),
  (pg_temp.uid('neo'), false, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'نيو'),
    'blocks', jsonb_build_array(pg_temp.events_block('dates', 'K1')))),
  (pg_temp.uid('pia'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Pia'),
    'blocks', jsonb_build_array(pg_temp.events_block('p2', 'P2'), pg_temp.events_block('p3', 'P3'),
      pg_temp.events_block('p4', 'P4'), pg_temp.events_block('p5', 'P5')))),
  (pg_temp.uid('cara'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Cara'),
    'blocks', jsonb_build_array(pg_temp.events_block('c1', 'C1'), pg_temp.events_block('c2', 'C2'),
      pg_temp.events_block('c3', 'C3'), pg_temp.events_block('c4', 'C4'), pg_temp.events_block('c5', 'C5')))),
  (pg_temp.uid('dora'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Dora'),
    'blocks', jsonb_build_array(jsonb_build_object('id', 'web', 'type', 'link', 'title', 'Web', 'url', 'https://example.com/dora'))));
update public.profiles set status = 'suspended' where id = pg_temp.uid('sue');
-- Pia's published copy names P1 only (as publish_my_page would have stored it).
insert into public.site_releases (profile_id, page, theme) values (pg_temp.uid('pia'), jsonb_build_object(
  'profile', jsonb_build_object('displayName', 'Pia'), 'blocks', jsonb_build_array(pg_temp.events_block('p1', 'P1'))), '{}');

-- ── 14. public_page() is not touched ────────────────────────────────────────────────────────
-- (Checked first, before any page below changes: what visitors get of a page is the same, byte for byte, before and
-- after its feeds exist.)
create temporary table before_feeds on commit drop as
  select handle, public.public_page(handle)::text as answer
  from unnest(array['ana-feeds', 'ben-feeds', 'pia-feeds', 'cara-feeds']) as h (handle);

select pg_temp.add_feed('ana', 'K1', jsonb_build_array(pg_temp.show('k1-a', pg_temp.today() + 10), pg_temp.show('k1-b', pg_temp.today() + 40)));
select pg_temp.add_feed('ben', 'K9', jsonb_build_array(pg_temp.show('k9-a', pg_temp.today() + 5)));
select pg_temp.add_feed('ben', 'K1', jsonb_build_array(pg_temp.show('ben-only', pg_temp.today() + 7)));
select pg_temp.add_feed('sue', 'K1', jsonb_build_array(pg_temp.show('sue-a', pg_temp.today() + 7)));
select pg_temp.add_feed('neo', 'K1', jsonb_build_array(pg_temp.show('neo-a', pg_temp.today() + 7)));
select pg_temp.add_feed('pia', artist, jsonb_build_array(pg_temp.show(lower(artist) || '-a', pg_temp.today() + 9)))
  from unnest(array['P1', 'P2', 'P3', 'P4', 'P5', 'P8']) as a (artist);
select pg_temp.add_feed('cara', artist) from unnest(array['C1', 'C2', 'C3', 'C4', 'C5']) as a (artist);

select is((select count(*)::int from before_feeds b where public.public_page(b.handle)::text = b.answer), 4,
  'public_page() answers byte for byte as before the feeds existed (four pages, one with a published copy)');
select is(
  (select count(*)::int from pg_proc p where p.oid = 'public.public_page(text)'::regprocedure
     and position('event_feeds' in p.prosrc) = 0 and position('shown_page(' in p.prosrc) > 0),
  1, 'public_page() is still drafts'' body and reads no feed');

-- ── 1. Schema ───────────────────────────────────────────────────────────────────────────────
select has_table('public', 'event_feeds', 'connected artists have a table');
select has_table('public', 'event_feed_calls', 'the quota shares have a table');
select has_table('public', 'event_feed_account_calls', 'and each account''s day');
select columns_are('public', 'event_feeds', array['id', 'profile_id', 'provider', 'external_id', 'name', 'url', 'items',
    'items_hash', 'upstream_total', 'status', 'fail_count', 'last_error', 'synced_at', 'attempted_at', 'next_sync_at',
    'claim', 'claimed_until', 'unreferenced_since', 'connected_at', 'created_at', 'updated_at'],
  'a feed holds the artist, its shows and the job''s bookkeeping');
select columns_are('public', 'event_feed_calls', array['day', 'bucket', 'calls'], 'a share is a day, a bucket and a number');
select columns_are('public', 'event_feed_account_calls', array['day', 'profile_id', 'calls'],
  'an account''s day is an account, a day and a number, nothing else');
select ok((select relrowsecurity from pg_class where oid = 'public.event_feeds'::regclass), 'feeds have row-level security');
select ok((select relrowsecurity from pg_class where oid = 'public.event_feed_calls'::regclass), 'the shares too');
select ok((select relrowsecurity from pg_class where oid = 'public.event_feed_account_calls'::regclass), 'and the accounts'' days');
select has_index('public', 'event_feeds', 'event_feeds_due', 'the job finds due feeds through an index');
select col_is_unique('public', 'event_feeds', array['profile_id', 'provider', 'external_id'], 'one row per account and artist');
select fk_ok('public', 'event_feeds', 'profile_id', 'public', 'profiles', 'id', 'every feed belongs to an account');
select fk_ok('public', 'event_feed_account_calls', 'profile_id', 'public', 'profiles', 'id', 'and every account day');

-- ── 2. Checks ───────────────────────────────────────────────────────────────────────────────
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name) values ('a7000000-0000-4000-8000-000000000001', 'eventim', 'X1', 'X') $$,
  '23514', null, 'an unknown provider is refused');
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name) values ('a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'not an id!', 'X') $$,
  '23514', null, 'an id outside [A-Za-z0-9_-]{1,64} is refused (EVENT_FEED_ID)');
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name, items)
    select 'a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'X2', 'X', jsonb_agg(jsonb_build_object('id', 's' || n)) from generate_series(1, 101) n $$,
  '23514', null, '101 shows are refused');
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name, items) values ('a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'X3', 'X', '{}') $$,
  '23514', null, 'shows are an array');
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name, last_error) values ('a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'X4', 'X', 'oops') $$,
  '23514', null, 'an unknown error code is refused');
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name, url) values ('a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'X5', 'X', 'http://example.com') $$,
  '23514', null, 'the artist''s page is https only');
select throws_ok($$ insert into public.event_feed_calls (day, bucket) values (current_date, 'other') $$,
  '23514', null, 'an unknown quota bucket is refused');

-- ── 3. Row-level security ───────────────────────────────────────────────────────────────────
select set_config('test.all_feeds', (select count(*)::text from public.event_feeds), true);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select id from public.event_feeds $$, '42501', null, 'a visitor reads no feed at all (only public_event_feeds)');
select throws_ok($$ select day from public.event_feed_calls $$, '42501', null, 'nor the shares');
select throws_ok($$ select day from public.event_feed_account_calls $$, '42501', null, 'nor any account''s day');
select throws_ok($$ insert into public.event_feed_calls (day, bucket, calls) values (current_date, 'sync', 0) $$, '42501', null,
  'and writes none');
reset role;

select pg_temp.act_as('ana');
set local role authenticated;
select is((select array_agg(external_id order by external_id) from public.event_feeds), array['K1'], 'an owner reads her own feeds only');
select is((select name from public.event_feeds where external_id = 'K1'), 'Artist K1', 'with the artist''s name');
select throws_ok($$ select claim from public.event_feeds $$, '42501', null, 'but never the claim');
select throws_ok($$ select items_hash from public.event_feeds $$, '42501', null, 'the hash');
select throws_ok($$ select next_sync_at from public.event_feeds $$, '42501', null, 'the schedule');
select throws_ok($$ select fail_count from public.event_feeds $$, '42501', null, 'or the failures');
select throws_ok($$ insert into public.event_feeds (profile_id, provider, external_id, name) values ('a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'K2', 'Made up') $$,
  '42501', null, 'an owner cannot put shows under a provider''s name');
select throws_ok($$ update public.event_feeds set name = 'Renamed' $$, '42501', null, 'nor change a feed');
select throws_ok($$ delete from public.event_feeds $$, '42501', null, 'nor delete one');
select throws_ok($$ select day from public.event_feed_calls $$, '42501', null, 'an account reads no share');
select throws_ok($$ select calls from public.event_feed_account_calls $$, '42501', null, 'not even its own day');
select throws_ok($$ insert into public.event_feed_account_calls (day, profile_id, calls) values (current_date, 'a7000000-0000-4000-8000-000000000001', 0) $$,
  '42501', null, 'and writes neither');
select throws_ok($$ update public.event_feed_calls set calls = 0 $$, '42501', null, 'nor resets a share');
select pg_temp.act_as('tess');
select is((select count(id)::text from public.event_feeds), current_setting('test.all_feeds'),
  'the team with customers.view reads every feed');
select pg_temp.act_as('eddie');
select is((select count(id)::int from public.event_feeds), 0, 'an editor without customers.view reads none');
reset role;

-- ── 4. Who may call what ────────────────────────────────────────────────────────────────────
select is(
  (select count(*)::int from unnest(array[
      'public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text)',
      'public.event_feeds_claim(integer, integer)', 'public.event_feed_claim_one(uuid, text, text, integer, integer)',
      'public.event_feed_store(uuid, uuid, jsonb, text, integer, integer)', 'public.event_feed_failed(uuid, uuid, text)',
      'public.event_feed_quota_take(integer, text, integer, uuid, integer)', 'public.event_feeds_sweep()',
      'public.page_names_feed(jsonb, text, text)', 'public.account_names_feed(uuid, text, text)']) as f (signature)
   cross join unnest(array['anon', 'authenticated']) as r (rolname)
   where has_function_privilege(r.rolname, f.signature, 'execute')),
  0, 'visitors and accounts may call none of the server''s functions');
select is(
  (select count(*)::int from unnest(array[
      'public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text)',
      'public.event_feeds_claim(integer, integer)', 'public.event_feed_claim_one(uuid, text, text, integer, integer)',
      'public.event_feed_store(uuid, uuid, jsonb, text, integer, integer)', 'public.event_feed_failed(uuid, uuid, text)',
      'public.event_feed_quota_take(integer, text, integer, uuid, integer)', 'public.event_feeds_sweep()']) as f (signature)
   where has_function_privilege('service_role', f.signature, 'execute')),
  7, 'our server may call all seven');
select ok(has_function_privilege('anon', 'public.public_event_feeds(text, integer)', 'execute'), 'visitors may read a page''s feeds');
select ok(has_function_privilege('authenticated', 'public.public_event_feeds(text, integer)', 'execute'), 'signed in too');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and (p.proname like 'event\_feed%' or p.proname = 'public_event_feeds')
     and p.prosecdef and p.proconfig = array['search_path=""']),
  array['event_feed_claim_one', 'event_feed_connect', 'event_feed_failed', 'event_feed_quota_take', 'event_feed_store',
    'event_feeds_claim', 'event_feeds_sweep', 'public_event_feeds'],
  'the eight entry points are security definer with an empty search path');
select is(
  (select count(*)::int from pg_proc p
   where p.oid in ('public.page_names_feed(jsonb, text, text)'::regprocedure, 'public.account_names_feed(uuid, text, text)'::regprocedure)
     and not p.prosecdef and p.proconfig = array['search_path=""']),
  2, 'the two helpers run as their caller, with an empty search path');

select pg_temp.act_as('ana');
set local role authenticated;
select throws_ok($$ select pg_temp.connect('ana', 'K2') $$, '42501', null, 'an owner cannot connect around the server');
select throws_ok($$ select public.event_feeds_claim(10, 300) $$, '42501', null, 'nor claim feeds');
select throws_ok($$ select public.event_feed_store('a7000000-0000-4000-8000-000000000001', gen_random_uuid(), '[]', repeat('b', 64), 0, 6) $$,
  '42501', null, 'nor store shows');
select throws_ok($$ select public.event_feed_quota_take(1, 'interactive', 500) $$, '42501', null, 'nor take from the quota');
select throws_ok($$ select public.event_feeds_sweep() $$, '42501', null, 'nor sweep');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.event_feed_claim_one('a7000000-0000-4000-8000-000000000001', 'ticketmaster', 'K1', 300, 300) $$,
  '42501', null, 'a visitor cannot claim a feed');
select throws_ok($$ select public.event_feed_failed(gen_random_uuid(), gen_random_uuid(), 'upstream') $$, '42501', null, 'nor fail one');
select is(pg_temp.public_ids('ana-feeds'), array['K1'], 'but reads the feeds of a public page');
reset role;

-- ── 5. Connecting an artist ─────────────────────────────────────────────────────────────────
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.connect('ana', 'K2') - 'syncedAt', jsonb_build_object('provider', 'ticketmaster', 'id', 'K2', 'name', 'Artist K2',
    'url', 'https://www.ticketmaster.de/artist/K2', 'items', jsonb_build_array(pg_temp.show('K2-1', pg_temp.today() + 30)),
    'total', 1, 'status', 'ok', 'lastError', null),
  'a connect answers the feed as the dashboard reads it');
reset role;
select is((select array[status, items_hash, upstream_total::text, claim::text] from pg_temp.feed('ana', 'K2')),
  array['ok', repeat('c', 64), '1', null], 'and stores it, synced, without a claim');
select ok((select synced_at = now() and attempted_at = now() and connected_at = now() and next_sync_at = now() + interval '6 hours'
           from pg_temp.feed('ana', 'K2')), 'read now, next due in six hours');

update public.event_feeds set status = 'error', fail_count = 2, last_error = 'upstream', unreferenced_since = now() - interval '3 days',
    connected_at = now() - interval '2 hours', claim = gen_random_uuid(), claimed_until = now() + interval '1 minute'
  where profile_id = pg_temp.uid('ana') and external_id = 'K2';
set local role service_role;
select is(public.event_feed_connect(account => pg_temp.uid('ana'), feed_provider => 'ticketmaster', feed_id => 'K2',
    feed_name => 'Artist K2 renamed', feed_items => '[]', feed_hash => repeat('d', 64), feed_total => 0,
    max_feeds => 5, interval_hours => 6, recent_minutes => 60) ->> 'url', null,
  'connecting again without an address (feed_url is optional) updates the same row');
reset role;
select is((select count(*)::int from public.event_feeds where profile_id = pg_temp.uid('ana') and external_id = 'K2'), 1, 'one row per artist');
select ok((select status = 'ok' and fail_count = 0 and last_error is null and unreferenced_since is null and connected_at = now()
             and claim is null and claimed_until is null and name = 'Artist K2 renamed' and items = '[]'::jsonb
           from pg_temp.feed('ana', 'K2')),
  'and resets the status, the failures, the sweep''s clock, the lease and the time it was connected');

set local role service_role;
select throws_ok($$ select pg_temp.connect('sue', 'K5') $$, 'P0001', 'linkyo:inactive', 'a suspended account cannot connect');
select throws_ok($$ select public.event_feed_connect(account => gen_random_uuid(), feed_provider => 'ticketmaster', feed_id => 'K5',
    feed_name => 'X', feed_items => '[]', feed_hash => repeat('d', 64), feed_total => 0, max_feeds => 5, interval_hours => 6,
    recent_minutes => 60) $$, 'P0001', 'linkyo:inactive', 'nor an account that does not exist');

-- The cap counts what the saved page names: Cara names five artists.
select throws_ok($$ select pg_temp.connect('cara', 'C6') $$, 'P0001', 'linkyo:tooMany', 'five artists on the saved page: the sixth is refused');
select lives_ok($$ select pg_temp.connect('cara', 'C3') $$, 'reconnecting one of the five never counts against itself');
reset role;
select pg_temp.drop_block('cara', 'c5');
set local role service_role;
select lives_ok($$ select pg_temp.connect('cara', 'C6') $$, 'one taken off the page and saved frees its place at once');
select throws_ok($$ select pg_temp.connect('cara', 'C7') $$, 'P0001', 'linkyo:tooMany', 'and the new one counts from now on');

-- And artists connected in the last hour: Dora names none.
select lives_ok($$ select pg_temp.connect('dora', artist) from unnest(array['D1', 'D2', 'D3', 'D4', 'D5']) as a (artist) $$,
  'five artists connected one after the other');
select throws_ok($$ select pg_temp.connect('dora', 'D6') $$, 'P0001', 'linkyo:tooMany',
  'a sixth within the hour is refused, though no page names them yet');
select lives_ok($$ select pg_temp.connect('dora', 'D3') $$, 'reconnecting one of them never throws');
reset role;
update public.event_feeds set connected_at = now() - interval '2 hours'
  where profile_id = pg_temp.uid('dora') and external_id in ('D1', 'D2', 'D3', 'D4', 'D5');
set local role service_role;
select lives_ok($$ select pg_temp.connect('dora', 'D6') $$, 'two hours later the unnamed five no longer count');

-- Manual publishing: P1 is named only by Pia's published copy, P2 to P5 only by her working copy.
select throws_ok($$ select pg_temp.connect('pia', 'P6') $$, 'P0001', 'linkyo:tooMany',
  'an artist named only by the published copy counts towards the cap (4 in the working copy + 1)');
reset role;

-- ── 6. What visitors get ────────────────────────────────────────────────────────────────────
select set_config('test.ana_public', (
  select jsonb_build_array(jsonb_build_object('provider', 'ticketmaster', 'id', 'K1', 'items', f.items, 'total', 2, 'syncedAt', f.synced_at))
  from pg_temp.feed('ana', 'K1') f)::text, true);
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.public_event_feeds('ana-feeds'), current_setting('test.ana_public')::jsonb,
  'a visible block''s feed: its shows, the provider''s total and when it was read (Ana''s own K1, never Ben''s)');
select is(pg_temp.public_ids('Ana-Feeds '), array['K1'], 'the name in any case');
select is(pg_temp.public_ids('ben-feeds'), array['K9'], 'Ben''s page hands out what it names, not his unnamed K1');
select is(pg_temp.public_ids('pia-feeds'), array['P1'], 'with manual publishing, what the published copy names');
select is(public.public_event_feeds('nobody-feeds'), '[]'::jsonb, 'an unknown name: none');
select is(public.public_event_feeds('sue-feeds'), '[]'::jsonb, 'a suspended account: none');
select is(public.public_event_feeds('neo-feeds'), '[]'::jsonb, 'an account still in the welcome flow: none');
reset role;

select pg_temp.patch_block('ana', 'tour', '{"visible": false}');
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'a block switched off hands out no feed');
select pg_temp.patch_block('ana', 'tour', '{"visible": true, "schedule": {"from": "2099-01-01T00:00:00Z"}}');
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'nor one outside its schedule');
select pg_temp.patch_block('ana', 'tour', '{"schedule": {"from": "2000-01-01T00:00:00Z"}}');
select is(pg_temp.public_ids('ana-feeds'), array['K1'], 'inside it again: there it is');
insert into public.moderation_decisions (profile_id, username, action, block_id, ground, reason)
  values (pg_temp.uid('ana'), 'ana-feeds', 'hide_block', 'tour', 'terms', 'The tour block is hidden in this test.');
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'nor a block the team hid');
update public.moderation_decisions set lifted_at = now() where profile_id = pg_temp.uid('ana') and action = 'hide_block';
insert into public.moderation_decisions (profile_id, username, action, ground, reason)
  values (pg_temp.uid('ana'), 'ana-feeds', 'unpublish', 'terms', 'The page is unpublished in this test.');
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'nor any block of an unpublished page');
update public.moderation_decisions set lifted_at = now() where profile_id = pg_temp.uid('ana') and action = 'unpublish';
select pg_temp.set_paused('ana', true);
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'a paused page hands out no synced dates (public_page keeps its blocks)');
select pg_temp.set_paused('ana', false);
select is(pg_temp.public_ids('ana-feeds'), array['K1'], 'back on: there it is');

update public.event_feeds set status = 'gone' where profile_id = pg_temp.uid('ana') and external_id = 'K1';
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'a feed the provider no longer knows: none');
update public.event_feeds set status = 'error', synced_at = now() - interval '15 days' where profile_id = pg_temp.uid('ana') and external_id = 'K1';
select is(pg_temp.public_ids('ana-feeds'), '{}'::text[], 'last read 15 days ago: none');
select is(pg_temp.public_ids('ana-feeds', 30), '{}'::text[], 'asking for 30 days still gives none (clamped to 14)');
update public.event_feeds set synced_at = now() - interval '13 days' where profile_id = pg_temp.uid('ana') and external_id = 'K1';
select is(pg_temp.public_ids('ana-feeds'), array['K1'], 'read 13 days ago: shown (a failing feed keeps its last shows)');
select is(pg_temp.public_ids('ana-feeds', null), array['K1'], 'null acts as 14 days');
update public.event_feeds set synced_at = now() - interval '3 days' where profile_id = pg_temp.uid('ana') and external_id = 'K1';
select is(pg_temp.public_ids('ana-feeds', 2), '{}'::text[], 'a caller may shorten the window: 2 days hides one read 3 days ago');
update public.event_feeds set status = 'ok', synced_at = now() where profile_id = pg_temp.uid('ana') and external_id = 'K1';
select is(pg_temp.public_ids('ana-feeds', 0), array['K1'], 'never below a day (0 acts as 1)');
select is(pg_temp.public_ids('ana-feeds'), array['K1'], 'Ana''s connected K2 is not on her page: never handed out');

-- ── 7. The job claims due feeds ─────────────────────────────────────────────────────────────
update public.event_feeds set next_sync_at = now() + interval '1 day', claim = null, claimed_until = null;
update public.event_feeds f set next_sync_at = now() - interval '1 minute'
  from public.profiles p
  where p.id = f.profile_id and (p.username::text, f.external_id) in (
    ('ana-feeds', 'K1'), ('ana-feeds', 'K2'), ('ben-feeds', 'K9'), ('sue-feeds', 'K1'), ('neo-feeds', 'K1'),
    ('pia-feeds', 'P1'), ('pia-feeds', 'P2'), ('pia-feeds', 'P3'), ('cara-feeds', 'C1'));
update public.event_feeds set status = 'gone' where profile_id = pg_temp.uid('pia') and external_id = 'P2';
update public.event_feeds set claim = gen_random_uuid(), claimed_until = now() + interval '1 minute'
  where profile_id = pg_temp.uid('cara') and external_id = 'C1';
select pg_temp.set_paused('ben', true);

create temporary table first_claim (feed uuid, claim uuid, username text, provider text, external_id text, fail_count integer)
  on commit drop;
grant insert, select on first_claim to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into first_claim select * from public.event_feeds_claim(50, 300);
select is((select array_agg(username || ':' || external_id order by username, external_id) from first_claim),
  array['ana-feeds:K1', 'pia-feeds:P1', 'pia-feeds:P3'],
  'due, named feeds of active, onboarded, unpaused pages; named by the published copy (P1) or the working copy (P3)');
select is((select count(*)::int from public.event_feeds_claim(50, 300)), 0, 'a second run within the lease takes none of them again');
reset role;
select ok((select bool_and(f.claim = c.claim and f.claimed_until = now() + interval '300 seconds')
           from first_claim c join public.event_feeds f on f.id = c.feed),
  'each is leased under a fresh claim for the lease');
select is((select array_agg(distinct provider || '/' || fail_count::text) from first_claim), array['ticketmaster/0'],
  'with its provider and failures');
select is((select count(*)::int from public.event_feeds where claim is not null), 4, 'nothing else was leased (Cara''s C1 was already)');
select pg_temp.set_paused('ben', false);

-- ── 8. Storing a read ───────────────────────────────────────────────────────────────────────
select set_config('test.k1', (select id::text from pg_temp.feed('ana', 'K1')), true);
select set_config('test.k1_claim', (select claim::text from pg_temp.feed('ana', 'K1')), true);
set local role service_role;
select is(public.event_feed_store(current_setting('test.k1')::uuid, gen_random_uuid(), '[]', repeat('b', 64), 0, 6), null,
  'a lost claim stores nothing');
reset role;
select is((select jsonb_array_length(items) from pg_temp.feed('ana', 'K1')), 2, 'the shows are as they were');
set local role service_role;
select is(public.event_feed_store(current_setting('test.k1')::uuid, current_setting('test.k1_claim')::uuid,
    jsonb_build_array(pg_temp.show('k1-c', pg_temp.today() + 12)), repeat('b', 64), 3, 6), true,
  'under its claim, new shows are stored and reported as a change');
reset role;
select ok((select items = jsonb_build_array(pg_temp.show('k1-c', pg_temp.today() + 12)) and items_hash = repeat('b', 64)
             and upstream_total = 3 and status = 'ok' and synced_at = now() and claim is null and claimed_until is null
             and next_sync_at >= now() + interval '6 hours' and next_sync_at < now() + interval '6 hours 30 minutes'
           from pg_temp.feed('ana', 'K1')),
  'stored, the lease cleared, the next read due in 6 to 6.5 hours');
select set_config('test.k1_claim', pg_temp.lease('ana', 'K1')::text, true);
set local role service_role;
select is(public.event_feed_store(current_setting('test.k1')::uuid, current_setting('test.k1_claim')::uuid,
    jsonb_build_array(pg_temp.show('k1-c', pg_temp.today() + 12)), repeat('b', 64), 3, 6), false,
  'the same shows again are no change');
select is(public.event_feed_store(current_setting('test.k1')::uuid, current_setting('test.k1_claim')::uuid,
    '[]', repeat('e', 64), 0, 6), null, 'and a claim is good for one answer only');
reset role;

-- The provider's word on a show (ADR 0104, follow-up "An offsale state"): no SQL reads or drops a show's keys, so a show
-- with `providerStatus` is stored and handed to visitors exactly as the server built it.
select set_config('test.k1_claim', pg_temp.lease('ana', 'K1')::text, true);
select set_config('test.k1_words', jsonb_build_array(
    pg_temp.show('k1-c', pg_temp.today() + 12) || '{"providerStatus": "offsale"}'::jsonb,
    pg_temp.show('k1-d', pg_temp.today() + 14) || '{"providerStatus": "rescheduled"}'::jsonb)::text, true);
set local role service_role;
select is(public.event_feed_store(current_setting('test.k1')::uuid, current_setting('test.k1_claim')::uuid,
    current_setting('test.k1_words')::jsonb, repeat('c', 64), 3, 6), true,
  'shows the provider lists as not on sale or rescheduled are stored like any other');
reset role;
select is((select items from pg_temp.feed('ana', 'K1')), current_setting('test.k1_words')::jsonb,
  'each with the provider''s word as the server wrote it');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.public_event_feeds('ana-feeds') -> 0 -> 'items', current_setting('test.k1_words')::jsonb,
  'and visitors'' feeds hand them out unchanged (the page drops the ticket promise, never the show)');
reset role;

-- ── 9. Recording a failed read ──────────────────────────────────────────────────────────────
select set_config('test.k9', (select id::text from pg_temp.feed('ben', 'K9')), true);
update public.event_feeds set fail_count = 0, status = 'ok' where id = current_setting('test.k9')::uuid;
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'upstream');
reset role;
select is((select array[status, fail_count::text, last_error, pg_temp.hours_ahead(next_sync_at), coalesce(claim::text, 'free')] from pg_temp.feed('ben', 'K9')),
  array['ok', '1', 'upstream', '1 h', 'free'], 'a first failure: tried again in an hour, the lease cleared');
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'timeout');
reset role;
select is((select array[status, fail_count::text, pg_temp.hours_ahead(next_sync_at)] from pg_temp.feed('ben', 'K9')),
  array['ok', '2', '2 h'], 'a second: in two hours');
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'upstream');
reset role;
select is((select array[status, fail_count::text, pg_temp.hours_ahead(next_sync_at)] from pg_temp.feed('ben', 'K9')),
  array['error', '3', '4 h'], 'a third in a row: the feed is in error, tried again in four hours');
update public.event_feeds set fail_count = 7 where id = current_setting('test.k9')::uuid;
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'upstream');
reset role;
select is((select pg_temp.hours_ahead(next_sync_at) from pg_temp.feed('ben', 'K9')), '24 h', 'the back-off stops at a day');

update public.event_feeds set fail_count = 1, status = 'ok', last_error = null where id = current_setting('test.k9')::uuid;
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'quota');
reset role;
select ok((select fail_count = 1 and status = 'ok' and last_error = 'quota'
             and next_sync_at >= ((pg_temp.today() + 1)::timestamp at time zone 'UTC')
             and next_sync_at < ((pg_temp.today() + 1)::timestamp at time zone 'UTC') + interval '1 hour'
           from pg_temp.feed('ben', 'K9')),
  'the quota spent: not the feed''s fault, tried again early on the next UTC day');
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'rateLimited');
reset role;
select is((select array[fail_count::text, pg_temp.hours_ahead(next_sync_at)] from pg_temp.feed('ben', 'K9')), array['1', '1 h'],
  'nor a rate limit: an hour, no failure counted');
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, gen_random_uuid(), 'notFound');
reset role;
select is((select array[status, last_error] from pg_temp.feed('ben', 'K9')), array['ok', 'rateLimited'], 'a wrong claim changes nothing');
select set_config('test.claim', pg_temp.lease('ben', 'K9')::text, true);
set local role service_role;
select public.event_feed_failed(current_setting('test.k9')::uuid, current_setting('test.claim')::uuid, 'notFound');
reset role;
select is((select status from pg_temp.feed('ben', 'K9')), 'gone', 'the provider no longer knows the artist: gone');
set local role service_role;
select throws_ok($$ select public.event_feed_failed(current_setting('test.k9')::uuid, gen_random_uuid(), 'broken') $$,
  'P0001', 'linkyo:invalid', 'an unknown code is refused');
reset role;

-- ── 10. "Update now" for one feed ───────────────────────────────────────────────────────────
update public.event_feeds set claim = null, claimed_until = null, attempted_at = now() - interval '1 minute'
  where profile_id = pg_temp.uid('ana') and external_id = 'K1';
set local role service_role;
select is(public.event_feed_claim_one(pg_temp.uid('ana'), 'ticketmaster', 'K9', 300, 300), '{"error": "notFound"}'::jsonb,
  'another account''s artist is not found');
select is(public.event_feed_claim_one(pg_temp.uid('ana'), 'ticketmaster', 'K1', 300, 300), '{"error": "tooSoon", "retryAfter": 240}'::jsonb,
  'tried a minute ago: too soon, with the seconds left of the gap');
reset role;
update public.event_feeds set attempted_at = now() - interval '10 minutes', claim = gen_random_uuid(), claimed_until = now() + interval '100 seconds'
  where profile_id = pg_temp.uid('ana') and external_id = 'K1';
set local role service_role;
select is(public.event_feed_claim_one(pg_temp.uid('ana'), 'ticketmaster', 'K1', 300, 300), '{"error": "busy", "retryAfter": 100}'::jsonb,
  'while the job holds it: busy, with the seconds left of the lease');
reset role;
update public.event_feeds set claim = null, claimed_until = null where profile_id = pg_temp.uid('ana') and external_id = 'K1';
-- A suspended account: no claim, no try recorded, so no provider call and no quota.
update public.profiles set status = 'suspended' where id = pg_temp.uid('ana');
set local role service_role;
select is(public.event_feed_claim_one(pg_temp.uid('ana'), 'ticketmaster', 'K1', 300, 300), '{"error": "inactive"}'::jsonb,
  'a suspended account''s feed is not claimed: inactive');
reset role;
select ok((select f.claim is null and f.claimed_until is null and f.attempted_at = now() - interval '10 minutes' from pg_temp.feed('ana', 'K1') f),
  'and the feed is left as it was: no claim, no try recorded');
update public.profiles set status = 'active' where id = pg_temp.uid('ana');
set local role service_role;
select set_config('test.one', public.event_feed_claim_one(pg_temp.uid('ana'), 'ticketmaster', 'K1', 300, 300)::text, true);
reset role;
select ok((select (current_setting('test.one')::jsonb ->> 'feed')::uuid = f.id and (current_setting('test.one')::jsonb ->> 'claim')::uuid = f.claim
             and current_setting('test.one')::jsonb ->> 'username' = 'ana-feeds' and f.attempted_at = now()
             and f.claimed_until = now() + interval '300 seconds'
           from pg_temp.feed('ana', 'K1') f),
  'otherwise the feed, a fresh claim and the page''s name; the try is recorded');
set local role service_role;
select is(public.event_feed_claim_one(pg_temp.uid('ana'), 'ticketmaster', 'K1', 300, 300) ->> 'error', 'tooSoon', 'and a second tap waits');
reset role;

-- ── 11. The quota ───────────────────────────────────────────────────────────────────────────
insert into public.event_feed_calls (day, bucket, calls) values (pg_temp.today() - 1, 'interactive', 1000);
set local role service_role;
select is(array[public.event_feed_quota_take(1, 'interactive', 3), public.event_feed_quota_take(2, 'interactive', 3)], array['ok', 'ok'],
  'calls are taken while they fit the share (yesterday''s count does not matter)');
select is(public.event_feed_quota_take(1, 'interactive', 3), 'quota', 'past the cap: quota');
select is(array[public.event_feed_quota_take(1, 'sync', 2), public.event_feed_quota_take(1, 'sync', 2)], array['ok', 'ok'],
  'the spent interactive share leaves the sync share untouched');
select is(public.event_feed_quota_take(1, 'sync', 2), 'quota', 'which has its own cap');
select is(public.event_feed_quota_take(1, 'interactive', 4), 'ok', 'and the spent sync share took nothing from the interactive one');
reset role;
select is((select array_agg(bucket || '=' || calls order by bucket) from public.event_feed_calls where day = pg_temp.today()),
  array['interactive=4', 'sync=2'], 'counted per share and UTC day');
set local role service_role;
select is(array[public.event_feed_quota_take(1, 'sync', 100, pg_temp.uid('dora'), 2), public.event_feed_quota_take(1, 'sync', 100, pg_temp.uid('dora'), 2)],
  array['ok', 'ok'], 'an account takes from its own day too');
select is(public.event_feed_quota_take(1, 'sync', 100, pg_temp.uid('dora'), 2), 'accountQuota', 'past its day: accountQuota');
reset role;
select is((select calls from public.event_feed_calls where day = pg_temp.today() and bucket = 'sync'), 4,
  'and nothing was taken from the share for the refused call');
select is((select calls from public.event_feed_account_calls where day = pg_temp.today() and profile_id = pg_temp.uid('dora')), 2,
  'the account''s day holds its calls');
set local role service_role;
select is(public.event_feed_quota_take(1, 'interactive', 4, pg_temp.uid('ana'), 10), 'quota', 'a spent share refuses an account with calls left');
reset role;
select is((select calls from public.event_feed_account_calls where day = pg_temp.today() and profile_id = pg_temp.uid('ana')), 0,
  'and takes nothing from the account');
set local role service_role;
select is(public.event_feed_quota_take(5, 'interactive', 500, pg_temp.uid('ana')), 'ok', 'without an account cap only the share counts');
select throws_ok($$ select public.event_feed_quota_take(1, 'bucket', 10) $$, 'P0001', 'linkyo:invalid', 'an unknown share is refused');
select throws_ok($$ select public.event_feed_quota_take(0, 'sync', 10) $$, 'P0001', 'linkyo:invalid', 'and so is taking nothing');
reset role;

-- ── 12. The nightly sweep ───────────────────────────────────────────────────────────────────
update public.event_feeds set unreferenced_since = null;
update public.event_feeds set unreferenced_since = now() - interval '3 days' where profile_id = pg_temp.uid('ana') and external_id = 'K1';
update public.event_feeds set unreferenced_since = now() - interval '8 days' where profile_id = pg_temp.uid('ben') and external_id = 'K1';
update public.event_feeds set unreferenced_since = now() - interval '6 days' where profile_id = pg_temp.uid('pia') and external_id = 'P8';
update public.event_feeds set
    items = jsonb_build_array(pg_temp.show('two-days-ago', pg_temp.today() - 2), pg_temp.show('yesterday', pg_temp.today() - 1),
      pg_temp.show('today', pg_temp.today()), pg_temp.show('soon', pg_temp.today() + 5) || '{"providerStatus": "offsale"}'::jsonb),
    items_hash = repeat('f', 64)
  where profile_id = pg_temp.uid('ana') and external_id = 'K1';
insert into public.event_feed_calls (day, bucket, calls) values (pg_temp.today() - 31, 'sync', 5), (pg_temp.today() - 30, 'sync', 5);
insert into public.event_feed_account_calls (day, profile_id, calls) values
  (pg_temp.today() - 31, pg_temp.uid('ana'), 3), (pg_temp.today() - 30, pg_temp.uid('ana'), 3);

select is(public.event_feeds_sweep(), 1, 'the sweep deletes one feed (Ben''s K1, unnamed for 8 days)');
select is((select count(*)::int from public.event_feeds where profile_id = pg_temp.uid('ben') and external_id = 'K1'), 0,
  'after 7 days without a page naming it, a feed is gone');
select is((select unreferenced_since from pg_temp.feed('ana', 'K2')), now(), 'a feed no page names starts the clock');
select is((select unreferenced_since from pg_temp.feed('pia', 'P8')), now() - interval '6 days', 'six days on, it is kept');
select is((select unreferenced_since from pg_temp.feed('ana', 'K1')), null, 'named again, the clock stops');
select ok((select unreferenced_since is null from pg_temp.feed('pia', 'P1')),
  'a feed named only by the published copy is neither marked nor deleted');
select ok((select unreferenced_since is null from pg_temp.feed('pia', 'P3')), 'nor one named only by the working copy');
select is((select array_agg(i ->> 'id' order by p) from pg_temp.feed('ana', 'K1') f, jsonb_array_elements(f.items) with ordinality as e (i, p)),
  array['yesterday', 'today', 'soon'], 'shows dated before yesterday (UTC) leave the list: a show of day D goes with the sweep of D+2');
select is((select items_hash from pg_temp.feed('ana', 'K1')), null, 'and the hash is cleared, so the next read counts as a change');
select is((select f.items -> 2 from pg_temp.feed('ana', 'K1') f), pg_temp.show('soon', pg_temp.today() + 5) || '{"providerStatus": "offsale"}'::jsonb,
  'a show the sweep keeps keeps every key, the provider''s word too');
select is((select items_hash from pg_temp.feed('ana', 'K2')), repeat('d', 64), 'a feed with nothing ended keeps its hash');
select is((select array_agg(day order by day) from public.event_feed_calls where bucket = 'sync' and day < pg_temp.today() - 1),
  array[pg_temp.today() - 30], 'share counts older than 30 days go');
select is((select array_agg(day order by day) from public.event_feed_account_calls where profile_id = pg_temp.uid('ana') and day < pg_temp.today()),
  array[pg_temp.today() - 30], 'and so do accounts'' days');
select is((select count(*)::int from cron.job where jobname = 'linkyo-event-feeds-sweep' and schedule = '33 3 * * *'
             and command = 'select public.event_feeds_sweep()'), 1, 'the sweep runs every night at 03:33 UTC');

-- ── 13. Deleting an account ─────────────────────────────────────────────────────────────────
select ok((select count(*) from public.event_feeds where profile_id = pg_temp.uid('dora')) > 0
          and (select count(*) from public.event_feed_account_calls where profile_id = pg_temp.uid('dora')) > 0,
  'Dora has feeds and calls of the day');
delete from auth.users where id = pg_temp.uid('dora');
select is((select count(*)::int from public.event_feeds where profile_id = pg_temp.uid('dora')), 0, 'deleting an account deletes its feeds');
select is((select count(*)::int from public.event_feed_account_calls where profile_id = pg_temp.uid('dora')), 0, 'and its calls');

select * from finish();
rollback;
