-- "New show" for tour dates (20261211100000_event_feed_seen.sql, ADR 0104, "Follow-up: new shows"): when Linkyo first
-- read each show of a connected artist. A connect records its shows as seen at connect; a stored read that changed
-- records the ids the feed never listed, first seen now; an id seen before keeps its row (only its date follows); an
-- unchanged read writes nothing; after a read cut at the provider's 100, a show that enters at the list's end is never
-- new; the nightly sweep forgets rows whose show is over. Owners and the team with customers.view read the rows; nobody
-- but our server writes them.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** The ids of this file's people. */
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'ana' then 'a8000000-0000-4000-8000-000000000001'
    when 'ben' then 'a8000000-0000-4000-8000-000000000002'
    when 'tess' then 'a8000000-0000-4000-8000-000000000003'
    when 'eddie' then 'a8000000-0000-4000-8000-000000000004'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** Today in UTC (the sweep's clock). */
create function pg_temp.today() returns date
language sql stable as $$
  select (now() at time zone 'UTC')::date;
$$;

/** A show as the provider lists it (fictional), `days` from today. */
create function pg_temp.show(show_id text, days integer) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', show_id, 'date', to_char(pg_temp.today() + days, 'YYYY-MM-DD'), 'time', '20:00',
    'timezone', 'Europe/Berlin', 'city', 'Kiel', 'venue', 'Bühne Lichtung', 'country', 'DE',
    'url', 'https://www.ticketmaster.de/event/' || show_id, 'status', 'onsale');
$$;

/** An events block that names a Ticketmaster artist. */
create function pg_temp.events_block(block_id text, artist text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', block_id, 'type', 'events', 'items', '[]'::jsonb,
    'feed', jsonb_build_object('provider', 'ticketmaster', 'id', artist, 'name', 'Artist ' || artist));
$$;

/** Connects an artist with these shows as POST /api/event-feeds does (as the service role); `total` is what the provider counts (default: the shows). */
create function pg_temp.connect(handle text, artist text, shows jsonb, total integer default null) returns jsonb
language sql as $$
  select public.event_feed_connect(account => pg_temp.uid(handle), feed_provider => 'ticketmaster', feed_id => artist,
    feed_name => 'Artist ' || artist, feed_items => shows, feed_hash => md5(shows::text) || md5(shows::text),
    feed_total => coalesce(total, jsonb_array_length(shows)), max_feeds => 5, interval_hours => 6, recent_minutes => 60);
$$;

/** The feed's id (read as postgres or the service role). */
create function pg_temp.feed_id(handle text, artist text) returns uuid
language sql stable as $$
  select f.id from public.event_feeds f where f.profile_id = pg_temp.uid(handle) and f.provider = 'ticketmaster' and f.external_id = artist;
$$;

/**
 * Leases the feed as the job would and stores this read under the claim (as the service role): the store's answer.
 * `total` is what the provider counts (default: the shows).
 */
create function pg_temp.store(handle text, artist text, shows jsonb, hash_letter text, total integer default null) returns boolean
language plpgsql as $$
declare
  leased_id uuid;
  leased_claim uuid;
begin
  update public.event_feeds f set claim = gen_random_uuid(), claimed_until = now() + interval '5 minutes'
    where f.profile_id = pg_temp.uid(handle) and f.provider = 'ticketmaster' and f.external_id = artist
    returning f.id, f.claim into leased_id, leased_claim;
  return public.event_feed_store(leased_id, leased_claim, shows, repeat(hash_letter, 64), coalesce(total, jsonb_array_length(shows)), 6);
end;
$$;

/** The feed's seen rows as `id:connect` or `id:new`, by id (read as postgres). */
create function pg_temp.seen(handle text, artist text) returns text[]
language sql stable as $$
  select coalesce(array_agg(s.show_id || case when s.at_connect then ':connect' else ':new' end order by s.show_id), '{}'::text[])
  from public.event_feed_seen s
  where s.feed_id = pg_temp.feed_id(handle, artist);
