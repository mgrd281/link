-- Past events (20261203100000_past_events.sql, ADR 0097): a show has ended 36 hours after its day's UTC midnight
-- (the end of that day in UTC−12); the daily refresh lists the pages whose public view changed in a window without a
-- save, 1000 names at a time, and only our server may ask. public_page() is unchanged: the app trims ended shows.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── 1. When a show's day has ended everywhere ───────────────────────────────────────────────
select is(public.event_day_end('2026-12-05'), '2026-12-06 12:00:00+00'::timestamptz,
  'a show on 5 December has ended at 12:00 UTC on the 6th (the end of the 5th in UTC−12)');
select is(public.event_day_end('2028-02-29'), '2028-03-01 12:00:00+00'::timestamptz, 'a leap day is a real day');
select is(public.event_day_end('2026-12-31'), '2027-01-01 12:00:00+00'::timestamptz, 'and the last day of a year ends in the next');
set local timezone = 'Pacific/Kiritimati';
set local datestyle = 'SQL, DMY';
select is(public.event_day_end('2026-12-05'), '2026-12-06 12:00:00+00'::timestamptz,
  'the same instant whatever the session''s time zone and date style');
reset datestyle;
reset timezone;

select lives_ok($$ select public.event_day_end('2027-02-30') $$, '30 February does not throw');
select is(public.event_day_end('2027-02-30'), null, 'and is no day');
select lives_ok($$ select public.event_day_end('x') $$, 'a word does not throw');
select is(public.event_day_end('x'), null, 'and is no day');
select lives_ok($$ select public.event_day_end(null) $$, 'a missing date does not throw');
select is(public.event_day_end(null), null, 'and is no day');
select is(public.event_day_end(''), null, 'neither is an empty date');
select is(public.event_day_end('2027-5-1'), null, 'nor one without its leading zeros');
select is(public.event_day_end('2026-13-01'), null, 'nor a 13th month');
select is(public.event_day_end('0000-01-01'), null, 'nor a year zero');
select is(public.event_day_end(' 2026-12-05'), null, 'nor a date with a space in front');

select is((select provolatile::text from pg_proc where oid = 'public.event_day_end(text)'::regprocedure), 's',
  'event_day_end is stable, not immutable (never use it in an index)');
select is((select provolatile::text from pg_proc where oid = 'public.block_turns_between(jsonb, timestamptz, timestamptz)'::regprocedure), 's',
  'block_turns_between is stable');
select is((select provolatile::text from pg_proc where oid = 'public.pages_due_refresh(timestamptz, timestamptz, text)'::regprocedure), 's',
  'pages_due_refresh is stable');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname in ('event_day_end', 'block_turns_between', 'pages_due_refresh')
     and p.prosecdef),
  array['pages_due_refresh'], 'only the function our server calls runs as its owner');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname in ('event_day_end', 'block_turns_between', 'pages_due_refresh')
     and p.proconfig = array['search_path=""']),
  3, 'all three run with an empty search_path');

-- ── 2. Whether a block changes by itself in a window ────────────────────────────────────────
-- One show on 5 December: it ends at 2026-12-06 12:00 UTC.
create temporary table blocks (name text primary key, block jsonb) on commit drop;
insert into blocks values
  ('show', '{"id":"tour","type":"events","items":[{"date":"2026-12-20","city":"Leipzig"},{"date":"2026-12-05","city":"Berlin"}]}'),
  ('gallery', '{"id":"g","type":"gallery","items":[{"date":"2026-12-05"}]}'),
  ('from', '{"id":"drop","type":"link","schedule":{"from":"2026-12-06T09:00:00.000Z"}}'),
  ('until', '{"id":"sale","type":"link","schedule":{"until":"2026-12-06T18:00:00.000Z"}}'),
  ('outside', '{"id":"later","type":"link","schedule":{"from":"2026-12-01T00:00:00.000Z","until":"2026-12-24T00:00:00.000Z"}}'),
  ('bad schedule', '{"id":"bad","type":"link","schedule":{"from":"not a date","until":{"day":6}}}'),
  ('bad items', '{"id":"bad","type":"events","items":"Berlin on the 5th"}'),
  ('bad shows', '{"id":"bad","type":"events","items":[17, "2026-12-05", {"date":"2027-02-30"}, {"date":null}, {"date":5}, {"city":"Berlin"}]}');

