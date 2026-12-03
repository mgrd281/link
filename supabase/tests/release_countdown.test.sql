-- Release countdown (20261205100000_release_countdown.sql, ADR 0099): a music block's words change at the midnights in
-- Berlin from 99 days before its release date ("noch 99 Tage") to the day after it ("Jetzt erhältlich"), and the daily
-- refresh lists the pages whose published copy holds such a block. Only our server may ask.
-- Every case runs twice, with the session in UTC (Supabase's default) and in America/Los_Angeles: the answer must not
-- depend on the session's time zone (a generate_series over plain dates would count the session's midnights).
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** A music block released on `day` (anything, as stored; null leaves the date out). */
create function pg_temp.music(day jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', 'single', 'type', 'music', 'title', 'Nachtzug', 'artist', 'Mira', 'kind', 'single',
    'cover', jsonb_build_object('src', 'https://example.com/cover.jpg', 'alt', 'Cover'),
    'links', '[{"platform":"spotify","url":"https://open.spotify.com/track/1"}]'::jsonb)
    || case when day is null then '{}'::jsonb else jsonb_build_object('releaseDate', day) end;
$$;

/** Whether release_turns_between finds a day turn of a music block released on `day` in [since, until). */
create function pg_temp.turns(day text, since timestamptz, until timestamptz) returns boolean
language sql stable as $$
  select public.release_turns_between(pg_temp.music(to_jsonb(day)), since, until);
$$;

/** The session's time zone for the next statements of this transaction, and an assertion that it took. */
create function pg_temp.in_zone(zone text) returns text
language plpgsql as $$
begin
  perform set_config('timezone', zone, true);
  return is(current_setting('TimeZone'), zone, 'the session now runs in ' || zone);
end;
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
    where d.username in ('mira-rel', 'otto-rel', 'pia-rel')
    order by d.username);
  perform set_config('role', 'none', true);
  return names;
end;
$$;

-- ── 1. The function: stable, empty search_path, not run as its owner, closed to clients ─────
create function pg_temp.function_cases(zone text) returns setof text
language plpgsql as $$
begin
  return next pg_temp.in_zone(zone);
  return next ok(to_regprocedure('public.release_turns_between(jsonb, timestamptz, timestamptz)') is not null,
    'release_turns_between(block, since, until) exists (' || zone || ')');
  return next is(
    (select prorettype::regtype::text from pg_proc where oid = 'public.release_turns_between(jsonb, timestamptz, timestamptz)'::regprocedure),
    'boolean', 'and answers a boolean (' || zone || ')');
  return next is(
    (select provolatile::text from pg_proc where oid = 'public.release_turns_between(jsonb, timestamptz, timestamptz)'::regprocedure),
    's', 'it is stable, not immutable: it depends on the time zone database (' || zone || ')');
  return next is(
    (select proconfig from pg_proc where oid = 'public.release_turns_between(jsonb, timestamptz, timestamptz)'::regprocedure),
    array['search_path=""'], 'it runs with an empty search_path (' || zone || ')');
  return next is(
    (select prosecdef from pg_proc where oid = 'public.release_turns_between(jsonb, timestamptz, timestamptz)'::regprocedure),
    false, 'it does not run as its owner (' || zone || ')');
  -- block_turns_between was replaced: same shape and the same closed door as past-events left it.
  return next is(
    (select array[provolatile::text, prosecdef::text, array_to_string(proconfig, ',')] from pg_proc
     where oid = 'public.block_turns_between(jsonb, timestamptz, timestamptz)'::regprocedure),
    array['s', 'false', 'search_path=""'], 'the replaced block_turns_between is still stable, not definer, empty search_path (' || zone || ')');
  return next ok(not has_function_privilege('anon', 'public.release_turns_between(jsonb, timestamptz, timestamptz)', 'execute')
      and not has_function_privilege('authenticated', 'public.release_turns_between(jsonb, timestamptz, timestamptz)', 'execute')
      and not has_function_privilege('anon', 'public.block_turns_between(jsonb, timestamptz, timestamptz)', 'execute')
      and not has_function_privilege('authenticated', 'public.block_turns_between(jsonb, timestamptz, timestamptz)', 'execute'),
    'neither visitors nor signed-in accounts hold execute on release_turns_between or block_turns_between (' || zone || ')');

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  return next throws_ok($q$ select public.release_turns_between('{"type":"music","releaseDate":"2027-02-05"}', now() - interval '1 day', now()) $q$,
    '42501', null, 'visitors cannot call release_turns_between (' || zone || ')');
  perform set_config('role', 'none', true);

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"a9900000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  return next throws_ok($q$ select public.release_turns_between('{"type":"music","releaseDate":"2027-02-05"}', now() - interval '1 day', now()) $q$,
    '42501', null, 'nor can a signed-in creator (' || zone || ')');
  perform set_config('role', 'none', true);