$$;

/** The feed's ids recorded as new (not at connect), by id (read as postgres). */
create function pg_temp.new_ids(handle text, artist text) returns text[]
language sql stable as $$
  select coalesce(array_agg(s.show_id order by s.show_id), '{}'::text[])
  from public.event_feed_seen s
  where s.feed_id = pg_temp.feed_id(handle, artist) and not s.at_connect;
$$;

/** A long tour: shows `prefix`<n> on days `first_day` to `last_day` from today, in date order. */
create function pg_temp.tour(prefix text, first_day integer, last_day integer) returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(pg_temp.show(prefix || n, n) order by n), '[]'::jsonb) from generate_series(first_day, last_day) as g (n);
$$;

/** One seen row (read as postgres). */
create function pg_temp.seen_row(handle text, artist text, show text) returns public.event_feed_seen
language sql stable as $$
  select * from public.event_feed_seen s where s.feed_id = pg_temp.feed_id(handle, artist) and s.show_id = show;
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Ana names artist K1 on her page and Ben names K9; Tess owns the team (customers.view); Eddie is an editor (no
-- customers.view).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('ana'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana-seen@example.com', '{"username":"ana-seen","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('ben'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben-seen@example.com', '{"username":"ben-seen","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('tess'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tess-seen@example.com', '{"username":"tess-seen","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('eddie'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eddie-seen@example.com', '{"username":"eddie-seen","locale":"ar"}', '{}', now(), now(), now());
insert into public.team_members (user_id, role) values (pg_temp.uid('tess'), 'owner'), (pg_temp.uid('eddie'), 'editor');
insert into public.sites (profile_id, onboarded, theme, page) values
  (pg_temp.uid('ana'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Ana'),
    'blocks', jsonb_build_array(pg_temp.events_block('tour', 'K1')))),
  (pg_temp.uid('ben'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Ben'),
    'blocks', jsonb_build_array(pg_temp.events_block('dates', 'K9'))));

-- ── 1. The table ────────────────────────────────────────────────────────────────────────────
select has_table('public', 'event_feed_seen', 'when each show was first read has a table');
select columns_are('public', 'event_feed_seen', array['feed_id', 'show_id', 'show_date', 'first_seen_at', 'at_connect'],
  'a row is a feed, a show''s id and date, when it was first read and whether at the connect: nothing else');
select col_is_pk('public', 'event_feed_seen', array['feed_id', 'show_id'], 'one row per feed and show');
select fk_ok('public', 'event_feed_seen', 'feed_id', 'public', 'event_feeds', 'id', 'every row belongs to a feed');
select ok((select confdeltype = 'c' from pg_constraint where conrelid = 'public.event_feed_seen'::regclass and contype = 'f'),
  'and goes with it');
select ok((select relrowsecurity from pg_class where oid = 'public.event_feed_seen'::regclass), 'the rows have row-level security');
select has_index('public', 'event_feed_seen', 'event_feed_seen_date', 'show_date', 'the sweep finds ended shows through an index');
select policies_are('public', 'event_feed_seen',
  array['owners read the shows their feeds have seen', 'team reads the shows feeds have seen'], 'two read policies, no write policy');
-- Ana also connects K0 (not on her page) without shows.
select is(pg_temp.connect('ana', 'K0', '[]'::jsonb) ->> 'id', 'K0', 'a connect without shows');
select is(pg_temp.seen('ana', 'K0'), '{}'::text[], 'records none');
select set_config('test.k0', pg_temp.feed_id('ana', 'K0')::text, true);
select throws_ok(format($$ insert into public.event_feed_seen (feed_id, show_id, show_date) values (%L, 'not an id!', '2027-01-01') $$, current_setting('test.k0')),
  '23514', null, 'a show id outside [A-Za-z0-9_-]{1,64} is refused (EVENT_FEED_ID)');
select throws_ok(format($$ insert into public.event_feed_seen (feed_id, show_id, show_date) values (%L, 'ok-id', 'soon') $$, current_setting('test.k0')),
  '23514', null, 'a date that is not YYYY-MM-DD is refused');
select lives_ok(format($$ insert into public.event_feed_seen (feed_id, show_id, show_date) values (%L, 'k0-1', %L) $$, current_setting('test.k0'),
  to_char(pg_temp.today() + 5, 'YYYY-MM-DD')), 'a row of a show, as our server writes it');
select ok((select not at_connect and first_seen_at = now() from pg_temp.seen_row('ana', 'K0', 'k0-1')), 'not at connect, first seen now, by default');

-- ── 2. A connect: the tour as it stands is never new ────────────────────────────────────────
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.connect('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s2', 20))) ->> 'id', 'K1',
  'a connect answers as before');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect'], 'its shows are recorded as seen at the connect');
select ok((select first_seen_at = now() and show_date = to_char(pg_temp.today() + 10, 'YYYY-MM-DD') from pg_temp.seen_row('ana', 'K1', 's1')),
  'first seen now, with the show''s date');

-- ── 3. A stored read: only ids the feed never listed are new ────────────────────────────────
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s2', 20), pg_temp.show('s3', 30)), 'b'), true,
  'a read with one more show is a change');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new'], 'the new id is recorded, not at the connect; the others stay as they were');