select is(public.block_turns_between((select block from blocks where name = 'show'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), true,
  'a show that ends inside the window changes the page');
select is(public.block_turns_between((select block from blocks where name = 'show'), '2026-12-07 00:00+00', '2026-12-08 00:00+00'), false,
  'a window after it ended does not');
select is(public.block_turns_between((select block from blocks where name = 'show'), '2026-12-05 00:00+00', '2026-12-06 00:00+00'), false,
  'nor does a window before it ends');
select is(public.block_turns_between((select block from blocks where name = 'show'), '2026-12-06 12:00+00', '2026-12-06 13:00+00'), true,
  'the window includes its start');
select is(public.block_turns_between((select block from blocks where name = 'show'), '2026-12-06 11:00+00', '2026-12-06 12:00+00'), false,
  'and leaves out its end');
select is(public.block_turns_between((select block from blocks where name = 'gallery'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false,
  'only events blocks have shows');
select is(public.block_turns_between((select block from blocks where name = 'from'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), true,
  'a schedule that starts inside the window changes the page');
select is(public.block_turns_between((select block from blocks where name = 'until'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), true,
  'so does one that ends inside it');
select is(public.block_turns_between((select block from blocks where name = 'outside'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false,
  'a schedule that starts and ends outside the window does not');
select lives_ok($$ select public.block_turns_between((select block from blocks where name = 'bad schedule'), '2026-12-06 00:00+00', '2026-12-07 00:00+00') $$,
  'a schedule that is not a date does not throw');
select is(public.block_turns_between((select block from blocks where name = 'bad schedule'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false,
  'and counts as no change');
select lives_ok($$ select public.block_turns_between((select block from blocks where name = 'bad items'), '2026-12-06 00:00+00', '2026-12-07 00:00+00') $$,
  'shows that are not a list do not throw');
select is(public.block_turns_between((select block from blocks where name = 'bad items'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false,
  'and count as no change');
select lives_ok($$ select public.block_turns_between((select block from blocks where name = 'bad shows'), '2026-12-06 00:00+00', '2026-12-07 00:00+00') $$,
  'shows that are not objects or carry no real day do not throw');
select is(public.block_turns_between((select block from blocks where name = 'bad shows'), '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false,
  'and count as no change');
select is(public.block_turns_between('[{"type":"events","items":[{"date":"2026-12-05"}]}]'::jsonb, '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false,
  'a block that is not an object is no change');
select is(public.block_turns_between('"events"'::jsonb, '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false, 'nor is a string');
select is(public.block_turns_between('null'::jsonb, '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false, 'nor a JSON null');
select is(public.block_turns_between(null, '2026-12-06 00:00+00', '2026-12-07 00:00+00'), false, 'nor a missing block');

-- ── 3. The pages the daily refresh drops from the cache ─────────────────────────────────────
-- The window of a run at 2026-12-07 00:00 UTC: the 26 hours before it. Inside it Anna's show of 5 December ends
-- (2026-12-06 12:00 UTC) and Zora's sale ends (2026-12-06 08:00 UTC). Bert's page holds every kind of broken block
-- and one show of 5 December. Lena's shows end long before and long after; Sam is suspended and Quinn is still in
-- the welcome flow, both with a show of 5 December; Cleo's blocks are not a list.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  ('a9700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zora@example.com', '{"username":"zora","locale":"de"}', '{}', now(), now(), now()),
  ('a9700000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'anna@example.com', '{"username":"anna","locale":"de"}', '{}', now(), now(), now()),
  ('a9700000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bert@example.com', '{"username":"bert","locale":"en"}', '{}', now(), now(), now()),
  ('a9700000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lena@example.com', '{"username":"lena","locale":"ar"}', '{}', now(), now(), now()),
  ('a9700000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sam@example.com', '{"username":"sam-past","locale":"de"}', '{}', now(), now(), now()),
  ('a9700000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'quinn@example.com', '{"username":"quinn-past","locale":"en"}', '{}', now(), now(), now()),
  ('a9700000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cleo@example.com', '{"username":"cleo","locale":"de"}', '{}', now(), now(), now());

-- Anna's tour: one show that ended long ago, one that ends inside the window, one still to come.
create temporary table stored (name text primary key, blocks jsonb not null) on commit drop;
insert into stored values ('anna', '[
  {"id":"tour-head","type":"header","title":"Tour"},
  {"id":"tour","type":"events","items":[
    {"date":"2025-11-01","city":"Hamburg","venue":"Docks","url":"https://tickets.example/hh","status":"soldout"},
    {"date":"2026-12-05","city":"Berlin","venue":"Astra","url":"https://tickets.example/b","status":"few"},
    {"date":"2027-03-10","city":"Wien","venue":"Arena","url":"https://tickets.example/w","status":"onsale"}]},
  {"id":"shop","type":"link","title":"Shop","url":"https://shop.example"}]');
grant select on stored to anon, authenticated;

insert into public.sites (profile_id, onboarded, theme, page) values
  ('a9700000-0000-4000-8000-000000000001', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Zora'),
    'blocks', '[{"id":"sale","type":"link","title":"Sale","url":"https://shop.example","schedule":{"until":"2026-12-06T08:00:00.000Z"}}]'::jsonb)),
  ('a9700000-0000-4000-8000-000000000002', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Anna'),
    'blocks', (select blocks from stored where name = 'anna'))),
  ('a9700000-0000-4000-8000-000000000003', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Bert'),
    'blocks', '["not a block", [1, 2], null, {"type":"events","items":"soon"},
      {"type":"events","items":[17, {"date":"2027-02-30"}, {"date":null}, {"date":"x"}]},
      {"type":"link","schedule":{"from":"not a date","until":{"day":6}}},
      {"id":"tour","type":"events","items":[{"date":"2026-12-05","city":"Köln"}]}]'::jsonb)),
  ('a9700000-0000-4000-8000-000000000004', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Lena'),
    'blocks', '[{"id":"tour","type":"events","items":[{"date":"2025-11-01"},{"date":"2026-12-20"}]},
      {"id":"drop","type":"link","schedule":{"from":"2027-01-01T00:00:00.000Z"}}]'::jsonb)),
  ('a9700000-0000-4000-8000-000000000005', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Sam'),
    'blocks', '[{"id":"tour","type":"events","items":[{"date":"2026-12-05"}]}]'::jsonb)),
  ('a9700000-0000-4000-8000-000000000006', false, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Quinn'),
    'blocks', '[{"id":"tour","type":"events","items":[{"date":"2026-12-05"}]}]'::jsonb)),
  ('a9700000-0000-4000-8000-000000000007', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Cleo'),
    'blocks', '{"tour":{"type":"events","items":[{"date":"2026-12-05"}]}}'::jsonb));
update public.profiles set status = 'suspended' where id = 'a9700000-0000-4000-8000-000000000005';

select lives_ok($$ select * from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00') $$,
  'a page with broken blocks does not break the job');
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00')),
  array['anna', 'bert', 'zora'],
  'a show that ended or a schedule that turned in the window lists the page, in name order (a broken block does not hide a due one)');
select ok('lena' <> all(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00'))),
  'a page whose shows end before or after the window is not listed');
select ok('sam-past' <> all(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00'))),
  'nor is a suspended account');
select ok('quinn-past' <> all(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00'))),
  'nor one still in the welcome flow');
select ok('cleo' <> all(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00'))),
  'nor a page whose blocks are not a list');
select is(array(select username from public.pages_due_refresh('2026-12-07 00:00+00', '2026-12-08 00:00+00')), array[]::text[],
  'a window in which nothing turns lists nothing');

select is(array(select username from public.pages_due_refresh('2026-12-07 00:00+00', '2026-12-05 22:00+00')), array[]::text[],
  'a window that ends before it starts lists nothing');
select is(array(select username from public.pages_due_refresh('2026-12-06 12:00+00', '2026-12-06 12:00+00')), array[]::text[],
  'nor does an empty one');
select is(array(select username from public.pages_due_refresh('2026-11-29 23:59:59+00', '2026-12-07 00:00+00')), array[]::text[],
  'nor one over 7 days');
select is(array(select username from public.pages_due_refresh('2026-11-30 00:00+00', '2026-12-07 00:00+00')),
  array['anna', 'bert', 'zora'], 'exactly 7 days is allowed');

select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => 'm')),
  array['zora'], 'the cursor: after "m" only the names that come later');
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => 'anna')),
  array['bert', 'zora'], 'the name given is the last one of the previous page, so it is not listed again');
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => 'zora')),
  array[]::text[], 'after the last name nothing is left');
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => '')),
  array['anna', 'bert', 'zora'], 'an empty cursor starts at the beginning');
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => null)),
  array['anna', 'bert', 'zora'], 'and so does a missing one');

-- ── 4. Only our server may ask ──────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.event_day_end(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.event_day_end(text)', 'execute')
    and not has_function_privilege('anon', 'public.block_turns_between(jsonb, timestamptz, timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.block_turns_between(jsonb, timestamptz, timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.pages_due_refresh(timestamptz, timestamptz, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.pages_due_refresh(timestamptz, timestamptz, text)', 'execute'),
  'neither visitors nor signed-in accounts hold execute on any of the three');
select ok(has_function_privilege('service_role', 'public.pages_due_refresh(timestamptz, timestamptz, text)', 'execute'),
  'our server does on the refresh list');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.event_day_end('2026-12-05') $$, '42501', null, 'visitors cannot call event_day_end');
select throws_ok($$ select public.block_turns_between('{}'::jsonb, now() - interval '1 day', now()) $$, '42501', null,
  'nor block_turns_between');
select throws_ok($$ select * from public.pages_due_refresh(now() - interval '26 hours', now()) $$, '42501', null,
  'nor pages_due_refresh (it would list names)');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a9700000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.event_day_end('2026-12-05') $$, '42501', null, 'a signed-in creator cannot call event_day_end');
