-- Appointment booking: the version of the contract whose text is on the site, the wider question about health and the name
-- "avv" (20270102100000_booking_release.sql; ADR 0110 §9, ADR 0142). First what a fresh database holds, then the file itself
-- run again over accounts as they may stand before it, from the statements the migration history keeps. Last what the
-- e-mail to a creator whose bookings the team cancelled reads as the server.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select ('be000000-0000-4000-8000-00000000000' || array_position(array['ada', 'ben', 'cleo', 'dora', 'emil'], handle))::uuid;
$$;
/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;
/** The one value of a query as text, or its error with the detail behind it. */
create function pg_temp.val(query text) returns text
language plpgsql as $$
declare
  answer text;
  state text;
  message text;
  detail text;
begin
  execute query into answer;
  return answer;
exception when others then
  get stacked diagnostics state = returned_sqlstate, message = message_text, detail = pg_exception_detail;
  return state || ' ' || message || coalesce(' ' || nullif(detail, ''), '');
end;
$$;
/** The file once more, statement by statement; 'done', or its error with everything it had done taken back. */
create function pg_temp.release() returns text
language plpgsql as $$
declare
  statement text;
begin
  for statement in
    select s.line from supabase_migrations.schema_migrations m, unnest(m.statements) with ordinality s (line, nth)
    where m.version = '20270102100000' order by s.nth
  loop
    execute statement;
  end loop;
  return 'done';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
create function pg_temp.versions() returns text
language sql as $$
  select string_agg(v.version, ' ' order by v.published_at desc, v.version desc) from public.booking_dpa_versions v;
$$;
/** The answer to the question and whether it has a time. */
create function pg_temp.answer(handle text) returns text
language sql as $$
  select concat_ws(' ', coalesce(s.health_answer, 'open'), case when s.health_answered_at is null then 'no time' else 'answered' end)
  from public.booking_settings s where s.profile_id = pg_temp.uid(handle);
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', n || '@release.example',
    jsonb_build_object('username', n || '-release', 'locale', 'de'), '{}', now(), now(), now()
  from unnest(array['ada', 'ben', 'cleo', 'dora']) n;
insert into public.sites (profile_id, onboarded, theme, page, legal)
  select pg_temp.uid('ada'), true, '{}', '{"blocks": []}',
    '{"name": " Ada Muster ", "address": "Musterstraße 1, 10115 Berlin", "email": "ada@release.example"}';

-- ── The version whose text is on the site ───────────────────────────────────────────────────
select is(pg_temp.versions(), '2027-01-15 2026-12-25', 'the versions whose text is on the site are there, and 2026-12-20 is gone');
-- The version after 2026-12-25 (20270104100000) is not part of what this file tells.
delete from public.booking_dpa_versions where version = '2027-01-15';
select ok((select v.published_at <= now() from public.booking_dpa_versions v where v.version = '2026-12-25'), 'it is out, so it can be accepted');
select ok(obj_description('public.booking_dpa_versions'::regclass) like '%/avv%Terminbuchung%', 'the table says what a version covers');
set local role authenticated;
select pg_temp.act_as('ada');
select is(pg_temp.val($$select public.my_bookings_state() -> 'dpa' ->> 'newest'$$), '2026-12-25', 'the dashboard is told that version');
select is(pg_temp.val($$select public.booking_dpa_accept('2026-12-20')$$), 'P0001 linkyo:invalid version', 'the one without a text can no longer be accepted');
select is(pg_temp.val($$select public.booking_dpa_accept('2099-01-01')$$), 'P0001 linkyo:invalid version', 'nor one that does not exist');
select is(pg_temp.val($$select public.booking_dpa_accept(null)$$), 'P0001 linkyo:invalid version', 'nor none');
select is(pg_temp.val('select count(*) from public.booking_dpa_acceptances'), '0', 'nothing was stored until here');
select public.booking_dpa_accept('2026-12-25');
select is(pg_temp.val($$select concat_ws('|', a.version, a.name, a.address) from public.booking_dpa_acceptances a$$),
  '2026-12-25|Ada Muster|Musterstraße 1, 10115 Berlin', 'the new one is stored with the name and the address of the legal notice');
select is(pg_temp.val($$select s.dpa_version || ' ' || (public.my_bookings_state() -> 'dpa' ->> 'ok') from public.booking_settings s$$), '2026-12-25 true', 'and counts');
select is(pg_temp.val($$insert into public.booking_dpa_versions (version, published_at) values ('2099-01-01', now()) returning version$$),
  '42501 permission denied for table booking_dpa_versions', 'nobody signed in publishes a version');
reset role;
set local role anon;
select is(pg_temp.val('select count(*) from public.booking_dpa_versions'), '42501 permission denied for table booking_dpa_versions', 'a visitor does not even read them');
reset role;