select ok((select first_seen_at = now() from pg_temp.seen_row('ana', 'K1', 's3')), 'first seen now');

-- An id seen before keeps its row when it is listed again; only its date follows the provider's (a moved show).
update public.event_feed_seen set first_seen_at = now() - interval '3 days' where feed_id = pg_temp.feed_id('ana', 'K1') and show_id = 's3';
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s2', 20), pg_temp.show('s3', 31)), 'c'), true,
  'a moved show is a change');
reset role;
select ok((select first_seen_at = now() - interval '3 days' and not at_connect and show_date = to_char(pg_temp.today() + 31, 'YYYY-MM-DD')
           from pg_temp.seen_row('ana', 'K1', 's3')),
  'a re-listed id keeps when it was first seen and that it was new; its date moved with the show');
select ok((select at_connect and first_seen_at = now() from pg_temp.seen_row('ana', 'K1', 's1')), 'a show seen at the connect stays so');

-- An unchanged read (the same hash) is the cheap path it was: it writes no row, not even one that is missing.
delete from public.event_feed_seen where feed_id = pg_temp.feed_id('ana', 'K1') and show_id = 's3';
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s2', 20), pg_temp.show('s3', 31)), 'c'), false,
  'the same shows again are no change');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect'], 'and record nothing');
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s2', 20), pg_temp.show('s3', 31)), 'd'), true,
  'a changed hash records again');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new'], 'the listed id that had no row');

-- An empty read (a spent share, a failed lookup) forgets nothing, so the next full read makes no old id new.
update public.event_feed_seen set first_seen_at = now() - interval '10 days' where feed_id = pg_temp.feed_id('ana', 'K1') and show_id = 's3';
set local role service_role;
select is(pg_temp.store('ana', 'K1', '[]'::jsonb, 'e'), true, 'an empty read is a change');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new'], 'and forgets no row');
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s2', 20), pg_temp.show('s3', 31), pg_temp.show('s4', 40)), 'f'), true,
  'the full list again is a change');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new', 's4:new'], 'only the id never listed before is new');
select ok((select first_seen_at = now() - interval '10 days' from pg_temp.seen_row('ana', 'K1', 's3'))
          and (select at_connect from pg_temp.seen_row('ana', 'K1', 's1')),
  'the old ids keep when they were first seen and how');

-- A lost claim writes nothing at all.
set local role service_role;
select is(public.event_feed_store(pg_temp.feed_id('ana', 'K1'), gen_random_uuid(), jsonb_build_array(pg_temp.show('s5', 50)), repeat('9', 64), 1, 6), null,
  'a lost claim stores nothing');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new', 's4:new'], 'and records nothing');

