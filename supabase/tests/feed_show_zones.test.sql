-- A synced show's own time zone (20261210100000_feed_show_zones.sql, ADR 0104 follow-up): a show synced from a ticket
-- provider ends at local midnight after its date in its venue's zone, clamped to [event_day_end − 26 h, event_day_end];
-- without a usable zone it ends as a typed show does (event_day_end, 36 hours). The daily refresh lists the pages whose
-- synced show ended in its window. Only our server may ask.
-- Part 1's cases are also read by apps/web/src/features/creator/feed-end-sql.test.ts, which runs each through
-- feedShowEnd() in TypeScript: one list of literals checked by both runtimes. They use only fixed offsets (Etc/GMT±N)
-- and clock changes in the past, so neither a newer Node nor a newer Postgres image can move them.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** The session's time zone for the next statements of this transaction, and an assertion that it took. */
create function pg_temp.in_zone(zone text) returns text
language plpgsql as $$
begin
  perform set_config('timezone', zone, true);
  return is(current_setting('TimeZone'), zone, 'the session now runs in ' || zone);
end;
$$;

/** The ids of this file's people. */
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'zoe' then 'a1040000-0000-4000-8000-000000000001'
    when 'zed' then 'a1040000-0000-4000-8000-000000000002'
    when 'max' then 'a1040000-0000-4000-8000-000000000003'
    when 'gus' then 'a1040000-0000-4000-8000-000000000004'
    when 'pia' then 'a1040000-0000-4000-8000-000000000005'
    when 'rex' then 'a1040000-0000-4000-8000-000000000006'
    when 'kim' then 'a1040000-0000-4000-8000-000000000007'
    when 'sue' then 'a1040000-0000-4000-8000-000000000008'
    when 'bob' then 'a1040000-0000-4000-8000-000000000009'
  end)::uuid;
$$;

/** A show as the server stores it (fictional); `zone` null leaves the time zone out. */
create function pg_temp.show(show_id text, day text, zone text default 'Europe/Berlin') returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', show_id, 'date', day, 'time', '20:00', 'city', 'Hamburg', 'venue', 'Docks',
      'url', 'https://www.ticketmaster.de/event/' || show_id, 'status', 'onsale')
    || case when zone is null then '{}'::jsonb else jsonb_build_object('timezone', zone) end;
$$;

