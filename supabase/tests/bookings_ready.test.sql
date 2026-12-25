-- Appointment booking: what must hold before anybody may book (20270101100000_booking_ready.sql; ADR 0110 §3, §9, §12,
-- §15, §17). The numbers in the names are the migration's points: 1 entries and calendars only with the contract and
-- the health answer "no", 2 every acceptance kept, 3 the 30 days of every earlier version, 4 the retention period of the
-- time of booking, 5 the team's log and blocked addresses, 6 what "Meine Angaben löschen" takes along, 7 the export.
-- The clock: public.booking_clock() is replaced inside this transaction so `test.clock` fixes the time every write and
-- job judges by, as bookings.test.sql does. Whatever this migration made is read through pg_temp.val(), so on a database
-- without it each point fails by itself. Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create or replace function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('test.clock', true), '')::timestamptz, pg_catalog.clock_timestamp());
$$;
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'anke' then 'bd000000-0000-4000-8000-000000000001'
    when 'bert' then 'bd000000-0000-4000-8000-000000000002'
    when 'cora' then 'bd000000-0000-4000-8000-000000000003'
    when 'dirk' then 'bd000000-0000-4000-8000-000000000004'
    when 'egon' then 'bd000000-0000-4000-8000-000000000005'
    when 'frida' then 'bd000000-0000-4000-8000-000000000006'
  end)::uuid;
$$;
/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.berlin(local text) returns timestamptz
language sql immutable as $$
  select local::timestamp at time zone 'Europe/Berlin';
$$;
create function pg_temp.clock(local text) returns void
language sql as $$
  select set_config('test.clock', coalesce(pg_temp.berlin(local)::text, ''), true);
$$;
create function pg_temp.hex(seed text) returns text
language sql immutable as $$
  select encode(extensions.digest(seed, 'sha256'), 'hex');
$$;
/** The one value of a query as text, or its error ("42P01 relation … does not exist"; the detail behind it). */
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

-- The answers the blocks name later, by a key.
create temporary table kept (key text primary key, answer jsonb not null);
create function pg_temp.keep(name text, answer jsonb) returns void
language sql as $$ insert into kept (key, answer) values (name, answer); $$;
create function pg_temp.id(name text) returns uuid
language sql stable as $$ select (k.answer ->> 'id')::uuid from kept k where k.key = name; $$;
grant all on kept to authenticated, service_role;

/** The creator's option (each has one, 60 minutes). */
create function pg_temp.opt(handle text) returns uuid
language sql stable as $$ select o.id from public.booking_service_options o where o.profile_id = pg_temp.uid(handle); $$;

/** "Buchung eintragen" as the owner route calls it, on its own clock hour; `email` null: an entry without one. */
create function pg_temp.enter(handle text, starts text, email text default null, key uuid default gen_random_uuid()) returns text
language sql as $$
  select format('select public.booking_owner_add(%L, %L)', pg_temp.uid(handle), jsonb_build_object('option_id', pg_temp.opt(handle),
    'starts_at', pg_temp.berlin(starts), 'name', 'Paul Past', 'idempotency_key', key)
    || case when email is null then '{}'::jsonb else jsonb_build_object('email', email, 'email_hmac',
      pg_temp.hex(handle || ':' || email), 'global_hmac', pg_temp.hex('global:' || email)) end);
$$;
/** A visitor books as the create route would; the answer is kept under `name`. */
create function pg_temp.book(name text, handle text, starts text, email text, ip text default 'ip-a') returns void
language sql as $$
  select pg_temp.keep(name, public.booking_create(jsonb_build_object('handle', handle || '-br', 'option_id', pg_temp.opt(handle),
    'starts_at', pg_temp.berlin(starts), 'name', 'Vera Besucherin', 'email', email, 'email_hmac', pg_temp.hex(handle || ':' || email),
    'global_hmac', pg_temp.hex('global:' || email), 'ip_key', ip, 'locale', 'en', 'time_zone', 'Europe/London',
    'idempotency_key', gen_random_uuid(), 'request_hash', pg_temp.hex(gen_random_uuid()::text))));
$$;
/** The visitor cancels and presses "Meine Angaben löschen". */
create function pg_temp.cancel_and_forget(name text) returns void
language sql as $$
  select public.booking_visitor_cancel(pg_temp.id(name), 1::smallint, null, gen_random_uuid());
  select public.booking_visitor_forget(pg_temp.id(name), 1::smallint);
$$;
/** How many counters hold this key. */
create function pg_temp.counters(counter_key text) returns integer
language sql stable as $$ select count(*)::int from public.booking_limits l where l.key = counter_key; $$;

-- ── People, pages, offers ───────────────────────────────────────────────────────────────────
-- Anke, Bert and Frida take bookings; Cora is a signed-in customer; Dirk deletes his account; Egon is an owner of the
-- team. Only Bert and Frida have accepted the contract and answered the health question. A shared stack may hold others.
-- The version after 2026-12-25 (20270104100000) is not part of what this file tells.
delete from public.booking_dpa_versions where version = '2027-01-15';
delete from public.bookings;
delete from public.booking_notifications;
delete from public.booking_limits;
update public.team_settings set mfa_required = false;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', n || '@br.example',
    jsonb_build_object('username', n || '-br', 'locale', 'de'), '{}', now(), now(), now()
  from unnest(array['anke', 'bert', 'cora', 'dirk', 'egon', 'frida']) n;