-- Rows the store cannot use are skipped, and an id twice in one read is one row (no "affect row a second time").
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), jsonb_build_object('id', 'bad id', 'date', '2027-01-01'),
    jsonb_build_object('id', 's6', 'date', 'soon'), pg_temp.show('s7', 45), pg_temp.show('s7', 46), '"text"'::jsonb), 'a'), true,
  'a read with odd entries still stores');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new', 's4:new', 's7:new'], 'one row for s7, none for the odd entries');

-- ── 4. A reconnect: what was seen stays as it was ───────────────────────────────────────────
update public.event_feeds set connected_at = now() - interval '2 hours' where id = pg_temp.feed_id('ana', 'K1');
set local role service_role;
select is(pg_temp.connect('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s4', 40), pg_temp.show('s8', 60))) ->> 'status', 'ok',
  'a reconnect answers as before');
reset role;
select is(pg_temp.seen('ana', 'K1'), array['s1:connect', 's2:connect', 's3:new', 's4:new', 's7:new', 's8:connect'],
  'a show already seen keeps its row (s4 stays new); one never seen is seen at the connect');

-- Ben's feed has its own rows, even for the same show id.
set local role service_role;
select pg_temp.connect('ben', 'K9', jsonb_build_array(pg_temp.show('s1', 10)));
select is(pg_temp.store('ben', 'K9', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('b2', 15)), 'b'), true, 'Ben''s read is a change');
reset role;
select is(pg_temp.seen('ben', 'K9'), array['b2:new', 's1:connect'], 'Ben''s rows are his feed''s');

-- ── 5. Who reads and who writes ─────────────────────────────────────────────────────────────
select set_config('test.all_seen', (select count(*)::text from public.event_feed_seen), true);
select set_config('test.ana_seen', (select count(*)::text from public.event_feed_seen s join public.event_feeds f on f.id = s.feed_id
  where f.profile_id = pg_temp.uid('ana')), true);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select show_id from public.event_feed_seen $$, '42501', null, 'a visitor reads no row');
select throws_ok($$ insert into public.event_feed_seen (feed_id, show_id, show_date) values (gen_random_uuid(), 'x1', '2027-01-01') $$,
  '42501', null, 'and writes none');
reset role;

select pg_temp.act_as('ana');
set local role authenticated;
select is((select count(*)::text from public.event_feed_seen), current_setting('test.ana_seen'), 'an owner reads her feeds'' rows');
select is((select array_agg(distinct show_id order by show_id) from public.event_feed_seen where show_id like 'b%'), null,
  'and none of another account''s');
select is((select array_agg(show_id order by show_id) from public.event_feed_seen where not at_connect and first_seen_at >= now() - interval '7 days'),
  array['k0-1', 's4', 's7'], 'her shows first seen in the last week and not at a connect, as the dashboard asks (s3 is older)');
select lives_ok($$ select feed_id, show_id, show_date, first_seen_at, at_connect from public.event_feed_seen $$, 'every column is hers to read');
select throws_ok(format($$ insert into public.event_feed_seen (feed_id, show_id, show_date) values (%L, 'made-up', '2027-01-01') $$, current_setting('test.k0')),
  '42501', null, 'an owner cannot mark a show of her own as new');
select throws_ok($$ update public.event_feed_seen set at_connect = false $$, '42501', null, 'nor change a row');
select throws_ok($$ delete from public.event_feed_seen $$, '42501', null, 'nor delete one');
select pg_temp.act_as('ben');
select is((select array_agg(show_id order by show_id) from public.event_feed_seen), array['b2', 's1'], 'another owner reads only his own');
select pg_temp.act_as('tess');
select is((select count(*)::text from public.event_feed_seen), current_setting('test.all_seen'), 'the team with customers.view reads every row');
select throws_ok($$ delete from public.event_feed_seen $$, '42501', null, 'and writes none either');
select pg_temp.act_as('eddie');
select is((select count(*)::int from public.event_feed_seen), 0, 'an editor without customers.view reads none');
reset role;