end;
$$;

-- ── 2. When a release's words change ────────────────────────────────────────────────────────
-- Berlin's 2 February 2027 starts at 2027-02-01 23:00 UTC (CET). A release on 5 February is then 3 days away.
create function pg_temp.turn_cases(zone text) returns setof text
language plpgsql as $$
begin
  return next pg_temp.in_zone(zone);
  return next is(pg_temp.turns('2027-02-05', '2027-02-01 22:00+00', '2027-02-02 12:00+00'), true,
    'a Berlin midnight inside the window, 3 days before the release, is a turn (' || zone || ')');
  return next is(pg_temp.turns('2027-02-05', '2027-02-02 00:00+00', '2027-02-02 12:00+00'), false,
    'a window without a Berlin midnight is none, though it holds a UTC one at its start (' || zone || ')');
  return next is(pg_temp.turns('2027-02-05', '2027-02-01 23:00+00', '2027-02-01 23:30+00'), true,
    'the window includes its start (' || zone || ')');
  return next is(pg_temp.turns('2027-02-05', '2027-02-01 22:30+00', '2027-02-01 23:00+00'), false,
    'and leaves out its end (' || zone || ')');

  -- The edges, at the midnight 2027-02-01 23:00 UTC (Berlin's 2 February).
  return next is(pg_temp.turns('2027-05-12', '2027-02-01 22:30+00', '2027-02-01 23:30+00'), true,
    '99 days before: the count starts ("noch 99 Tage") (' || zone || ')');
  return next is(pg_temp.turns('2027-05-13', '2027-02-01 22:30+00', '2027-02-01 23:30+00'), false,
    '100 days before: only the date shows, before and after (' || zone || ')');
  return next is(pg_temp.turns('2027-02-01', '2027-02-01 22:30+00', '2027-02-01 23:30+00'), true,
    'the day after the release: "Out today" turns into "Out now" (' || zone || ')');
  return next is(pg_temp.turns('2027-01-31', '2027-02-01 22:30+00', '2027-02-01 23:30+00'), false,
    'two days after: "Out now" stays (' || zone || ')');
  return next is(pg_temp.turns('2027-02-02', '2027-02-01 22:30+00', '2027-02-01 23:30+00'), true,
    'release day itself: "Out tomorrow" turns into "Out today" (' || zone || ')');

  -- The 23:05 UTC run looks at the 26 hours before it: it catches the 100 → 99 turn, and the run a day earlier
  -- (101 → 100) finds nothing to change.
  return next is(pg_temp.turns('2027-05-12', '2027-01-31 21:05+00', '2027-02-01 23:05+00'), true,
    'the 23:05 UTC run catches the turn from 100 to 99 days (' || zone || ')');
  return next is(pg_temp.turns('2027-05-12', '2027-01-30 21:05+00', '2027-01-31 23:05+00'), false,
    'the run the day before (101 → 100 days) has nothing to drop (' || zone || ')');

  -- Daylight saving: Berlin never switches at midnight. 28 March 2027 starts at 23:00 UTC (CET), 29 March at 22:00 UTC
  -- (CEST); 25 October 2026 starts at 22:00 UTC (CEST), 26 October at 23:00 UTC (CET).
  return next is(pg_temp.turns('2027-03-30', '2027-03-27 22:30+00', '2027-03-27 23:30+00'), true,
    'the midnight before the spring switch is found at 23:00 UTC (' || zone || ')');
  return next is(pg_temp.turns('2027-03-30', '2027-03-27 21:30+00', '2027-03-27 22:30+00'), false,
    'and 22:00 UTC on 27 March is no Berlin midnight (' || zone || ')');
  return next is(pg_temp.turns('2027-03-30', '2027-03-28 21:30+00', '2027-03-28 22:30+00'), true,
    'the midnight after the spring switch is found at 22:00 UTC (' || zone || ')');
  return next is(pg_temp.turns('2026-10-27', '2026-10-24 21:30+00', '2026-10-24 22:30+00'), true,
    'the midnight before the autumn switch is found at 22:00 UTC (' || zone || ')');
  return next is(pg_temp.turns('2026-10-27', '2026-10-25 21:30+00', '2026-10-25 22:30+00'), false,
    'and 22:00 UTC on 25 October is no Berlin midnight (' || zone || ')');
  return next is(pg_temp.turns('2026-10-27', '2026-10-25 22:30+00', '2026-10-25 23:30+00'), true,
    'the midnight after the autumn switch is found at 23:00 UTC (' || zone || ')');

  -- block_turns_between asks release_turns_between first.
  return next is(public.block_turns_between(pg_temp.music('"2027-02-05"'), '2027-02-01 22:00+00', '2027-02-02 12:00+00'), true,
    'block_turns_between counts a release''s day turn (' || zone || ')');
  return next is(public.block_turns_between(pg_temp.music('"2027-02-05"'), '2027-02-02 00:00+00', '2027-02-02 12:00+00'), false,
    'and only that (' || zone || ')');
end;
$$;

-- ── 3. Anything else is no change: false, never null, never an error ────────────────────────
create function pg_temp.not_a_release_cases(zone text) returns setof text
language plpgsql as $$
declare
  probe record;
begin
  return next pg_temp.in_zone(zone);
  for probe in
    select * from (values
      ('30 February', pg_temp.music('"2027-02-30"')),
      ('a date in words', pg_temp.music('"Feb 5 2027"')),
      ('a date as a number', pg_temp.music('20270205')),
      ('a date without leading zeros', pg_temp.music('"2027-2-5"')),
      ('a date with a time', pg_temp.music('"2027-02-05T00:00:00Z"')),
      ('a date that is an object', pg_temp.music('{"day":5}')),
      ('a JSON null as the date', pg_temp.music('null')),
      ('no date', pg_temp.music(null)),
      ('a link block with a release date', pg_temp.music('"2027-02-05"') || '{"type":"link"}'),
      ('a block without a type', pg_temp.music('"2027-02-05"') - 'type'),
      ('a type that is not a string', pg_temp.music('"2027-02-05"') || '{"type":["music"]}'),
      ('a JSON array', jsonb_build_array(pg_temp.music('"2027-02-05"'))),
      ('a JSON string', '"music"'::jsonb),
      ('a JSON null', 'null'::jsonb),
      ('SQL null', null::jsonb)
    ) as p (name, block)
  loop
    return next lives_ok(
      format('select public.release_turns_between(%L::jsonb, %L, %L)', probe.block, '2027-02-01 22:00+00', '2027-02-02 12:00+00'),
      probe.name || ' does not throw (' || zone || ')');
    return next is(public.release_turns_between(probe.block, '2027-02-01 22:00+00', '2027-02-02 12:00+00'), false,
      probe.name || ' is no change: false, not null (' || zone || ')');
    return next is(public.block_turns_between(probe.block, '2027-02-01 22:00+00', '2027-02-02 12:00+00'), false,
      probe.name || ' is no change for block_turns_between either (' || zone || ')');
  end loop;
end;
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Mira (active, onboarded) and Otto (suspended) have the release of 5 February on their pages. Pia switches manual
-- publishing on first and adds the release to her working copy afterwards: visitors do not see it until she publishes.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  ('a9900000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mira@example.com', '{"username":"mira-rel","locale":"de"}', '{}', now(), now(), now()),
  ('a9900000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'otto@example.com', '{"username":"otto-rel","locale":"en"}', '{}', now(), now(), now()),
  ('a9900000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia@example.com', '{"username":"pia-rel","locale":"ar"}', '{}', now(), now(), now());
insert into public.sites (profile_id, onboarded, theme, page) values
  ('a9900000-0000-4000-8000-000000000001', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Mira'),
    'blocks', jsonb_build_array(pg_temp.music('"2027-02-05"')))),
  ('a9900000-0000-4000-8000-000000000002', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Otto'),
    'blocks', jsonb_build_array(pg_temp.music('"2027-02-05"')))),
  ('a9900000-0000-4000-8000-000000000003', true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Pia'),
    'blocks', '[{"id":"shop","type":"link","title":"Shop","url":"https://example.com/shop"}]'::jsonb));