insert into public.team_members (user_id, role) values (pg_temp.uid('egon'), 'owner');
insert into public.sites (profile_id, onboarded, theme, page, legal)
  select pg_temp.uid(h), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', initcap(h), 'visibility',
      jsonb_build_object('paused', false)), 'blocks', '[]'::jsonb),
    jsonb_build_object('name', '  ' || initcap(h) || ' Muster ', 'address', 'Musterstraße 1, 10115 Berlin', 'email', h || '@br.example')
  from unnest(array['anke', 'bert', 'dirk', 'frida']) h;
insert into public.booking_settings (profile_id, enabled, min_notice_minutes, dpa_version, dpa_accepted_at, health_answer)
  select pg_temp.uid(h), true, 0, case when h <> 'anke' then '2026-12-25' end, case when h <> 'anke' then now() end, case when h <> 'anke' then 'no' end
  from unnest(array['anke', 'bert', 'frida']) h;
insert into public.booking_places (profile_id, kind, label, detail)
  select pg_temp.uid(h), 'studio', 'Studio', 'Hauptstraße 2, 80331 München' from unnest(array['anke', 'bert', 'frida']) h;
insert into public.booking_services (profile_id, title) select pg_temp.uid(h), 'Termin' from unnest(array['anke', 'bert', 'frida']) h;
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode)
  select v.id, v.profile_id, 60, p.id, 'free' from public.booking_services v join public.booking_places p on p.profile_id = v.profile_id
  where v.profile_id in (pg_temp.uid('anke'), pg_temp.uid('bert'), pg_temp.uid('frida'));
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select pg_temp.uid(h), d, 0, 1440 from unnest(array['anke', 'bert', 'frida']) h, generate_series(1, 7) d;
-- Every write runs at Monday 1 March 2027, 08:00 in Berlin, unless a block moves the clock.
select pg_temp.clock('2027-03-01 08:00');

-- ── 1 Own entries and calendars only with the contract and the health answer "no" ───────────
set local role authenticated;
select pg_temp.act_as('anke');
select is(pg_temp.val($$select public.booking_calendar_add('https://cal.example.org/a.ics', 'Privat')$$), 'P0001 linkyo:agreement dpa',
  '1 no calendar without the contract');
select is(pg_temp.val($$select public.booking_calendar_add('not an address', null)$$), 'P0001 linkyo:agreement dpa',
  '1 and it says so before it looks at the address');
reset role;
select is(pg_temp.val(pg_temp.enter('anke', '2027-03-08 10:00')), 'P0001 linkyo:agreement dpa', '1 no entry of her own either');
set local role authenticated;
select public.booking_dpa_accept('2026-12-25');
select is(pg_temp.val($$select public.booking_calendar_add('https://cal.example.org/a.ics', 'Privat')$$), 'P0001 linkyo:agreement health',
  '1 with the contract alone the health question is still open');
reset role;
select is(pg_temp.val(pg_temp.enter('anke', '2027-03-08 10:00')), 'P0001 linkyo:agreement health', '1 for an entry as well');
set local role authenticated;
select public.booking_health_answer('yes');
select is(pg_temp.val($$select public.booking_calendar_add('https://cal.example.org/a.ics', 'Privat')$$), 'P0001 linkyo:agreement health',
  '1 "yes" keeps calendars out');
reset role;
select is(pg_temp.val(pg_temp.enter('anke', '2027-03-08 10:00')), 'P0001 linkyo:agreement health', '1 and entries');
select is((select count(*)::int from public.bookings b where b.profile_id = pg_temp.uid('anke'))
    + (select count(*)::int from public.connections c where c.profile_id = pg_temp.uid('anke')), 0, '1 nothing was saved until here');
-- (Without the migration something was: out of the way, so the other points fail by themselves.)
delete from public.bookings b where b.profile_id = pg_temp.uid('anke');
delete from public.connections c where c.profile_id = pg_temp.uid('anke');
set local role authenticated;
select public.booking_health_answer('no');
select is(public.booking_calendar_add('https://cal.example.org/a.ics', 'Privat') ->> 'label', 'Privat', '1 with both a calendar is added');
reset role;
select set_config('test.key', gen_random_uuid()::text, true);
select pg_temp.keep('entry', public.booking_owner_add(pg_temp.uid('anke'), jsonb_build_object('option_id', pg_temp.opt('anke'),
  'starts_at', pg_temp.berlin('2027-03-08 10:00'), 'name', 'Paul Past', 'idempotency_key', current_setting('test.key'))));
select is((select k.answer ->> 'saved' from kept k where k.key = 'entry'), 'true', '1 and an entry saved');

-- What is there stays usable once the answer has changed.
set local role authenticated;
select public.booking_health_answer('yes');
reset role;
select is(pg_temp.val(pg_temp.enter('anke', '2027-03-08 12:00')), 'P0001 linkyo:agreement health', '1 a changed answer closes it again');
select is(pg_temp.val(format('select public.booking_owner_add(%L, %L) ->> ''saved''', pg_temp.uid('anke'), jsonb_build_object('option_id',
    pg_temp.opt('anke'), 'starts_at', pg_temp.berlin('2027-03-08 10:00'), 'name', 'Paul Past', 'idempotency_key', current_setting('test.key')))),
  'true', '1 the retry of an entry that was saved still gets its answer');
select is(public.booking_owner_move(pg_temp.uid('anke'), pg_temp.id('entry'), pg_temp.berlin('2027-03-09 10:00'), null, gen_random_uuid()) ->> 'saved',
  'true', '1 an entry that is there can be moved');