-- The replaced functions keep their contract: security definer, an empty search path, our server only.
select is(
  (select count(*)::int from pg_proc p
   where p.oid in ('public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text)'::regprocedure,
                   'public.event_feed_store(uuid, uuid, jsonb, text, integer, integer)'::regprocedure,
                   'public.event_feeds_sweep()'::regprocedure)
     and p.prosecdef and p.proconfig = array['search_path=""']),
  3, 'the three replaced functions are still security definer with an empty search path');
select is(
  (select count(*)::int from unnest(array[
      'public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text)',
      'public.event_feed_store(uuid, uuid, jsonb, text, integer, integer)', 'public.event_feeds_sweep()']) as f (signature)
   cross join unnest(array['anon', 'authenticated']) as r (rolname)
   where has_function_privilege(r.rolname, f.signature, 'execute')),
  0, 'visitors and accounts still call none of them');
select is(
  (select count(*)::int from unnest(array[
      'public.event_feed_connect(uuid, text, text, text, jsonb, text, integer, integer, integer, integer, text)',
      'public.event_feed_store(uuid, uuid, jsonb, text, integer, integer)', 'public.event_feeds_sweep()']) as f (signature)
   where has_function_privilege('service_role', f.signature, 'execute')),
  3, 'our server calls all three');

-- ── 6. A list cut at the provider's page of 100 (MAX_EVENT_DATES) ──────────────────────────
-- Ana connects K2, an artist with 150 upcoming shows: each read holds the next 100. As the earliest end, the list moves
-- forward and a show on sale all along enters at its end: it is never new. A show added within the list's dates is.
set local role service_role;
select is(pg_temp.connect('ana', 'K2', pg_temp.tour('c', 1, 100), 150) ->> 'total', '150', 'a connect of a cut list (100 of 150)');
select is(pg_temp.store('ana', 'K2', pg_temp.tour('c', 2, 101), 'b', 150), true, 'the list moved forward by one show');
reset role;
select is(pg_temp.new_ids('ana', 'K2'), '{}'::text[], 'the show that entered at its end is not new: the provider may have listed it beyond the cut');
select ok((select at_connect and first_seen_at = now() and show_date = to_char(pg_temp.today() + 101, 'YYYY-MM-DD')
           from pg_temp.seen_row('ana', 'K2', 'c101')),
  'it has a row, first seen now and never new');

set local role service_role;
select is(pg_temp.store('ana', 'K2', pg_temp.tour('c', 3, 101) || jsonb_build_array(pg_temp.show('mid', 50)), 'c', 151), true,
  'a show added in the middle of a cut list');
reset role;
select is(pg_temp.new_ids('ana', 'K2'), array['mid'], 'is new');

-- The previous list ends on day 101: a show from day 99 on may have been beyond the cut (a day's shows split at it, a
-- venue's day a day off the provider's order); one on day 98 lies within the list.
set local role service_role;
select is(pg_temp.store('ana', 'K2', pg_temp.tour('c', 5, 101) || jsonb_build_array(pg_temp.show('mid', 50), pg_temp.show('d98', 98), pg_temp.show('d99', 99)), 'd', 153), true,
  'two shows added near the end of a cut list');
reset role;
select is(pg_temp.new_ids('ana', 'K2'), array['d98', 'mid'], 'the one two days before the list''s last date is never new, the one before it is new');

-- An empty read between (total 0): the rows remember where the list ended, and this read's total says it is cut.
set local role service_role;
select is(pg_temp.store('ana', 'K2', '[]'::jsonb, 'e', 0), true, 'an empty read');
select is(pg_temp.store('ana', 'K2', pg_temp.tour('c', 6, 102) || jsonb_build_array(pg_temp.show('mid', 50), pg_temp.show('d98', 98), pg_temp.show('d99', 99)), 'f', 153), true,
  'then the cut list again, a day on');