/** A page whose one events block names a Ticketmaster artist. */
create function pg_temp.page_naming(artist text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('profile', jsonb_build_object('displayName', 'Tour'), 'blocks', jsonb_build_array(
    jsonb_build_object('id', 'tour', 'type', 'events', 'items', '[]'::jsonb,
      'feed', jsonb_build_object('provider', 'ticketmaster', 'id', artist, 'name', 'Artist ' || artist))));
$$;

/** A feed row as the job would have left it. */
create function pg_temp.add_feed(handle text, artist text, shows jsonb, feed_status text default 'ok') returns void
language sql as $$
  insert into public.event_feeds (profile_id, provider, external_id, name, items, upstream_total, status, synced_at,
      attempted_at, next_sync_at)
    values (pg_temp.uid(handle), 'ticketmaster', artist, 'Artist ' || artist, shows, jsonb_array_length(shows),
      feed_status, now(), now(), now() + interval '1 day');
$$;

/** The names pages_due_refresh gives our server (as service_role) for a window, among this file's people. */
create function pg_temp.due(since timestamptz, until timestamptz) returns text[]
language plpgsql as $$
declare
  names text[];
begin
  perform set_config('role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  names := array(
    select d.username from public.pages_due_refresh(since, until) as d
    where d.username like '%-tz'
    order by d.username);
  perform set_config('role', 'none', true);
  return names;
end;
$$;

-- ── 1. When a synced show has ended: one list of literals, both runtimes ────────────────────
-- (day, the venue's zone, the instant it ends). feed-end-sql.test.ts parses the rows between the two marker lines, one
-- row per line, and fails when a line there that starts with `('` does not parse.
create temporary table cases (day text, zone text, ends timestamptz) on commit drop;
insert into cases values
  -- literal cases: begin
  ('2025-12-05', 'Etc/GMT-14', '2025-12-05 10:00:00+00'),
  ('2025-12-05', 'Etc/GMT-10', '2025-12-05 14:00:00+00'),
  ('2025-12-05', 'Etc/GMT-5', '2025-12-05 19:00:00+00'),
  ('2025-12-05', 'Etc/GMT-1', '2025-12-05 23:00:00+00'),
  ('2025-12-05', 'Etc/GMT-0', '2025-12-06 00:00:00+00'),
  ('2025-12-05', 'Etc/GMT+0', '2025-12-06 00:00:00+00'),
  ('2025-12-05', 'Etc/GMT+5', '2025-12-06 05:00:00+00'),
  ('2025-12-05', 'Etc/GMT+10', '2025-12-06 10:00:00+00'),
  ('2025-12-05', 'Etc/GMT+12', '2025-12-06 12:00:00+00'),
  ('2026-12-31', 'Etc/GMT-14', '2026-12-31 10:00:00+00'),
  ('2026-12-31', 'Etc/GMT+12', '2027-01-01 12:00:00+00'),
  ('2028-02-29', 'Etc/GMT-3', '2028-02-29 21:00:00+00'),
  ('2025-12-05', 'Europe/Berlin', '2025-12-05 23:00:00+00'),
  ('2025-07-05', 'Europe/Berlin', '2025-07-05 22:00:00+00'),
  ('2025-12-05', 'Asia/Kathmandu', '2025-12-05 18:15:00+00'),
  ('2025-09-06', 'America/Santiago', '2025-09-07 04:00:00+00'),
  ('2025-03-29', 'Atlantic/Azores', '2025-03-30 01:00:00+00'),
  ('2025-03-08', 'America/Havana', '2025-03-09 05:00:00+00'),
  ('2011-12-29', 'Pacific/Apia', '2011-12-30 10:00:00+00'),
  ('2025-04-05', 'America/Santiago', '2025-04-06 04:00:00+00'),
  ('2025-11-01', 'America/Havana', '2025-11-02 05:00:00+00'),
  ('2025-10-25', 'Atlantic/Azores', '2025-10-26 01:00:00+00');
  -- literal cases: end
-- What the rows say, in words: a fixed offset ends at local midnight (UTC+14: 10:00 UTC on the day, the earliest;
-- UTC−12: 12:00 UTC the next day, the latest, as ADR 0097's 36 hours); Berlin in winter and summer; a quarter-hour
-- zone; midnights a clock change skipped (Santiago and the Azores in spring, Havana in March: the moment of the change;
-- Samoa's skipped 30 December 2011: the next midnight that happened); and midnights a clock change repeated (Santiago
-- in April, Havana in November, the Azores in October: the later of the two).

create function pg_temp.literal_cases(zone text) returns setof text
language plpgsql as $$
declare
  c record;
begin
  return next pg_temp.in_zone(zone);
  for c in select * from cases loop
    return next is(public.feed_show_end(c.day, c.zone), c.ends,
      format('a show on %s in %s ends at %s (session in %s)', c.day, c.zone, c.ends at time zone 'UTC', zone));
  end loop;
  return next is(public.feed_show_end('2025-12-05', 'Etc/GMT-14'), public.event_day_end('2025-12-05') - interval '26 hours',
    'UTC+14 is the earliest end, 26 hours before event_day_end (session in ' || zone || ')');
  return next is(public.feed_show_end('2025-12-05', 'Etc/GMT+12'), public.event_day_end('2025-12-05'),
    'UTC−12 is the latest, event_day_end itself (session in ' || zone || ')');
end;
$$;

select * from pg_temp.literal_cases('UTC');
select * from pg_temp.literal_cases('Pacific/Kiritimati');
select * from pg_temp.literal_cases('America/Los_Angeles');
select pg_temp.in_zone('UTC');

-- ── 2. Without a usable zone: the 36 hours of a typed show ──────────────────────────────────
select is(public.feed_show_end('2025-12-05', z.zone), public.event_day_end('2025-12-05'),
    format('a show whose zone is %s ends as a typed show does (event_day_end)', coalesce(quote_literal(z.zone), 'missing')))
  from unnest(array[null, '', 'UTC', 'PST', 'EST5EDT', 'Mars/Olympus_Mons', 'Foo/ABC+15', 'Etc/GMT+13', 'Etc/GMT-15',
    'Etc/GMT+012', 'Europe/Berlin; drop', 'Europe/Berlin ', '/Europe/Berlin', 'Europe//Berlin', 'A/B/C/D',
    repeat('A', 33) || '/' || repeat('b', 31)]) as z (zone);
select is(char_length(repeat('A', 33) || '/' || repeat('b', 31)), 65, 'the last of those is one character over 64');
select is(public.feed_show_end('2025-12-05', 'europe/berlin'), '2025-12-05 23:00:00+00'::timestamptz,
  'a zone name in other letter case is the same zone, as in Intl');
select lives_ok($$ select public.feed_show_end('2027-02-30', 'Europe/Berlin') $$, '30 February does not throw');
select is(public.feed_show_end('2027-02-30', 'Europe/Berlin'), null, 'and has no end');
select is(public.feed_show_end('x', 'Europe/Berlin'), null, 'nor has a word');
select is(public.feed_show_end(null, 'Europe/Berlin'), null, 'nor a missing date');
select is(public.feed_show_end('', null), null, 'nor an empty one');
select lives_ok($$ select public.feed_show_end('2025-12-05', 'Mars/Olympus_Mons') $$, 'a zone this server does not know does not throw');

-- ── 3. Every zone this server knows ends inside the clamp by itself ─────────────────────────
-- The local midnight itself, before the clamp: for every name of pg_timezone_names in the pattern's shape and every day
-- of 2027 it lies between the end of the day in UTC+14 and in UTC−12. So the clamp guards odd inputs only.
create temporary table known_zones on commit drop as
  select z.name from pg_timezone_names z
  where z.name ~ '^(Etc/GMT(\+(1[0-2]|[0-9])|-(1[0-4]|[0-9]))|[A-Za-z_]+(/[A-Za-z_-]+){1,2})$';
select cmp_ok((select count(*)::int from known_zones), '>', 400, 'this server knows over 400 zones in the pattern''s shape');
select is(
  (select count(*)::int
   from known_zones z
   cross join generate_series(date '2027-01-01', date '2027-12-31', interval '1 day') as g (day)
   cross join lateral (select ((g.day::date + 1)::timestamp at time zone z.name) as local_end,
     public.event_day_end(to_char(g.day, 'YYYY-MM-DD')) as latest) e
   where e.local_end < e.latest - interval '26 hours' or e.local_end > e.latest),
  0, 'every known zone''s midnight after every day of 2027 lies in [event_day_end − 26 h, event_day_end]');
select is(
  (select count(*)::int
   from known_zones z
   cross join generate_series(date '2027-01-01', date '2027-12-31', interval '1 day') as g (day)
   where public.feed_show_end(to_char(g.day, 'YYYY-MM-DD'), z.name) is distinct from ((g.day::date + 1)::timestamp at time zone z.name)),
  0, 'so for each of them feed_show_end is that midnight, unclamped');
-- Before standard time, a place kept its local mean time, which can lie outside the range: there the clamp holds.
select ok(('1844-12-30'::timestamp at time zone 'Asia/Manila') > public.event_day_end('1844-12-29')
    and public.feed_show_end('1844-12-29', 'Asia/Manila') = public.event_day_end('1844-12-29'),
  'Manila''s local mean time before 1845 (UTC−15:56) ends later than UTC−12: clamped to event_day_end');
select ok(('1860-01-02'::timestamp at time zone 'America/Metlakatla') < public.event_day_end('1860-01-01') - interval '26 hours'
    and public.feed_show_end('1860-01-01', 'America/Metlakatla') = public.event_day_end('1860-01-01') - interval '26 hours',
  'Metlakatla''s local mean time before 1867 (UTC+15:13) ends earlier than UTC+14: clamped to event_day_end − 26 h');

-- ── 4. The functions: stable, empty search_path, run as their caller, closed to clients ─────
select is(
  (select count(*)::int from pg_proc p
   where p.oid in ('public.feed_show_end(text, text)'::regprocedure,
       'public.feeds_turn_between(uuid, jsonb, timestamptz, timestamptz)'::regprocedure)
     and p.provolatile = 's' and not p.prosecdef and p.proconfig = array['search_path=""']),
  2, 'feed_show_end and feeds_turn_between are stable, run as their caller, with an empty search path');
select is(
  (select count(*)::int from pg_proc p
   where p.oid = 'public.pages_due_refresh(timestamptz, timestamptz, text)'::regprocedure
     and p.provolatile = 's' and p.prosecdef and p.proconfig = array['search_path=""']),
  1, 'pages_due_refresh still runs as its owner, stable, with an empty search path');
select is(
  (select count(*)::int from unnest(array['public.feed_show_end(text, text)',
      'public.feeds_turn_between(uuid, jsonb, timestamptz, timestamptz)',
      'public.pages_due_refresh(timestamptz, timestamptz, text)']) as f (signature)
   cross join unnest(array['anon', 'authenticated']) as r (rolname)
   where has_function_privilege(r.rolname, f.signature, 'execute')),
  0, 'visitors and accounts may call none of the three');
select ok(has_function_privilege('service_role', 'public.pages_due_refresh(timestamptz, timestamptz, text)', 'execute'),
  'our server may ask for the refresh list');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.feed_show_end('2025-12-05', 'Europe/Berlin') $$, '42501', null, 'visitors cannot call feed_show_end');
select throws_ok($$ select public.feeds_turn_between(gen_random_uuid(), '{}'::jsonb, now() - interval '1 day', now()) $$, '42501', null,
  'nor feeds_turn_between');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1040000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.feed_show_end('2025-12-05', 'Europe/Berlin') $$, '42501', null, 'a signed-in creator cannot call feed_show_end');
select throws_ok($$ select public.feeds_turn_between(gen_random_uuid(), '{}'::jsonb, now() - interval '1 day', now()) $$, '42501', null,
  'nor feeds_turn_between');
reset role;

-- ── 5. The pages the daily refresh drops: synced shows that ended at their venue ────────────
-- Zoe's page names Z1, whose show on 5 December 2026 plays in Berlin: it ends at 23:00 UTC that day. Zed's names Z2
-- with the same show but no zone: it ends as a typed show, at 12:00 UTC on the 6th. Max connected M1, which his page
-- does not name. Gus's G1 is gone. Pia publishes by hand: only her published copy names P1. Rex's working copy names
-- R1, his published copy does not. Kim's K1 holds a show that does not parse, a list, a number and a date that is no
-- day, beside a show in Kiritimati on the 6th (it ends at 10:00 UTC on the 6th). Sue's account is suspended. Bob's
-- feed holds only a show of 28 November, long over.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('zoe'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zoe-tz@example.com', '{"username":"zoe-tz","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('zed'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zed-tz@example.com', '{"username":"zed-tz","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('max'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'max-tz@example.com', '{"username":"max-tz","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('gus'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gus-tz@example.com', '{"username":"gus-tz","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('pia'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia-tz@example.com', '{"username":"pia-tz","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('rex'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rex-tz@example.com', '{"username":"rex-tz","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('kim'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'kim-tz@example.com', '{"username":"kim-tz","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('sue'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sue-tz@example.com', '{"username":"sue-tz","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('bob'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob-tz@example.com', '{"username":"bob-tz","locale":"de"}', '{}', now(), now(), now());

insert into public.sites (profile_id, onboarded, theme, page) values
  (pg_temp.uid('zoe'), true, '{}', pg_temp.page_naming('Z1')),
  (pg_temp.uid('zed'), true, '{}', pg_temp.page_naming('Z2')),
  (pg_temp.uid('max'), true, '{}', pg_temp.page_naming('M9')),
  (pg_temp.uid('gus'), true, '{}', pg_temp.page_naming('G1')),
  (pg_temp.uid('pia'), true, '{}', pg_temp.page_naming('P2')),
  (pg_temp.uid('rex'), true, '{}', pg_temp.page_naming('R1')),
  (pg_temp.uid('kim'), true, '{}', pg_temp.page_naming('K1')),
  (pg_temp.uid('sue'), true, '{}', pg_temp.page_naming('S1')),
  (pg_temp.uid('bob'), true, '{}', pg_temp.page_naming('B1'));
update public.profiles set status = 'suspended' where id = pg_temp.uid('sue');
-- Published copies (as publish_my_page would have stored them): Pia's names P1; Rex's names nothing.
insert into public.site_releases (profile_id, page, theme) values
  (pg_temp.uid('pia'), pg_temp.page_naming('P1'), '{}'),
  (pg_temp.uid('rex'), jsonb_build_object('profile', jsonb_build_object('displayName', 'Rex'), 'blocks', '[]'::jsonb), '{}');

select pg_temp.add_feed('zoe', 'Z1', jsonb_build_array(pg_temp.show('z1-a', '2026-12-05'), pg_temp.show('z1-b', '2026-12-20')));
select pg_temp.add_feed('zed', 'Z2', jsonb_build_array(pg_temp.show('z2-a', '2026-12-05', null)));
select pg_temp.add_feed('max', 'M1', jsonb_build_array(pg_temp.show('m1-a', '2026-12-05')));
select pg_temp.add_feed('gus', 'G1', jsonb_build_array(pg_temp.show('g1-a', '2026-12-05')), 'gone');
select pg_temp.add_feed('pia', 'P1', jsonb_build_array(pg_temp.show('p1-a', '2026-12-05')));
select pg_temp.add_feed('pia', 'P2', jsonb_build_array(pg_temp.show('p2-a', '2026-12-20')));
select pg_temp.add_feed('rex', 'R1', jsonb_build_array(pg_temp.show('r1-a', '2026-12-05')));
select pg_temp.add_feed('kim', 'K1', jsonb_build_array('"2026-12-05"'::jsonb, '[1, 2]'::jsonb, '17'::jsonb,
  pg_temp.show('k1-x', 'garbage'), pg_temp.show('k1-y', '2027-02-30'), pg_temp.show('k1-a', '2026-12-06', 'Pacific/Kiritimati')));
select pg_temp.add_feed('sue', 'S1', jsonb_build_array(pg_temp.show('s1-a', '2026-12-05')));
select pg_temp.add_feed('bob', 'B1', jsonb_build_array(pg_temp.show('b1-a', '2026-11-28')));

-- feeds_turn_between on its own (as the owner of this test, with the page the refresh would pass).
select is(public.feeds_turn_between(pg_temp.uid('zoe'), pg_temp.page_naming('Z1'), '2026-12-05 22:00+00', '2026-12-06 00:00+00'), true,
  'a synced Berlin show that ended at 23:00 UTC is in a window around it');
select is(public.feeds_turn_between(pg_temp.uid('zoe'), pg_temp.page_naming('Z1'), '2026-12-05 23:00+00', '2026-12-05 23:00:01+00'), true,
  'the window includes its start');
select is(public.feeds_turn_between(pg_temp.uid('zoe'), pg_temp.page_naming('Z1'), '2026-12-05 22:00+00', '2026-12-05 23:00+00'), false,
  'and leaves out its end');
select is(public.feeds_turn_between(pg_temp.uid('zoe'), pg_temp.page_naming('Z1'), '2026-12-06 11:00+00', '2026-12-06 13:00+00'), false,
  'it is not in the window of the 36-hour end');
select is(public.feeds_turn_between(pg_temp.uid('zed'), pg_temp.page_naming('Z2'), '2026-12-05 22:00+00', '2026-12-06 00:00+00'), false,
  'the same show without a zone has not ended at 23:00 UTC');
select is(public.feeds_turn_between(pg_temp.uid('zed'), pg_temp.page_naming('Z2'), '2026-12-06 11:00+00', '2026-12-06 13:00+00'), true,
  'it ends at 12:00 UTC on the next day, as a typed show');
select is(public.feeds_turn_between(pg_temp.uid('zoe'), pg_temp.page_naming('Z2'), '2026-12-05 22:00+00', '2026-12-06 00:00+00'), false,
  'a page that does not name the feed is not asked about it');
select is(public.feeds_turn_between(pg_temp.uid('zed'), pg_temp.page_naming('Z1'), '2026-12-05 22:00+00', '2026-12-06 00:00+00'), false,
  'nor is another account''s feed of the same artist');
select lives_ok($$ select public.feeds_turn_between(pg_temp.uid('kim'), pg_temp.page_naming('K1'), '2026-12-05 00:00+00', '2026-12-07 00:00+00') $$,
  'shows that are not objects or carry no real day do not throw');
select is(public.feeds_turn_between(pg_temp.uid('kim'), pg_temp.page_naming('K1'), '2026-12-06 09:00+00', '2026-12-06 10:00+00'), false,
  'none of them counts, and Kiritimati''s show has not ended at 09:59 UTC');
select is(public.feeds_turn_between(pg_temp.uid('kim'), pg_temp.page_naming('K1'), '2026-12-06 10:00+00', '2026-12-06 11:00+00'), true,
  'it ends at 10:00 UTC on its own day (the end of the day in UTC+14)');
select is(public.feeds_turn_between(pg_temp.uid('bob'), pg_temp.page_naming('B1'), '2026-12-05 22:00+00', '2026-12-07 00:00+00'), false,
  'a show that ended long before the window does not count');
select is(public.feeds_turn_between(null, pg_temp.page_naming('Z1'), '2026-12-05 22:00+00', '2026-12-06 00:00+00'), false,
  'no account, no feed');

-- The refresh's list, as our server reads it. The 23:05 UTC run on 5 December (Hobby may start it from 23:00):
select is(pg_temp.due('2026-12-04 21:05+00', '2026-12-05 23:05+00'), array['pia-tz', 'zoe-tz'],
  'the 23:05 run lists the pages whose Berlin show just ended (Pia''s through her published copy); not Zed''s (no zone), Max''s (not named), Gus''s (gone), Rex''s (only his working copy names it) or Sue''s (suspended)');
select is(pg_temp.due('2026-12-04 21:05+00', '2026-12-05 23:00:30+00'), array['pia-tz', 'zoe-tz'], 'and so does a run 30 seconds after 23:00');
-- The 12:01 UTC run on 6 December:
select is(pg_temp.due('2026-12-05 10:01+00', '2026-12-06 12:01+00'), array['kim-tz', 'pia-tz', 'zed-tz', 'zoe-tz'],
  'the 12:01 run on the 6th lists Zoe again (its window reaches back 26 hours), Zed (36 hours), Pia (her published copy names P1) and Kim (Kiritimati, 10:00 UTC)');
select is(pg_temp.due('2026-12-06 12:01+00', '2026-12-06 23:05+00'), array[]::text[],
  'the next run, later that day, lists none of them');
select is(pg_temp.due('2026-12-05 23:05+00', '2026-12-06 12:01+00'), array['kim-tz', 'zed-tz'],
  'a window from one run to the next holds each end once');
select is(pg_temp.due('2026-12-06 12:01+00', '2026-12-05 23:05+00'), array[]::text[], 'a window that ends before it starts lists nothing');
select is(pg_temp.due('2026-11-28 23:05+00', '2026-12-05 23:05+00'), array['pia-tz', 'zoe-tz'],
  'a window of exactly 7 days is allowed (Bob''s show of 28 November ended at 23:00 UTC, before it)');
select is(pg_temp.due('2026-11-28 23:04+00', '2026-12-05 23:05+00'), array[]::text[], 'a longer one lists nothing');

-- A page due for a typed show and for a synced one is listed once.
update public.sites set page = jsonb_set(page, '{blocks,0,items}', '[{"date":"2026-12-05","city":"Bremen","venue":"Halle","url":"https://example.com/b","status":"onsale"}]')
  where profile_id = pg_temp.uid('zed');
select is(pg_temp.due('2026-12-05 10:01+00', '2026-12-06 12:01+00'), array['kim-tz', 'pia-tz', 'zed-tz', 'zoe-tz'],
  'a page with an own show and a synced show ending in the window is listed once');

-- Rex publishes: his published copy now names R1, so his page counts.
update public.site_releases set page = pg_temp.page_naming('R1') where profile_id = pg_temp.uid('rex');
select is(pg_temp.due('2026-12-04 21:05+00', '2026-12-05 23:05+00'), array['pia-tz', 'rex-tz', 'zoe-tz'],
  'once published, the feed its copy names counts');

select * from finish();
rollback;