select is(public.booking_owner_cancel(pg_temp.uid('anke'), pg_temp.id('entry'), null) ->> 'status', 'cancelled_owner', '1 cancelled');
set local role authenticated;
select is(public.my_booking(pg_temp.id('entry')) ->> 'visitor_name', 'Paul Past', '1 read');
select is(public.booking_owner_forget(pg_temp.id('entry')), '{"forgotten": 1}'::jsonb, '1 and deleted');
select is((select count(*)::int from public.my_booking_calendars()), 1, '1 her calendar is still listed');
select lives_ok($$select public.booking_calendar_remove(c.id) from public.my_booking_calendars() c$$, '1 and can be removed');
select public.booking_health_answer('no');
reset role;

-- ── 2 Every acceptance of the contract is kept ──────────────────────────────────────────────
/** Somebody's acceptances, oldest first: "version|name|address". */
create function pg_temp.acceptances(handle text) returns text
language sql as $$
  select pg_temp.val(format('select string_agg(concat_ws(''|'', a.version, coalesce(a.name, ''-''), coalesce(a.address, ''-'')), '', '' order by a.id)
    from public.booking_dpa_acceptances a where a.profile_id = %L', pg_temp.uid(handle)));
$$;
select is(pg_temp.acceptances('anke'), '2026-12-25|Anke Muster|Musterstraße 1, 10115 Berlin',
  '2 an acceptance keeps its version with the name and the address of the legal notice');
select is(pg_temp.val(format('select a.accepted_at = now() and s.dpa_accepted_at = a.accepted_at from public.booking_dpa_acceptances a
    join public.booking_settings s on s.profile_id = a.profile_id where a.profile_id = %L', pg_temp.uid('anke'))), 'true', '2 and its time');
-- A day has passed since, and she presses "Akzeptieren" once more; then a newer version comes.
select pg_temp.val(format('update public.booking_dpa_acceptances set accepted_at = now() - interval ''1 day'' where profile_id = %L returning 1', pg_temp.uid('anke')));
set local role authenticated;
select public.booking_dpa_accept('2026-12-25');
reset role;
select is(pg_temp.val(format('select count(*) || '' '' || bool_and(a.accepted_at = now() - interval ''1 day'' and s.dpa_accepted_at = a.accepted_at)
    from public.booking_dpa_acceptances a join public.booking_settings s on s.profile_id = a.profile_id where a.profile_id = %L', pg_temp.uid('anke'))),
  '1 true', '2 the same version again adds nothing and keeps the first time');
insert into public.booking_dpa_versions (version, published_at) values ('2026-12-26', now());
-- Her notice holds white space alone, a tab and a line break: the notice is not complete with it (legal_is_complete).
update public.sites set legal = jsonb_build_object('name', E'\t', 'address', E'\n ', 'email', 'anke@br.example') where profile_id = pg_temp.uid('anke');
set local role authenticated;
select public.booking_dpa_accept('2026-12-26');
select public.booking_health_answer('yes');
reset role;
select is(pg_temp.acceptances('anke'), '2026-12-25|Anke Muster|Musterstraße 1, 10115 Berlin, 2026-12-26|-|-',
  '2 a newer version is a row beside it (no legal notice: no name), and a changed answer leaves both');
select is((select s.dpa_version from public.booking_settings s where s.profile_id = pg_temp.uid('anke')), '2026-12-26', '2 the settings hold the last one');
-- She fills in her legal notice only now, on whatever screen: saving it adds to the acceptance what the notice did not say
-- then, once. The first time stays, and a name or an address that stands is never replaced. Frida's acceptance, without a
-- name too, is somebody else's.
select pg_temp.val(format('update public.booking_dpa_acceptances set accepted_at = now() - interval ''2 hours'' where profile_id = %L
  and version = ''2026-12-26'' returning 1', pg_temp.uid('anke')));
select pg_temp.val(format('insert into public.booking_dpa_acceptances (profile_id, version, accepted_at) values (%L, ''2026-12-25'', now()) returning 1',
  pg_temp.uid('frida')));
create function pg_temp.notice(name text, address text) returns void
language sql as $$
  update public.sites set legal = jsonb_build_object('name', name, 'address', address, 'email', 'anke@br.example') where profile_id = pg_temp.uid('anke');
$$;
set local role authenticated;
select pg_temp.act_as('anke');
select pg_temp.notice(E'\t Anke Neu\n', E' \n\t');
reset role;
select is(pg_temp.acceptances('anke'), '2026-12-25|Anke Muster|Musterstraße 1, 10115 Berlin, 2026-12-26|Anke Neu|-',
  '2 the name comes with the notice, nobody accepts again; no other row changes');
set local role authenticated;
select pg_temp.notice('Anke Anders', E'\nNeue Straße 2, 20095 Hamburg \n');
select pg_temp.notice('Anke Zuletzt', 'Letzte Straße 3, 50667 Köln');
select public.booking_dpa_accept('2026-12-26');
reset role;
select is(pg_temp.acceptances('anke'), '2026-12-25|Anke Muster|Musterstraße 1, 10115 Berlin, 2026-12-26|Anke Neu|Neue Straße 2, 20095 Hamburg',
  '2 then the address, and what stands stays whatever the notice says later, accepted again or not');
select is(pg_temp.acceptances('frida'), '2026-12-25|-|-', '2 another account''s acceptance is not touched');
-- A page is saved with the notice as it is every time: then there is nothing to do, and nothing is done.
update public.sites set theme = '{"template": "nocturne"}', legal = legal where profile_id = pg_temp.uid('frida');
select is(pg_temp.acceptances('frida'), '2026-12-25|-|-', '2 a save that does not change the notice does not look for acceptances');
update public.sites set legal = legal || '{"phone": "030 123"}' where profile_id = pg_temp.uid('frida');
select is(pg_temp.acceptances('frida'), '2026-12-25|Frida Muster|Musterstraße 1, 10115 Berlin', '2 the next one that does completes it');
select is(pg_temp.val(format('select a.accepted_at = now() - interval ''2 hours'' and s.dpa_accepted_at = a.accepted_at from public.booking_dpa_acceptances a
    join public.booking_settings s on s.profile_id = a.profile_id where a.profile_id = %L and a.version = ''2026-12-26''', pg_temp.uid('anke'))), 'true',
  '2 with the time of the first acceptance');
-- Who reads it: the account's owner and the server. Nobody writes.
set local role authenticated;
select pg_temp.act_as('anke');
select is(pg_temp.val('select count(*) from public.booking_dpa_acceptances'), '2', '2 the owner reads her own');
select pg_temp.act_as('bert');
select is(pg_temp.val(format('select count(*) from public.booking_dpa_acceptances a where a.profile_id = %L', pg_temp.uid('anke'))), '0', '2 another account none of hers');
select pg_temp.act_as('egon');
select is(pg_temp.val('select count(*) from public.booking_dpa_acceptances'), '0', '2 nor does an owner of the team');
select is(pg_temp.val($$insert into public.booking_dpa_acceptances (profile_id, version, accepted_at) values (auth.uid(), '2026-12-25', now()) returning 1$$),
  '42501 permission denied for table booking_dpa_acceptances', '2 nobody signed in writes one');
reset role;
set local role anon;
select is(pg_temp.val('select count(*) from public.booking_dpa_acceptances'), '42501 permission denied for table booking_dpa_acceptances', '2 a visitor reads none');
reset role;
set local role service_role;
select is(pg_temp.val(format('select count(*) from public.booking_dpa_acceptances a where a.profile_id = %L', pg_temp.uid('anke'))), '2', '2 the server reads them');
select is((select array_agg(pg_temp.val(w)) from unnest(array['delete from public.booking_dpa_acceptances returning 1',
    'update public.booking_dpa_acceptances set accepted_at = now() returning 1', 'truncate public.booking_dpa_acceptances']) w),
  array_fill('42501 permission denied for table booking_dpa_acceptances'::text, array[3]), '2 and changes or deletes none: the table only grows');
reset role;
select is(pg_temp.val($$select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_sequence_privilege(r, 'public.booking_dpa_acceptances_id_seq', 'usage, update, select')$$), '0', '2 nor draws from its sequence');
-- An account that goes takes its acceptances along, as it takes its bookings.
set local role authenticated;
select pg_temp.act_as('dirk');
select public.booking_dpa_accept((select v.version from public.booking_dpa_versions v where v.published_at <= now() order by v.published_at desc limit 1));
reset role;
select is(pg_temp.val(format('select count(*) from public.booking_dpa_acceptances a where a.profile_id = %L', pg_temp.uid('dirk'))), '1', '2 Dirk accepts');
set local role authenticated;
select lives_ok($$select public.delete_my_account()$$, '2 and deletes his account: no acceptance stands in the way');
reset role;
select is(pg_temp.val(format('select count(*) from public.booking_dpa_acceptances a where a.profile_id = %L', pg_temp.uid('dirk'))), '0', '2 it went with the account');

-- ── 3 The 30 days of transition of every earlier version ────────────────────────────────────
-- Judged at given moments: 1 January, 1 March and 11 March 2028 (two versions within the 30 days), and 1 May.
create function pg_temp.counts(version text, moment text) returns boolean
language sql stable as $$ select public.booking_dpa_ok(version, moment::timestamptz); $$;
insert into public.booking_dpa_versions (version, published_at) values ('2028-01-01', '2028-01-01 00:00:00+00'),
  ('2028-03-01', '2028-03-01 00:00:00+00'), ('2028-03-11', '2028-03-11 00:00:00+00'), ('2028-05-01', '2028-05-01 00:00:00+00');
select ok(pg_temp.counts('2028-01-01', '2028-03-15 00:00:00+00'), '3 the version two back still counts within its 30 days');
select ok(pg_temp.counts('2028-01-01', '2028-03-30 23:00:00+00'), '3 up to 29 days and 23 hours after its successor');
select ok(not pg_temp.counts('2028-01-01', '2028-03-31 00:01:00+00'), '3 not 30 days and a minute after');
select ok(pg_temp.counts('2028-03-01', '2028-04-09 23:00:00+00') and not pg_temp.counts('2028-03-01', '2028-04-10 00:01:00+00'),
  '3 the one before the newest counts 30 days from the newest, as before');
select ok(pg_temp.counts('2028-03-11', '2028-04-30 23:59:00+00') and pg_temp.counts('2028-03-11', '2028-05-30 23:00:00+00'), '3 the newest counts without an end');
select ok(not pg_temp.counts('2028-01-01', '2028-05-02 00:00:00+00') and not pg_temp.counts('2028-03-01', '2028-05-02 00:00:00+00'),
  '3 a version that was closed is not opened again by a newer one');
select ok(not pg_temp.counts('2028-05-01', '2028-04-30 23:59:00+00') and not pg_temp.counts('2028-02-02', '2028-03-15 00:00:00+00')
    and not coalesce(pg_temp.counts(null, '2028-03-15 00:00:00+00'), true), '3 one not published yet, an unknown one and none never count');
delete from public.booking_dpa_versions where version like '2028-%';
-- What the dashboard says of it: the end of the accepted version, 30 days after its own successor. my_bookings_state()
-- reads the real clock, so the versions are dated from today; the two of the blocks above lie far behind them.
update public.booking_dpa_versions set published_at = now() - interval '200 days' where version = '2026-12-25';
update public.booking_dpa_versions set published_at = now() - interval '190 days' where version = '2026-12-26';
insert into public.booking_dpa_versions (version, published_at) values ('2028-01-01', now() - interval '20 days'), ('2028-01-02', now() - interval '5 days');
update public.booking_settings set dpa_version = '2028-01-01' where profile_id = pg_temp.uid('bert');
update public.booking_settings set dpa_version = (select v.version from public.booking_dpa_versions v where v.version < '2028' order by v.published_at desc limit 1)
  where profile_id = pg_temp.uid('frida');
create function pg_temp.dpa_of(handle text) returns text
language plpgsql as $$
begin
  perform pg_temp.act_as(handle);
  return (select concat_ws(' ', x.dpa ->> 'ok', extract(day from (x.dpa ->> 'graceUntil')::timestamptz - now())::text)
    from (select public.my_bookings_state() -> 'dpa' as dpa) x);
end;
$$;
set local role authenticated;
select is(pg_temp.dpa_of('frida'), 'true 10', '3 the dashboard names the end of the version two back: 30 days after its own successor');
select is(pg_temp.dpa_of('bert'), 'true 25', '3 and of the one before the newest');
reset role;
update public.booking_settings set dpa_version = '2028-01-02' where profile_id = pg_temp.uid('bert');
update public.booking_dpa_versions set published_at = now() - interval '31 days' where version = '2028-01-01';
set local role authenticated;
select is(pg_temp.dpa_of('bert'), 'true', '3 no end for the newest');
select is(pg_temp.dpa_of('frida'), 'false', '3 nor for one that is over');
reset role;
-- From here on nothing reads the real clock: the versions get days of the tests' own (2027-03-01 and later), so what
-- counts does not depend on the day the tests run.
update public.booking_dpa_versions v set published_at = d.day::timestamptz
  from (values ('2026-12-25', '2026-12-25 00:00:00+00'), ('2026-12-26', '2026-12-26 00:00:00+00'), ('2028-01-01', '2027-01-01 00:00:00+00'),
    ('2028-01-02', '2027-01-20 00:00:00+00')) d (version, day)
  where v.version = d.version;
select is(pg_temp.val(pg_temp.enter('frida', '2027-03-08 10:00')), 'P0001 linkyo:agreement dpa', '3 and 1: an entry needs a version that still counts');
update public.booking_settings set dpa_version = '2028-01-02' where profile_id in (pg_temp.uid('bert'), pg_temp.uid('frida'));

-- ── 4 The retention period as it was at booking time ────────────────────────────────────────
/** The period a booking keeps, and the name while it is there. */
create function pg_temp.kept_for(name text) returns text
language sql as $$
  select pg_temp.val(format('select concat_ws('' '', b.retention_days, b.visitor_name) from public.bookings b where b.id = %L', pg_temp.id(name)));
$$;
create function pg_temp.keeps(handle text, days integer) returns void
language sql as $$ update public.booking_settings set retention_days = days where profile_id = pg_temp.uid(handle); $$;
create function pg_temp.name_of(name text) returns text
language sql stable as $$ select b.visitor_name from public.bookings b where b.id = pg_temp.id(name); $$;
select pg_temp.book('longer', 'bert', '2027-03-02 10:00', 'longer@example.org');
select pg_temp.keep('own', public.booking_owner_add(pg_temp.uid('bert'), jsonb_build_object('option_id', pg_temp.opt('bert'),
  'starts_at', pg_temp.berlin('2027-03-02 14:00'), 'name', 'Paul Past', 'idempotency_key', gen_random_uuid())));
select is(array[pg_temp.kept_for('longer'), pg_temp.kept_for('own')], array['90 Vera Besucherin', '90 Paul Past'],
  '4 a visitor''s booking and an entry of his own keep the period of their making');
select pg_temp.keeps('bert', 365);
select pg_temp.book('new', 'bert', '2027-03-02 18:00', 'new@example.org');
select is(pg_temp.kept_for('new'), '365 Vera Besucherin', '4 a booking made after the change has the new one');
select pg_temp.clock('2027-05-31 11:00');
select public.booking_purge();
select is(pg_temp.name_of('longer'), 'Vera Besucherin', '4 90 days after its end to the hour the details are there');
select pg_temp.clock('2027-05-31 12:01');
select public.booking_purge();
select is(pg_temp.name_of('longer'), null, '4 then they go, although the period is longer now');
select is(array[pg_temp.name_of('own'), pg_temp.name_of('new')], array['Paul Past', 'Vera Besucherin'], '4 the others wait for their own day');
-- Shorter holds for the bookings of before too, and one night makes it final.
select pg_temp.clock('2027-06-01 08:00');
select pg_temp.keeps('bert', 90);
select pg_temp.book('undone', 'bert', '2027-06-02 10:00', 'undone@example.org');
select pg_temp.keeps('bert', 30);
select pg_temp.keeps('bert', 90);
select pg_temp.clock('2027-07-05 08:00');
select public.booking_purge();
select is(pg_temp.kept_for('undone'), '90 Vera Besucherin', '4 a change undone before the night leaves everything as it was');
select pg_temp.keeps('bert', 30);
select public.booking_purge();
select is(pg_temp.kept_for('undone'), '30', '4 a shorter period clears an old booking the next night');
select is(pg_temp.kept_for('new'), '30', '4 and one that was to stay for a year');
select pg_temp.book('final', 'bert', '2027-07-06 10:00', 'final@example.org');
select pg_temp.keeps('bert', 365);
select pg_temp.keep('mid', public.booking_owner_add(pg_temp.uid('bert'), jsonb_build_object('option_id', pg_temp.opt('bert'),
  'starts_at', pg_temp.berlin('2027-07-06 14:00'), 'name', 'Paul Past', 'idempotency_key', gen_random_uuid())));
select pg_temp.keeps('bert', 90);
select public.booking_purge();
select pg_temp.keeps('bert', 365);
select public.booking_purge();
select is(array[pg_temp.kept_for('final'), pg_temp.kept_for('mid')], array['30 Vera Besucherin', '90 Paul Past'],
  '4 a longer one after that night does not bring the old period back');
select pg_temp.clock('2027-08-06 08:00');
select public.booking_purge();
select is(array[pg_temp.name_of('final'), pg_temp.name_of('mid')], array[null, 'Paul Past'], '4 each goes on its own day');
-- A booking whose account has no settings: 90 days.
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label, starts_at, ends_at,
    status, source, visitor_name, idempotency_key, request_hash)
  select r, pg_temp.uid('cora'), 'Termin', 60, 'free', 'EUR', 'studio', 'Studio', t, t + interval '1 hour', 'completed', 'owner', r, gen_random_uuid(), repeat('0', 64)
  from (values ('LY-91D000', pg_temp.berlin('2027-05-07 06:00')), ('LY-89D000', pg_temp.berlin('2027-05-09 08:00'))) v (r, t);
select public.booking_purge();
select is((select array_agg(b.visitor_name) from public.bookings b where b.profile_id = pg_temp.uid('cora') and b.visitor_name is not null), array['LY-89D000'],
  '4 without settings 90 days hold');
select is(pg_temp.val($$update public.bookings set retention_days = 45 returning 1$$) like '23514 %booking_retention_known%', true, '4 only the periods of the settings exist');
select is(pg_temp.val($$select has_column_privilege('authenticated', 'public.bookings', 'retention_days', 'select')$$), 'false', '4 no client reads the column');

-- ── 5 The team's log about bookings: 12 months; blocked addresses: 6 months ─────────────────
select pg_temp.clock('2028-03-01 04:57');
insert into public.audit_log (at, actor, action, target)
  select public.booking_clock() - interval '12 months' + shift, 'egon@br.example', a, 'fixture ' || a || case when shift < interval '0' then ' old' else ' young' end
  from unnest(array['booking.contact_viewed', 'booking.find', 'booking.resend', 'booking.cancel', 'booking.cancel_future', 'customer.refund',
      'moderation.hide', 'report.dismiss', 'customer.suspend', 'customer.delete', 'page.edit', 'ip.block', 'bookingless']) a,
    unnest(array[interval '-1 day', interval '1 day']) shift;
insert into public.blocked_ips (ip, reason, created_at) values
  ('198.51.100.1', 'old', public.booking_clock() - interval '6 months' - interval '1 day'),
  ('198.51.100.2', 'young', public.booking_clock() - interval '6 months' + interval '1 day'),
  ('198.51.100.3', 'blocked again', public.booking_clock() - interval '2 years');
update public.blocked_ips set created_at = public.booking_clock() - interval '1 day' where ip = '198.51.100.3';
select pg_temp.keep('purge', public.booking_purge());
select is((select array_agg(l.target order by l.target) from public.audit_log l where l.target like 'fixture booking.%'),
  array['fixture booking.cancel young', 'fixture booking.cancel_future young', 'fixture booking.contact_viewed young', 'fixture booking.find young',
    'fixture booking.resend young'], '5 entries about bookings go after 12 months, younger ones stay');
select is((select count(*)::int from public.audit_log l where l.target like 'fixture %' and l.action not like 'booking.%'), 16,
  '5 refunds, moderation, reports, suspensions, deletions, page edits and address blocks stay, old ones too');
select is((select array_agg(host(i.ip) order by i.ip) from public.blocked_ips i where i.ip << '198.51.100.0/24'), array['198.51.100.2', '198.51.100.3'],
  '5 a blocked address goes 6 months after it was last blocked');
select is(array[public.is_ip_blocked('198.51.100.1'), public.is_ip_blocked('198.51.100.2'), public.is_ip_blocked('198.51.100.3')], array[false, true, true],
  '5 and may sign in and book again');
select ok((select (k.answer ->> 'log')::int >= 5 and (k.answer ->> 'blocked')::int >= 1 from kept k where k.key = 'purge'), '5 the purge says how many');

-- ── 6 "Meine Angaben löschen" takes proofs, counters and check values along ─────────────────
select pg_temp.clock('2028-03-06 08:00');
select pg_temp.book('wera-1', 'bert', '2028-03-20 10:00', 'wera@example.org', 'ip-w');
select pg_temp.book('wera-2', 'bert', '2028-03-20 12:00', 'wera@example.org', 'ip-w');
select pg_temp.book('wera-f', 'frida', '2028-03-20 12:00', 'wera@example.org', 'ip-w');
select pg_temp.book('xaver', 'bert', '2028-03-20 14:00', 'xaver@example.org', 'ip-x');
select public.booking_link_resend('bert-br', pg_temp.hex('bert:wera@example.org'), 'ip-w');
select public.booking_link_resend('frida-br', pg_temp.hex('frida:wera@example.org'), 'ip-w');
select public.booking_link_resend('bert-br', pg_temp.hex('bert:xaver@example.org'), 'ip-x');
/** The rows of "Link erneut senden" that hold this check value. */
create function pg_temp.link_mails(hmac text) returns integer
language sql stable as $$ select count(*)::int from public.booking_notifications n where n.dedupe_key like 'link_resend:' || hmac || ':%'; $$;
select is(array[pg_temp.link_mails(pg_temp.hex('bert:wera@example.org')), pg_temp.counters(pg_temp.hex('bert:wera@example.org')),
    pg_temp.counters(pg_temp.hex('global:wera@example.org'))], array[1, 1, 3], '6 fixture: a link e-mail with its counter, and three bookings counted');
-- Three days later: the counters are of another day (the purge has not run).
select pg_temp.clock('2028-03-09 09:00');
select pg_temp.book('wera-3', 'bert', '2028-03-21 10:00', 'wera@example.org', 'ip-w2');
select pg_temp.keep('held', jsonb_build_object('id', n.id, 'claim', n.claim)) from public.booking_notifications n
  where n.booking_id = pg_temp.id('wera-3') and n.kind = 'confirmation';
select pg_temp.cancel_and_forget('wera-1');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('wera-1')), 0, '6 no proof of an e-mail of this booking is left');
select is(pg_temp.link_mails(pg_temp.hex('bert:wera@example.org')), 0, '6 nor of her link e-mail, whose key holds her check value');
select is(pg_temp.counters(pg_temp.hex('bert:wera@example.org')), 0, '6 nor the counter of that request');
select is((select count(*)::int from public.booking_limits l where l.booking_id = pg_temp.id('wera-1')), 0, '6 nor a counter of the booking');
select is(pg_temp.counters(pg_temp.hex('global:wera@example.org')), 3, '6 her other bookings count as before (the first one''s counter is gone)');
select ok((select count(*) from public.booking_notifications n where n.booking_id = pg_temp.id('wera-2')) = 3
    and pg_temp.link_mails(pg_temp.hex('frida:wera@example.org')) = 1, '6 the e-mails of her other bookings stay, with another creator too');
select is(array[pg_temp.link_mails(pg_temp.hex('bert:xaver@example.org')), pg_temp.counters(pg_temp.hex('bert:xaver@example.org')),
    pg_temp.counters(pg_temp.hex('global:xaver@example.org'))], array[1, 1, 1], '6 and nothing of anybody else is touched');
select is(public.booking_link_resend('bert-br', pg_temp.hex('bert:wera@example.org'), 'ip-w') ->> 'sent', 'true',
  '6 "Link erneut senden" works right after, for the bookings she has left');
-- The same day: the counters go on counting, or anybody could book with a stranger's address, cancel, delete and start
-- again (the answer to a booking holds the manage link). They lose the booking and the time of day.
select pg_temp.cancel_and_forget('wera-3');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('wera-3'))
    + pg_temp.link_mails(pg_temp.hex('bert:wera@example.org')), 0, '6 on the day of the booking the e-mails go as well');
select is((select array_agg(l.scope || ' ' || coalesce(l.booking_id::text, '-') || ' ' || (l.at = public.booking_day_start(public.booking_clock())) order by l.scope)
    from public.booking_limits l where l.at >= public.booking_day_start(public.booking_clock())
      and l.key in ('ip-w2', pg_temp.hex('global:wera@example.org'), pg_temp.hex('bert:wera@example.org'))),
  array['booking_email - true', 'booking_ip - true', 'link_resend - true'], '6 today''s counters keep neither the booking nor the time');
select is(public.booking_link_resend('bert-br', pg_temp.hex('bert:wera@example.org'), 'ip-w') ->> 'sent', 'true', '6 the next link e-mail still finds a free key');
-- A sender that had taken a row finds nothing to send.
select is(public.booking_notification_start(pg_temp.id('held'), (select (k.answer ->> 'claim')::uuid from kept k where k.key = 'held'), 'x', 1), false,
  '6 a sender that held an e-mail of hers does not send it');
select is(public.booking_notification_done(pg_temp.id('held'), (select (k.answer ->> 'claim')::uuid from kept k where k.key = 'held'), 'sent', 'provider-1'), null,
  '6 and its answer changes nothing');
-- The cap on e-mails to one address holds, however often somebody books, cancels and deletes.
do $$
begin
  for i in 1 .. 9 loop
    perform pg_temp.book('loop-' || i, 'bert', '2028-03-22 ' || lpad((i + 8)::text, 2, '0') || ':00', 'victim@example.org', 'ip-v' || i);
    perform pg_temp.cancel_and_forget('loop-' || i);
  end loop;
end;
$$;
select pg_temp.book('loop-10', 'bert', '2028-03-22 19:00', 'victim@example.org', 'ip-v10');
select is(pg_temp.val($$select pg_temp.book('loop-11', 'bert', '2028-03-22 21:00', 'victim@example.org', 'ip-v11')$$), 'P0001 linkyo:limit email',
  '6 the tenth booking of a day to one address stays the last, deleted or not');
-- The creator deletes: the same.
select is(public.booking_owner_cancel(pg_temp.uid('bert'), pg_temp.id('xaver'), null) ->> 'status', 'cancelled_owner', '6 Bert cancels Xaver''s');
set local role authenticated;
select pg_temp.act_as('bert');
select is(public.booking_owner_forget(pg_temp.id('xaver')), '{"forgotten": 1}'::jsonb, '6 and deletes his details');
reset role;
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('xaver'))
    + pg_temp.link_mails(pg_temp.hex('bert:xaver@example.org')) + pg_temp.counters(pg_temp.hex('bert:xaver@example.org'))
    + (select count(*)::int from public.booking_limits l where l.booking_id = pg_temp.id('xaver')), 0, '6 with the proofs, the check value and the counters of before');
select is(pg_temp.counters(pg_temp.hex('global:xaver@example.org')), 1, '6 only today''s counter is left (the cancellation''s e-mail)');
-- The next night takes what is left of all of them.
select pg_temp.clock('2028-03-10 04:57');
select public.booking_purge();
select is(array[pg_temp.counters(pg_temp.hex('global:wera@example.org')), pg_temp.counters(pg_temp.hex('global:xaver@example.org')),
    pg_temp.counters(pg_temp.hex('global:victim@example.org'))], array[0, 0, 1], '6 and the next night takes those (the one left is a booking that stands)');

-- ── 7 The export ────────────────────────────────────────────────────────────────────────────
/** Every key of a value, at any depth. */
create function pg_temp.keys_of(value jsonb) returns setof text
language sql immutable as $$
  with recursive walk (v) as (
    select value
    union all
    select c.v from walk w cross join lateral (
      select e.value as v from jsonb_each(case when jsonb_typeof(w.v) = 'object' then w.v else '{}'::jsonb end) e
      union all select a.value from jsonb_array_elements(case when jsonb_typeof(w.v) = 'array' then w.v else '[]'::jsonb end) a) c
  )
  select distinct k from walk w cross join lateral jsonb_object_keys(case when jsonb_typeof(w.v) = 'object' then w.v else '{}'::jsonb end) k;
$$;
select pg_temp.clock('2028-03-10 09:00');
select public.booking_owner_move(pg_temp.uid('bert'), pg_temp.id('wera-2'), pg_temp.berlin('2028-03-23 10:00'), null, gen_random_uuid());
set local role authenticated;
select pg_temp.act_as('bert');
select pg_temp.keep('export', x) from jsonb_array_elements(public.my_booking_export()) x
  where x ->> 'reference' = (select b.reference from public.bookings b where b.id = pg_temp.id('wera-2'));
select is((select (k.answer ->> 'visitor_locale') || ' ' || (k.answer ->> 'visitor_time_zone') from kept k where k.key = 'export'), 'en Europe/London',
  '7 the export names the visitor''s language and time zone');
select is((select k.answer -> 'events' from kept k where k.key = 'export'), public.my_booking(pg_temp.id('wera-2')) -> 'events', '7 the whole history, as the booking shows it');
select is((select jsonb_array_length(k.answer -> 'events') from kept k where k.key = 'export'), 2, '7 made and moved');
select is((select k.answer -> 'mails' from kept k where k.key = 'export'), public.my_booking_notifications(pg_temp.id('wera-2')), '7 and the proofs of the e-mails');
select ok((select jsonb_array_length(k.answer -> 'mails') >= 3 from kept k where k.key = 'export'), '7 all of them');
select is((select array_agg(k order by k) from pg_temp.keys_of(public.my_booking_export()) k
    where k ~ 'hmac|hash|code|claim|snapshot|subject|provider|idempotency|token|profile_id|actor_id|retention'), null, '7 never a check value, a code, a claim, a subject or a provider''s id');
select is(jsonb_array_length(public.my_booking_export()), (select count(*)::int from public.bookings b where b.profile_id = pg_temp.uid('bert')),
  '7 one entry per booking, only of his own');
select is((select x -> 'mails' from jsonb_array_elements(public.my_booking_export()) x
    where x ->> 'reference' = (select b.reference from public.bookings b where b.id = pg_temp.id('wera-1'))), '[]'::jsonb, '7 none for somebody whose details were deleted');
reset role;

-- ── The new functions: internal ─────────────────────────────────────────────────────────────
select is((select array_agg(p.proname::text || ' ' || array_to_string(p.proconfig, ',') order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('booking_dpa_name', 'booking_dpa_until', 'booking_keep_days')
      and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')),
  array['booking_dpa_name search_path=""', 'booking_dpa_until search_path=""', 'booking_keep_days search_path=""'],
  'the three new functions run for nobody from outside');
select is((select array_agg(t.tgrelid::regclass || ' ' || t.tgname order by t.tgname) from pg_trigger t
    where t.tgname in ('booking_dpa_name', 'booking_keep_days') and t.tgenabled = 'O'),
  array['sites booking_dpa_name', 'bookings booking_keep_days'], 'the two triggers stand on public.sites and public.bookings');

select * from finish();
rollback;