update public.profiles set status = 'suspended' where id = 'a9900000-0000-4000-8000-000000000002';

-- ── 4. The pages the daily refresh drops from the cache ─────────────────────────────────────
create function pg_temp.refresh_cases(zone text) returns setof text
language plpgsql as $$
begin
  return next pg_temp.in_zone(zone);
  return next ok('mira-rel' = any (pg_temp.due('2027-02-01 22:00+00', '2027-02-02 12:00+00')),
    'our server is told to refresh an active page whose release counts down a day (' || zone || ')');
  return next ok(not 'otto-rel' = any (pg_temp.due('2027-02-01 22:00+00', '2027-02-02 12:00+00')),
    'but not a suspended account''s (' || zone || ')');
  return next is(pg_temp.due('2027-02-02 00:00+00', '2027-02-02 12:00+00'), array[]::text[],
    'a window without a Berlin midnight lists none of them (' || zone || ')');
end;
$$;

/** Drafts × release: Pia's release counts only once it is in her published copy. */
create function pg_temp.drafts_cases(zone text, published boolean) returns setof text
language plpgsql as $$
begin
  return next pg_temp.in_zone(zone);
  if published then
    return next ok('pia-rel' = any (pg_temp.due('2027-02-01 22:00+00', '2027-02-02 12:00+00')),
      'once Pia publishes the release, her page is due (' || zone || ')');
  else
    return next ok(not 'pia-rel' = any (pg_temp.due('2027-02-01 22:00+00', '2027-02-02 12:00+00')),
      'a release only in Pia''s working copy does not make her page due: visitors never saw it (' || zone || ')');
  end if;