select throws_ok($$ select public.block_turns_between('{}'::jsonb, now() - interval '1 day', now()) $$, '42501', null,
  'nor block_turns_between');
select throws_ok($$ select * from public.pages_due_refresh(now() - interval '26 hours', now()) $$, '42501', null,
  'nor pages_due_refresh');
reset role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok($$ select * from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => '') $$,
  'our server runs pages_due_refresh');
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00', after => '')),
  array['anna', 'bert', 'zora'], 'and gets the same names');
reset role;

-- ── 5. public_page() is unchanged: ended shows are still there, the app trims them ──────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.public_page('anna') #> '{page,blocks}', (select blocks from stored where name = 'anna'),
  'visitors get the blocks as stored, the header and all three shows included');
select is(
  (select array_agg(s ->> 'date' order by n)
   from jsonb_array_elements(public.public_page('anna') #> '{page,blocks,1,items}') with ordinality as e (s, n)),
  array['2025-11-01', '2026-12-05', '2027-03-10'], 'the show that ended long ago is still in the answer');
-- Containment, not the exact key set: later features add keys to the answer (PLAN §4.2 rule 4).
select ok(
  (select array_agg(k) from jsonb_object_keys(public.public_page('anna')) k) @> array['legal', 'page', 'theme', 'updatedAt'],
  'the answer still carries legal, page, theme and updatedAt');
reset role;

select * from finish();
rollback;