reset role;
select is(pg_temp.new_ids('ana', 'K2'), array['d98', 'mid'], 'the show that entered at its end is not new either');
select ok((select at_connect from pg_temp.seen_row('ana', 'K2', 'c102')), 'it is recorded as never new');

-- A whole list (the provider counts no more than it holds): a show after its end is new, as for any artist.
set local role service_role;
select is(pg_temp.store('ana', 'K2', pg_temp.tour('c', 50, 101), '1', 52), true, 'the tour now fits one page (52 of 52)');
select is(pg_temp.store('ana', 'K2', pg_temp.tour('c', 50, 101) || jsonb_build_array(pg_temp.show('late', 120)), '2', 53), true,
  'and gains a show after its end');
reset role;
select is(pg_temp.new_ids('ana', 'K2'), array['d98', 'late', 'mid'], 'that show is new');

-- ── 7. The nightly sweep ────────────────────────────────────────────────────────────────────
-- Ana's stored list holds a show that is over: the sweep trims it and clears the hash, and the next read of the same
-- upcoming shows is a change that makes nothing new.
update public.event_feeds set items = jsonb_build_array(pg_temp.show('gone', -2), pg_temp.show('s1', 10), pg_temp.show('s4', 40), pg_temp.show('s8', 60)),
    items_hash = repeat('7', 64)
  where id = pg_temp.feed_id('ana', 'K1');
insert into public.event_feed_seen (feed_id, show_id, show_date, at_connect) values
  (pg_temp.feed_id('ana', 'K1'), 'gone', to_char(pg_temp.today() - 2, 'YYYY-MM-DD'), false),
  (pg_temp.feed_id('ana', 'K1'), 'yday', to_char(pg_temp.today() - 1, 'YYYY-MM-DD'), false),
  (pg_temp.feed_id('ana', 'K1'), 'today', to_char(pg_temp.today(), 'YYYY-MM-DD'), true);
set local role service_role;
select is(public.event_feeds_sweep(), 0, 'the sweep answers the feeds it deleted, as before (none here)');
reset role;
select ok(pg_temp.seen_row('ana', 'K1', 'gone') is null, 'a row of a show dated before yesterday (UTC) goes, with its show');
select ok(pg_temp.seen_row('ana', 'K1', 'yday') is not null and pg_temp.seen_row('ana', 'K1', 'today') is not null,
  'yesterday''s and today''s stay, as their shows do');
select is((select items_hash from public.event_feeds where id = pg_temp.feed_id('ana', 'K1')), null, 'the trimmed feed''s hash is cleared');
select set_config('test.before_sweep_read', array_to_string(pg_temp.seen('ana', 'K1'), ','), true);
set local role service_role;
select is(pg_temp.store('ana', 'K1', jsonb_build_array(pg_temp.show('s1', 10), pg_temp.show('s4', 40), pg_temp.show('s8', 60)), 'c'), true,
  'the next read of the same shows counts as a change');
reset role;
select is(array_to_string(pg_temp.seen('ana', 'K1'), ','), current_setting('test.before_sweep_read'), 'and makes no show new');

-- Deleting a feed (the sweep's orphans, a disconnect) and deleting an account delete their rows.
select ok(pg_temp.seen_row('ana', 'K0', 'k0-1') is not null, 'K0 has a row');
delete from public.event_feeds where id = current_setting('test.k0')::uuid;
select is((select count(*)::int from public.event_feed_seen where feed_id = current_setting('test.k0')::uuid), 0, 'a deleted feed takes its rows');
select ok((select count(*) from public.event_feed_seen s join public.event_feeds f on f.id = s.feed_id where f.profile_id = pg_temp.uid('ben')) > 0,
  'Ben has rows');
delete from auth.users where id = pg_temp.uid('ben');
select is((select count(*)::int from public.event_feed_seen s where not exists (select 1 from public.event_feeds f where f.id = s.feed_id)), 0,
  'deleting an account deletes its feeds and their rows');
select is(pg_temp.seen('ben', 'K9'), '{}'::text[], 'none of Ben''s rows is left');

select * from finish();
rollback;