end;
$$;

select * from pg_temp.function_cases('UTC');
select * from pg_temp.function_cases('America/Los_Angeles');
select * from pg_temp.turn_cases('UTC');
select * from pg_temp.turn_cases('America/Los_Angeles');
select * from pg_temp.not_a_release_cases('UTC');
select * from pg_temp.not_a_release_cases('America/Los_Angeles');
select * from pg_temp.refresh_cases('UTC');
select * from pg_temp.refresh_cases('America/Los_Angeles');

-- ── 5. Drafts × release: the refresh reads the published copy ───────────────────────────────
select set_config('request.jwt.claims', '{"sub":"a9900000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.start_manual_publishing() $$, 'Pia switches manual publishing on before her release is on the page');
reset role;
update public.sites set page = jsonb_set(page, '{blocks}', (page -> 'blocks') || jsonb_build_array(pg_temp.music('"2027-02-05"')))
  where profile_id = 'a9900000-0000-4000-8000-000000000003';
select ok((select page -> 'blocks' @> jsonb_build_array(jsonb_build_object('id', 'single')) from public.sites
           where profile_id = 'a9900000-0000-4000-8000-000000000003'),
  'her working copy now holds the release');
select ok(not (select page -> 'blocks' @> jsonb_build_array(jsonb_build_object('id', 'single')) from public.site_releases
               where profile_id = 'a9900000-0000-4000-8000-000000000003'),
  'her published copy does not');
select * from pg_temp.drafts_cases('UTC', false);
select * from pg_temp.drafts_cases('America/Los_Angeles', false);

select set_config('request.jwt.claims', '{"sub":"a9900000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'Pia publishes her page with the release');
reset role;
select * from pg_temp.drafts_cases('UTC', true);
select * from pg_temp.drafts_cases('America/Los_Angeles', true);

reset timezone;
select * from finish();
rollback;