-- ── The name "avv" ──────────────────────────────────────────────────────────────────────────
select is(array[public.username_status('avv'), public.username_status(' AVV ')], array['reservedUsername', 'reservedUsername'], 'avv is nobody''s page address');
select is(pg_temp.val(format($$insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
    values (%L, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'emil@release.example', '{"username": "avv", "locale": "de"}', '{}', now(), now())
    returning id$$, pg_temp.uid('emil'))), 'P0001 linkyo:reservedUsername', 'a sign-up with it is refused');
set local role authenticated;
select pg_temp.act_as('ben');
select is(public.change_username('avv'), 'reservedUsername', 'and nobody can change to it');
reset role;

-- ── The file over accounts as they stood before it ──────────────────────────────────────────
-- Before: 2026-12-20 is the only version. Ada accepted it and said "no", Ben said "yes" without accepting, Cleo has not
-- answered, Dora said "no".
update public.booking_settings set dpa_version = null, dpa_accepted_at = null;
delete from public.booking_dpa_acceptances;
delete from public.booking_dpa_versions;
delete from public.reserved_usernames where username = 'avv';
insert into public.booking_dpa_versions (version, published_at) values ('2026-12-20', '2026-12-20 00:00:00+00');
insert into public.booking_settings (profile_id) select pg_temp.uid(h) from unnest(array['ben', 'cleo', 'dora']) h;
update public.booking_settings s set health_answer = x.answer, health_answered_at = '2026-12-22 10:00:00+00'
  from (values ('ada', 'no'), ('ben', 'yes'), ('dora', 'no')) x (handle, answer) where s.profile_id = pg_temp.uid(x.handle);
set local role authenticated;
select pg_temp.act_as('ada');
select public.booking_dpa_accept('2026-12-20');
reset role;

-- An account that holds the name stops the file, and nothing has changed.
update public.profiles set username = 'avv' where id = pg_temp.uid('cleo');
select is(pg_temp.release(), 'P0001 booking_release: an account holds the name avv', 'an account with the name stops the file');
select is(array[pg_temp.versions(), pg_temp.answer('ada'), pg_temp.answer('dora'), public.username_status('avv')],
  array['2026-12-20', 'no answered', 'no answered', 'usernameTaken'], 'and nothing has changed');
update public.profiles set username = 'cleo-release' where id = pg_temp.uid('cleo');

select is(pg_temp.release(), 'done', 'the file runs over what is there');
select is(pg_temp.versions(), '2026-12-25 2026-12-20', 'the new version is the newest; the accepted one stays as an earlier one');
select is(array[pg_temp.answer('ada'), pg_temp.answer('dora')], array['open no time', 'open no time'], 'a "no" to the narrower question is asked again');
select is(array[pg_temp.answer('ben'), pg_temp.answer('cleo')], array['yes answered', 'open no time'], 'a "yes" stays, and an open answer stays open');
select is(public.username_status('avv'), 'reservedUsername', 'the name is reserved');
select is((select string_agg(a.version || '|' || a.name, ', ') from public.booking_dpa_acceptances a), '2026-12-20|Ada Muster', 'the acceptance of the earlier version is still there');
select ok(public.booking_dpa_ok('2026-12-20', '2027-01-23 23:59:00+00') and not public.booking_dpa_ok('2026-12-20', '2027-01-24 00:01:00+00'),
  'it counts 30 days from the day the new one came out');

-- Once more: Ada has answered the wider question since, and Dora has accepted the new version.
set local role authenticated;
select pg_temp.act_as('ada');
select public.booking_health_answer('no');
select pg_temp.act_as('dora');
select public.booking_dpa_accept('2026-12-25');
reset role;
select is(pg_temp.release(), 'done', 'the file runs a second time');
select is(array[pg_temp.versions(), pg_temp.answer('ada'), pg_temp.answer('ben')], array['2026-12-25 2026-12-20', 'no answered', 'yes answered'],
  'and changes nothing: an answer given since is not asked again');

-- 2026-12-20 named by the settings alone (accepted between the two migrations) stays as well; named by nobody it goes.
delete from public.booking_dpa_acceptances where version = '2026-12-20';
select pg_temp.release();
select is(pg_temp.versions(), '2026-12-25 2026-12-20', 'the earlier version stays while an account''s settings name it');
update public.booking_settings set dpa_version = null, dpa_accepted_at = null where dpa_version = '2026-12-20';
select pg_temp.release();
select is(pg_temp.versions(), '2026-12-25', 'and goes where nobody accepted it');

-- ── What the e-mail to the creator reads (features/admin/bookings/creator-mail.ts) ──────────
insert into public.moderation_decisions (profile_id, username, action, ground, reason) values (pg_temp.uid('ben'), 'ben-release', 'suspend', 'terms', 'Verkauft Termine, die es nicht gibt.');
set local role service_role;
select is(pg_temp.val(format('select concat_ws(''|'', p.username, p.locale, d.action, d.ground, d.reason) from public.profiles p
    join public.moderation_decisions d on d.profile_id = p.id and d.lifted_at is null where p.id = %L', pg_temp.uid('ben'))),
  'ben-release|de|suspend|terms|Verkauft Termine, die es nicht gibt.', 'the server reads the account''s name, its language and the decision in force');
reset role;

select * from finish();
rollback;
