-- Appointment booking: paid appointments for consumers (20270103100000_booking_withdrawal.sql, 20270104100000; ADR 0110).
-- What may be offered, what is agreed and kept, until when somebody can withdraw, what a declaration does to a booking and
-- to whom it goes, and when the proof ends. The clock is fixed as in bookings.test.sql: public.booking_clock() is replaced
-- inside this transaction, `test.clock` holds the time.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select ('b8000000-0000-4000-8000-00000000000' || array_position(array['lena', 'kim', 'timo', 'susi', 'olga'], handle))::uuid;
$$;
/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.berlin(local text) returns timestamptz
language sql immutable as $$ select local::timestamp at time zone 'Europe/Berlin'; $$;
create function pg_temp.clock(local text) returns void
language sql as $$ select set_config('test.clock', pg_temp.berlin(local)::text, true); $$;
create function pg_temp.hex(seed text) returns text
language sql immutable as $$ select encode(extensions.digest(seed, 'sha256'), 'hex'); $$;
/** sqlstate, message and detail of a statement's error, or 'ok'. */
create function pg_temp.error_of(statement text) returns text
language plpgsql as $$
declare
  state text;
  message text;
  detail text;
begin
  execute statement;
  return 'ok';
exception when others then
  get stacked diagnostics state = returned_sqlstate, message = message_text, detail = pg_exception_detail;
  return state || ' ' || message || coalesce(' ' || nullif(detail, ''), '');
end;
$$;
create or replace function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('test.clock', true), '')::timestamptz, pg_catalog.clock_timestamp());
$$;

create temporary table kept (name text primary key, answer jsonb);
grant select on kept to authenticated, service_role;
create function pg_temp.keep(name text, answer jsonb) returns void
language sql as $$
  insert into pg_temp.kept values (name, answer) on conflict (name) do update set answer = excluded.answer;
$$;
create function pg_temp.of(name text) returns jsonb
language sql stable as $$ select k.answer from pg_temp.kept k where k.name = of.name; $$;
create function pg_temp.id(name text) returns uuid
language sql stable as $$ select (pg_temp.of(name) ->> 'id')::uuid; $$;
create function pg_temp.ref(name text) returns text
language sql stable as $$ select pg_temp.of(name) ->> 'reference'; $$;

create function pg_temp.opt(handle text, service_title text, option_minutes integer) returns uuid
language sql stable as $$
  select so.id from public.booking_service_options so join public.booking_services v on v.id = so.service_id
  where v.profile_id = pg_temp.uid(handle) and v.title = service_title and so.minutes = option_minutes;
$$;
/** An option as the offer has it at this moment, or null. */
create function pg_temp.offered(handle text, service_title text, option_minutes integer) returns jsonb
language sql stable as $$
  select o from jsonb_path_query(public.booking_offer(handle || '-wd'), '$.offer.services[*].options[*]') o
  where o ->> 'id' = pg_temp.opt(handle, service_title, option_minutes)::text;
$$;
/** A visitor books as the create route would; a paid option with the digest and the words the page has now. */
create function pg_temp.book(name text, handle text, service_title text, option_minutes integer, starts text,
  email text default 'vera@example.org', extra jsonb default '{}'::jsonb) returns void
language sql as $$
  select pg_temp.keep(name, public.booking_create(jsonb_build_object('handle', handle || '-wd',
      'option_id', pg_temp.opt(handle, service_title, option_minutes), 'starts_at', pg_temp.berlin(starts),
      'name', 'Vera Besucherin', 'email', email, 'address', 'Feldweg 7, 10115 Berlin',
      'email_hmac', pg_temp.hex('account:' || email), 'global_hmac', pg_temp.hex('global:' || email), 'locale', 'de',
      'time_zone', 'Europe/Berlin', 'idempotency_key', gen_random_uuid(), 'request_hash', pg_temp.hex(gen_random_uuid()::text))
    || coalesce((select jsonb_build_object('agreed', o -> 'agreed', 'early_text', 'Ja, {name} soll vorher beginnen.')
      from pg_temp.offered(handle, service_title, option_minutes) o where o ? 'agreed'), '{}'::jsonb)
    || extra));
$$;
create function pg_temp.booking(name text) returns public.bookings
language sql stable as $$ select b from public.bookings b where b.id = pg_temp.id(name); $$;
create function pg_temp.status(name text) returns text
language sql stable as $$ select b.status from public.bookings b where b.id = pg_temp.id(name); $$;
create function pg_temp.agreement(name text) returns public.booking_agreements
language sql stable as $$ select a from public.booking_agreements a where a.booking_id = pg_temp.id(name); $$;

/**
 * Somebody withdraws: `fields` over a form that is filled in, from a connection of its own unless one is given. The answer
 * is kept under `name`.
 */
create function pg_temp.withdraw(name text, fields jsonb) returns void
language sql as $$
  select pg_temp.keep(name, public.booking_withdraw(jsonb_build_object('key', gen_random_uuid(), 'hash', pg_temp.hex(gen_random_uuid()::text),
      'handle', 'lena-wd', 'name', 'Vera Besucherin', 'contract', 'Meine Massage im März', 'email', 'vera@example.org',
      'locale', 'de', 'ip_key', 'ip-' || gen_random_uuid(),
      'email_key', pg_temp.hex('global:' || coalesce(fields ->> 'email', 'vera@example.org'))) || fields));
$$;
/** What the personal link of a booking adds to the form. */
create function pg_temp.link(name text) returns jsonb
language sql stable as $$
  select jsonb_build_object('manage_id', b.id, 'manage_version', b.token_version) from public.bookings b where b.id = pg_temp.id(name);
$$;
/** The declaration behind an answer: 'sure cancelled', 'unsure unmatched' … */
create function pg_temp.took(name text) returns text
language sql stable as $$
  select case when w.sure then 'sure ' else 'unsure ' end || w.outcome from public.booking_withdrawals w where w.id = pg_temp.id(took.name);
$$;
/** The e-mails of a declaration: part and address, in order. */
create function pg_temp.mails(name text) returns text
language sql stable as $$
  select string_agg(split_part(n.dedupe_key, ':', 3) || ' ' || coalesce(n.snapshot -> n.recipient ->> 'email', 'nobody'), ', '
    order by case split_part(n.dedupe_key, ':', 3) when 'typed' then 1 when 'booking' then 2 else 3 end)
  from public.booking_notifications n where n.dedupe_key like 'withdrawal:' || pg_temp.id(name) || ':%';
$$;
create function pg_temp.mail(name text, part text) returns jsonb
language sql stable as $$
  select n.snapshot from public.booking_notifications n where n.dedupe_key = 'withdrawal:' || pg_temp.id(name) || ':' || part;
$$;
create function pg_temp.events(name text) returns text
language sql stable as $$
  select string_agg(e.actor || ' ' || e.action, ', ' order by e.id) from public.booking_events e where e.booking_id = pg_temp.id(name);
$$;

-- ── People, pages, services ─────────────────────────────────────────────────────────────────
-- Lena and Kim take paid bookings, Susi too (she leaves later); Timo has a page and no bookings; Olga is signed in.
delete from public.bookings;
delete from public.booking_notifications;
delete from public.booking_limits;
update public.team_settings set mfa_required = false, bookings_stopped = false;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', n || '@wd.example',
    jsonb_build_object('username', n || '-wd', 'locale', case n when 'kim' then 'en' else 'de' end), '{}', now(), now(), now()
  from unnest(array['lena', 'kim', 'timo', 'susi', 'olga']) n;
insert into public.sites (profile_id, onboarded, theme, page, legal)
  select pg_temp.uid(h), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', initcap(h) || ' Studio', 'visibility',
      jsonb_build_object('paused', false)), 'blocks', '[]'::jsonb),
    jsonb_build_object('name', initcap(h) || ' Muster', 'address', E'Musterstraße 1\n10115 Berlin', 'email', h || '@legal.example',
      'phone', '030 1234567')
  from unnest(array['lena', 'kim', 'timo', 'susi']) h;
insert into public.booking_settings (profile_id, enabled, min_notice_minutes, dpa_version, dpa_accepted_at, health_answer, payment_note, policy)
  select pg_temp.uid(h), true, 0, '2027-01-15', now(), 'no', 'Bar oder mit Karte', 'Bitte pünktlich'
  from unnest(array['lena', 'kim', 'susi']) h;
-- Out already, whatever day these tests run on.
update public.booking_dpa_versions set published_at = '2026-12-25 00:00:01+00' where version = '2027-01-15';
insert into public.booking_places (profile_id, kind, label, detail, position)
  select pg_temp.uid(h), p.kind, p.label, p.detail, p.position from unnest(array['lena', 'kim', 'susi']) h,
    (values ('studio', 'Studio', 'Hauptstraße 2, 80331 München', 0), ('visit', 'Hausbesuch', 'München', 1),
      ('video', 'Video', 'https://meet.example.com/x', 2)) p (kind, label, detail, position);
insert into public.booking_services (profile_id, title, withdrawal, position)
  select pg_temp.uid(h), v.title, v.kind, v.position from unnest(array['lena', 'kim', 'susi']) h,
    (values ('Massage', 'standard', 0), ('Reparatur', 'urgent', 1), ('Workshop', 'leisure', 2), ('Gespräch', 'standard', 3))
      v (title, kind, position);
update public.booking_services set description = E'Ganzkörper, mit warmem Öl.\nBitte ein Handtuch mitbringen.' where title = 'Massage';
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode, price_cents, position)
  select v.id, v.profile_id, o.minutes, (select p.id from public.booking_places p where p.profile_id = v.profile_id and p.kind = o.kind),
      o.mode, o.cents, o.position
    from public.booking_services v join (values ('Massage', 60, 'studio', 'fixed', 6000, 0), ('Massage', 90, 'visit', 'fixed', 12000, 1),
      ('Reparatur', 60, 'visit', 'fixed', 9000, 0), ('Reparatur', 30, 'studio', 'fixed', 3000, 1),
      ('Workshop', 60, 'studio', 'fixed', 4000, 0), ('Gespräch', 30, 'video', 'free', null, 0))
      o (title, minutes, kind, mode, cents, position) on o.title = v.title
    where v.profile_id in (pg_temp.uid('lena'), pg_temp.uid('kim'), pg_temp.uid('susi'));
-- The visits of the massage ask for approval, everything else is confirmed at once.
update public.booking_services set approval = 'auto' where profile_id in (pg_temp.uid('lena'), pg_temp.uid('kim'), pg_temp.uid('susi'));
insert into public.booking_services (profile_id, title, approval, position) values (pg_temp.uid('lena'), 'Anfrage', 'manual', 4);
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode, price_cents)
  select v.id, v.profile_id, 45, p.id, 'fixed', 7000 from public.booking_services v
    join public.booking_places p on p.profile_id = v.profile_id and p.kind = 'studio' where v.title = 'Anfrage' and v.profile_id = pg_temp.uid('lena');
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select pg_temp.uid(h), d, 0, 1440 from unnest(array['lena', 'kim', 'susi']) h, generate_series(1, 7) d;
-- Every write runs at Monday 1 March 2027, 08:00 in Berlin, unless a block moves the clock: the right to withdraw from a
-- contract of that day ends with Monday 15 March.
select pg_temp.clock('2027-03-01 08:00');

-- ── Rights ──────────────────────────────────────────────────────────────────────────────────
select is(
  (select array_agg(f || ': ' || coalesce((select string_agg(r, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
      where has_function_privilege(r, 'public.' || f, 'execute')), 'nobody') order by f collate "C")
    from unnest(array['booking_agreement_follows()', 'booking_creators_named(text)', 'booking_cutoff_minutes(uuid,uuid)', 'booking_handle_in(text)', 'booking_numbered(text[])',
      'booking_numbers(text)', 'booking_withdraw(jsonb)', 'booking_withdraw_until(timestamptz)', 'booking_withdrawal_done(uuid,boolean)',
      'booking_withdrawal_mail(booking_withdrawals,text,text,text,uuid,uuid,jsonb)', 'legal_has_phone(jsonb)', 'my_booking_agreements(uuid)',
      'my_booking_withdrawals()']) f),
  array['booking_agreement_follows(): nobody', 'booking_creators_named(text): nobody',
    'booking_cutoff_minutes(uuid,uuid): nobody', 'booking_handle_in(text): nobody',
    'booking_numbered(text[]): nobody', 'booking_numbers(text): nobody', 'booking_withdraw(jsonb): service_role',
    'booking_withdraw_until(timestamptz): nobody', 'booking_withdrawal_done(uuid,boolean): authenticated',
    'booking_withdrawal_mail(booking_withdrawals,text,text,text,uuid,uuid,jsonb): nobody', 'legal_has_phone(jsonb): nobody',
    'my_booking_agreements(uuid): authenticated', 'my_booking_withdrawals(): authenticated'],
  'the withdrawal runs for the server alone, the three about one''s own rows for signed-in people, the rest for nobody');
select is(
  (select array_agg(t || ' ' || r || ': ' || coalesce((select string_agg(q, ' ' order by q)
      from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) q
      where has_table_privilege(r, 'public.' || t, q)), 'nothing') order by t collate "C", r)
    from unnest(array['booking_agreements', 'booking_withdrawals']) t, unnest(array['anon', 'authenticated', 'service_role']) r),
  array['booking_agreements anon: nothing', 'booking_agreements authenticated: nothing', 'booking_agreements service_role: select',
    'booking_withdrawals anon: nothing', 'booking_withdrawals authenticated: nothing', 'booking_withdrawals service_role: select'],
  'both tables: read by the server, written by nobody but the functions');
select is((select array_agg(c.relrowsecurity || ' ' || (select count(*) from pg_policy p where p.polrelid = c.oid)) from pg_class c
    where c.oid in ('public.booking_agreements'::regclass, 'public.booking_withdrawals'::regclass)), array['true 0', 'true 0'],
  'row level security is on for both, with no policy');
select ok(has_column_privilege('authenticated', 'public.booking_services', 'withdrawal', 'select'), 'a creator reads the choice of a service');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r
    where has_any_column_privilege(r, 'public.booking_agreements', 'select') or has_any_column_privilege(r, 'public.booking_withdrawals', 'select')), 0,
  'no column of the two tables is open either');

-- ── The versions ────────────────────────────────────────────────────────────────────────────
select is(array['2026-12-25', '2027-01-15'], (select array_agg(v.version order by v.version) from public.booking_dpa_versions v),
  'the version that covers paid bookings has its row');
/** The second file of this release once more, statement by statement: 'done', or its error. */
create function pg_temp.terms() returns text
language plpgsql as $$
declare
  statement text;
begin
  for statement in
    select s.line from supabase_migrations.schema_migrations m, unnest(m.statements) with ordinality s (line, nth)
    where m.name = 'booking_terms_2027_01_15' order by s.nth
  loop
    execute statement;
  end loop;
  return 'done';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
savepoint terms;
select is(pg_temp.terms(), 'done', 'its file run twice');
select is((select count(*)::int from public.booking_dpa_versions), 2, 'changes nothing');
update public.booking_settings set dpa_version = null, dpa_accepted_at = null;
delete from public.booking_dpa_versions where version = '2027-01-15';
select pg_temp.terms();
select is((select v.published_at from public.booking_dpa_versions v where v.version = '2027-01-15'), '2027-01-15 00:00:00+00'::timestamptz, 'from its day on it is asked for');
delete from public.booking_dpa_versions where version = '2027-01-15';
alter table public.booking_agreements rename to booking_agreements_away;
select ok(pg_temp.terms() like '% needs 20270103100000_booking_withdrawal.sql first%', 'and it asks for the file before it');
select is((select count(*)::int from public.booking_dpa_versions), 1, 'without which it adds nothing');
rollback to savepoint terms;

-- ── The offer ───────────────────────────────────────────────────────────────────────────────
select is(public.booking_offer('lena-wd') #>> '{offer,legal,phone}', '030 1234567', 'the offer carries the phone number of the legal notice');
select is(array(select o ->> 'withdrawal' from unnest(array[pg_temp.offered('lena', 'Massage', 60), pg_temp.offered('lena', 'Reparatur', 60),
    pg_temp.offered('lena', 'Reparatur', 30), pg_temp.offered('lena', 'Workshop', 60), pg_temp.offered('lena', 'Gespräch', 30)]) o),
  array['standard', 'urgent', 'standard', 'leisure', null],
  'every paid option names its right: an urgent repair only as a home visit, in the studio the 14 days; a free one none');
select ok((select bool_and(o ->> 'agreed' ~ '^[0-9a-f]{16}$') from jsonb_path_query(public.booking_offer('lena-wd'),
    '$.offer.services[*].options[*] ? (@.priceMode == "fixed")') o), 'and has its digest');
select ok(not pg_temp.offered('lena', 'Gespräch', 30) ?| array['agreed', 'withdrawal'], 'a free one has neither');

/** The offer in one line: each option's title and minutes, then the places. */
create function pg_temp.shown(handle text) returns text
language sql stable as $$
  select coalesce((select string_agg(s ->> 'title' || ' ' || (o ->> 'minutes'), ', ' order by s ->> 'title', o ->> 'minutes')
      from jsonb_path_query(offer, '$.services[*]') s, jsonb_array_elements(s -> 'options') o), 'closed')
    || coalesce(' | ' || (select string_agg(p ->> 'label', ', ' order by p ->> 'label') from jsonb_path_query(offer, '$.places[*]') p), '')
  from (select public.booking_offer(handle || '-wd') -> 'offer' as offer) x;
$$;
select is(pg_temp.shown('kim'), 'Gespräch 30, Massage 60, Massage 90, Reparatur 30, Reparatur 60, Workshop 60 | Hausbesuch, Studio, Video',
  'with a phone number and the words on how to pay everything is offered');
update public.sites set legal = legal || '{"phone": "0301"}' where profile_id = pg_temp.uid('kim');
select is(pg_temp.shown('kim'), 'Gespräch 30 | Video', 'without a phone number (at least 6 digits) only what is free, and only its places');
update public.sites set legal = legal - 'phone' where profile_id = pg_temp.uid('kim');
select is(pg_temp.shown('kim'), 'Gespräch 30 | Video', 'the same without the field');
update public.sites set legal = legal || '{"phone": "+49 (30) 12-34"}' where profile_id = pg_temp.uid('kim');
select is(pg_temp.shown('kim'), 'Gespräch 30, Massage 60, Massage 90, Reparatur 30, Reparatur 60, Workshop 60 | Hausbesuch, Studio, Video',
  'a number counts by its digits, however it is written');
update public.booking_settings set payment_note = '   ' where profile_id = pg_temp.uid('kim');
select is(pg_temp.shown('kim'), 'Gespräch 30 | Video', 'without the words on how to pay again only what is free');

/** What the dashboard is told: open, the reasons, and what is missing for paid ones. */
create function pg_temp.state(handle text) returns text
language plpgsql as $$
declare
  answer jsonb;
begin
  perform pg_temp.act_as(handle);
  answer := public.my_bookings_state();
  return concat_ws(' ', answer ->> 'open', answer ->> 'reasons', answer -> 'paid' ->> 'open', coalesce(answer -> 'paid' ->> 'reason', '-'));
end;
$$;
select is(pg_temp.state('kim'), 'true [] false payment', 'the dashboard says what paid services wait for, while free ones are open');
update public.booking_services set active = false where profile_id = pg_temp.uid('kim') and title = 'Gespräch';
select is(pg_temp.state('kim'), 'false ["payment"] false payment', 'and why nothing can be booked when there is no free one');
update public.sites set legal = legal - 'phone' where profile_id = pg_temp.uid('kim');
select is(pg_temp.state('kim'), 'false ["phone", "payment"] false phone', 'both when both are missing, the legal notice first');
update public.sites set legal = legal - 'address' where profile_id = pg_temp.uid('kim');
select is(pg_temp.state('kim'), 'false ["legal", "payment"] false payment', 'an unfinished legal notice is its own reason, the phone number part of it');
update public.booking_services set active = false where profile_id = pg_temp.uid('kim');
update public.sites set legal = legal || '{"address": "Musterstraße 1, 10115 Berlin", "phone": "030 1234567"}' where profile_id = pg_temp.uid('kim');
select is(pg_temp.state('kim'), 'false ["services"] false -', 'without a service that is a reason of before');
update public.booking_services set active = true where profile_id = pg_temp.uid('kim');
update public.booking_settings set payment_note = 'Bar oder mit Karte' where profile_id = pg_temp.uid('kim');
select is(pg_temp.state('kim'), 'true [] true -', 'with both in place paid ones are open');

-- The services as the creator saves them.
create function pg_temp.save(service jsonb) returns text
language sql as $$
  select pg_temp.error_of(format('select public.booking_services_save(%L, (select s.revision from public.booking_settings s where s.profile_id = auth.uid()))',
    jsonb_build_array(jsonb_build_object('title', 'Neu', 'options', jsonb_build_array(jsonb_build_object('minutes', 60, 'price_mode', 'fixed',
      'price_cents', 100, 'place_id', (select p.id from public.booking_places p where p.profile_id = auth.uid() and p.kind = 'studio')))) || service)));
$$;
savepoint services;
select pg_temp.act_as('kim');
select is(pg_temp.save('{"withdrawal": "leisure"}'), 'ok', 'a service is saved with its right');
select is((select v.withdrawal from public.booking_services v where v.profile_id = pg_temp.uid('kim')), 'leisure', 'which is kept');
select is(pg_temp.save('{}'), 'ok', 'without one');
select is((select v.withdrawal from public.booking_services v where v.profile_id = pg_temp.uid('kim')), 'standard', 'it is the 14 days');
select is(pg_temp.save('{"withdrawal": "none"}'), 'P0001 linkyo:invalid services', 'another word is refused');
select is(pg_temp.save(jsonb_build_object('options', jsonb_build_array(jsonb_build_object('minutes', 60, 'price_mode', m, 'price_cents', 100)))),
  'P0001 linkyo:invalid price', 'a price that is not fixed is refused: ' || m) from unnest(array['from', 'on_request']) m;
rollback to savepoint services;
-- Prices of before are no longer offered, and are no way in.
savepoint old_prices;
update public.booking_service_options so set price_mode = 'from' from public.booking_services v
  where v.id = so.service_id and v.profile_id = pg_temp.uid('kim') and v.title in ('Massage', 'Workshop', 'Reparatur');
select is(pg_temp.shown('kim'), 'Gespräch 30 | Video', 'an option with a price from … is not offered');
select is(pg_temp.error_of($$select pg_temp.book('x', 'kim', 'Massage', 60, '2027-03-02 10:00')$$), 'P0001 linkyo:option', 'and cannot be booked');
-- The whole list is saved every time: one service gets its price while another still has the old one.
create function pg_temp.kims(change jsonb) returns jsonb
language sql stable as $$
  select jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'withdrawal', v.withdrawal, 'options', (
      select jsonb_agg(jsonb_build_object('id', so.id, 'minutes', so.minutes, 'place_id', so.place_id, 'price_mode', so.price_mode,
        'price_cents', so.price_cents) || case when v.title = 'Massage' then change else '{}'::jsonb end order by so.position)
      from public.booking_service_options so where so.service_id = v.id)) order by v.position)
    from public.booking_services v where v.profile_id = pg_temp.uid('kim');
$$;
create function pg_temp.save_kims(change jsonb) returns text
language sql as $$
  select pg_temp.error_of(format('select public.booking_services_save(%L, (select s.revision from public.booking_settings s where s.profile_id = auth.uid()))',
    pg_temp.kims(change)));
$$;
select pg_temp.act_as('kim');
select is(pg_temp.save_kims('{"price_cents": 7000}'), 'P0001 linkyo:invalid price', 'another amount from … is refused');
select is(pg_temp.save_kims('{"price_mode": "on_request", "price_cents": null}'), 'P0001 linkyo:invalid price', 'on request instead too');
select is(pg_temp.save_kims('{"id": null}'), 'P0001 linkyo:invalid price', 'and a new option with one');
select is(pg_temp.save_kims('{"price_mode": "fixed"}'), 'ok', 'one service gets its fixed price while the others keep the old ones');
select is(pg_temp.shown('kim'), 'Gespräch 30, Massage 60, Massage 90 | Hausbesuch, Studio, Video',
  'and is offered, the others not');
rollback to savepoint old_prices;

-- ── The team's stop ─────────────────────────────────────────────────────────────────────────
savepoint stopped;
select pg_temp.book('s1', 'kim', 'Massage', 60, '2027-03-05 10:00');
update public.team_settings set bookings_stopped = true;
select is(pg_temp.shown('kim'), 'closed', 'stopped, no page takes bookings');
select is(pg_temp.state('kim'), 'false ["stopped"] false -', 'the dashboard says why');
select is(pg_temp.error_of($$select pg_temp.book('x', 'kim', 'Gespräch', 30, '2027-03-02 10:00')$$), 'P0001 linkyo:unavailable', 'nobody books');
select is(pg_temp.error_of(format('select public.booking_visitor_reschedule(%L, 1::smallint, %L, null, gen_random_uuid(), repeat(''a'', 64))', pg_temp.id('s1'),
  pg_temp.berlin('2027-03-06 10:00'))), 'P0001 linkyo:unavailable', 'nor moves a booking');
select is(public.booking_for_manage(pg_temp.id('s1'), 1::smallint) ->> 'status', 'confirmed', '"Dein Termin" still opens');
select is(public.public_page_extras('kim-wd') -> 'withdraw', 'true'::jsonb, 'the way to withdraw stays on the page');
select pg_temp.withdraw('s1-w', pg_temp.link('s1') || '{"handle": "kim-wd"}');
select is(array[pg_temp.took('s1-w'), pg_temp.status('s1')], array['sure cancelled', 'cancelled_visitor'], 'and withdrawing works');
rollback to savepoint stopped;

-- ── Seen is agreed ──────────────────────────────────────────────────────────────────────────
select is(pg_temp.error_of($$select pg_temp.book('x', 'lena', 'Massage', 60, '2027-03-02 10:00', extra => '{"agreed": null}')$$),
  'P0001 linkyo:changed', 'a paid booking needs the digest of what was seen');
/** Books with the digest the page got before `change` was made; everything is taken back. */
create function pg_temp.booked_after(change text) returns text
language plpgsql as $$
declare
  seen jsonb := jsonb_build_object('agreed', pg_temp.offered('lena', 'Massage', 60) -> 'agreed', 'early_text', 'Ja, {name}.',
    'option_id', pg_temp.opt('lena', 'Massage', 60));
  answer text;
begin
  begin
    execute change;
    perform pg_temp.book('x', 'lena', 'Massage', 60, '2027-03-02 10:00', extra => seen);
    answer := 'booked';
    raise exception 'back';
  exception when others then
    return coalesce(answer, sqlerrm);
  end;
end;
$$;
select is(pg_temp.booked_after('select 1'), 'booked', 'with it the booking goes through');
select is(pg_temp.booked_after(change), 'linkyo:changed', 'and is refused when this has changed since: ' || what)
  from (values
    ('the price', $$update public.booking_service_options set price_cents = 6100 where id = pg_temp.opt('lena', 'Massage', 60)$$),
    ('the name of the service', $$update public.booking_services set title = 'Rückenmassage' where title = 'Massage' and profile_id = pg_temp.uid('lena')$$),
    ('the description', $$update public.booking_services set description = 'Mit Öl' where title = 'Massage' and profile_id = pg_temp.uid('lena')$$),
    ('the currency', $$update public.booking_services set currency = 'CHF' where title = 'Massage' and profile_id = pg_temp.uid('lena')$$),
    ('the right to withdraw', $$update public.booking_services set withdrawal = 'leisure' where title = 'Massage' and profile_id = pg_temp.uid('lena')$$),
    ('the approval', $$update public.booking_services set approval = 'manual' where title = 'Massage' and profile_id = pg_temp.uid('lena')$$),
    ('the place', $$update public.booking_places set detail = 'Nebenstraße 3, 80331 München' where kind = 'studio' and profile_id = pg_temp.uid('lena')$$),
    ('the terms', $$update public.booking_settings set policy = 'Absage kostet 20 Euro' where profile_id = pg_temp.uid('lena')$$),
    ('the way to pay', $$update public.booking_settings set payment_note = 'Nur bar' where profile_id = pg_temp.uid('lena')$$),
    ('the cut-off', $$update public.booking_settings set cancel_until_minutes = 0 where profile_id = pg_temp.uid('lena')$$),
    ('the phone number', $$update public.sites set legal = legal || '{"phone": "030 7654321"}' where profile_id = pg_temp.uid('lena')$$),
    ('the creator''s address', $$update public.sites set legal = legal || '{"address": "Neue Straße 2, 20095 Hamburg"}' where profile_id = pg_temp.uid('lena')$$))
    c (what, change);
select is(pg_temp.booked_after($$update public.booking_services set min_notice_minutes = 5 where title = 'Massage' and profile_id = pg_temp.uid('lena')$$),
  'booked', 'what is no part of the agreement asks for nothing new');
select is(pg_temp.error_of($$select pg_temp.book('x', 'lena', 'Massage', 60, '2027-03-02 10:00', extra => '{"early_text": null}')$$),
  'P0001 linkyo:invalid early', 'where there is a right, the consent to begin early is needed');
select is(pg_temp.error_of(format($$select pg_temp.book('x', 'lena', 'Massage', 60, '2027-03-02 10:00', extra => %L)$$,
  jsonb_build_object('early_text', repeat('a', 995) || '{name}'))), 'P0001 linkyo:invalid early', 'at most 1000 characters with the name in it');
select is((select count(*)::int from public.booking_agreements), 0, 'nothing of all this is kept');

-- ── What is kept of a paid booking ──────────────────────────────────────────────────────────
select pg_temp.book('now', 'lena', 'Massage', 60, '2027-03-03 10:00');
select is(pg_temp.status('now'), 'confirmed', 'a booking confirmed at once');
select is((select to_jsonb(a) - 'id' - 'booking_id' - 'reference' from pg_temp.agreement('now') a), jsonb_build_object(
    'profile_id', pg_temp.uid('lena'), 'username', 'lena-wd', 'service_title', 'Massage',
    'service_description', E'Ganzkörper, mit warmem Öl.\nBitte ein Handtuch mitbringen.', 'place', 'Studio, Hauptstraße 2, 80331 München',
    'minutes', 60, 'price_cents', 6000, 'currency', 'EUR', 'starts_at', pg_temp.berlin('2027-03-03 10:00'), 'withdrawal', 'standard',
    'trader', jsonb_build_object('name', 'Lena Muster', 'address', E'Musterstraße 1\n10115 Berlin', 'phone', '030 1234567', 'email', 'lena@legal.example'),
    'terms', jsonb_build_object('policy', 'Bitte pünktlich', 'paymentNote', 'Bar oder mit Karte', 'cancelUntilMinutes', 1440),
    'notice_version', '2026-06-19', 'early_text', 'Ja, Lena Muster soll vorher beginnen.', 'early_at', pg_temp.berlin('2027-03-01 08:00'),
    'locale', 'de', 'visitor_name', 'Vera Besucherin', 'visitor_email', 'vera@example.org', 'agreed_at', pg_temp.berlin('2027-03-01 08:00'),
    'contract_at', pg_temp.berlin('2027-03-01 08:00'), 'withdraw_until', pg_temp.berlin('2027-03-16 00:00'), 'withdrawn_at', null),
  'keeps what was shown: the service with its description, words, place, price, trader, terms, the consent with the name in it, the contract and the end of the right');
select is((pg_temp.agreement('now')).reference, pg_temp.ref('now'), 'under the booking''s number');
select is((select n.snapshot -> 'agreement' from public.booking_notifications n where n.booking_id = pg_temp.id('now') and n.kind = 'confirmation'),
  (select jsonb_build_object('username', a.username, 'description', a.service_description, 'withdrawal', 'standard', 'priceCents', 6000, 'currency', 'EUR', 'trader', a.trader,
    'terms', a.terms, 'earlyText', a.early_text, 'earlyAt', a.early_at, 'contractAt', a.contract_at, 'withdrawUntil', a.withdraw_until,
    'withdrawnAt', null) from pg_temp.agreement('now') a), 'and the confirmation says all of it');
select ok((select not n.snapshot ? 'agreement' from public.booking_notifications n where n.booking_id = pg_temp.id('now') and n.kind = 'owner_new'),
  'the creator''s e-mail does not');
select is(public.booking_for_manage(pg_temp.id('now'), 1::smallint) -> 'agreement', jsonb_build_object('withdrawal', 'standard',
    'contract_at', pg_temp.berlin('2027-03-01 08:00'), 'withdraw_until', pg_temp.berlin('2027-03-16 00:00'), 'withdrawn_at', null),
  '"Dein Termin" is told which right there is and until when');
select pg_temp.book('free', 'lena', 'Gespräch', 30, '2027-03-03 12:00');
select is((select count(*)::int from public.booking_agreements a where a.booking_id = pg_temp.id('free')), 0, 'a free booking keeps nothing of the kind');
select is(public.booking_for_manage(pg_temp.id('free'), 1::smallint) -> 'agreement', 'null'::jsonb, 'and says so');
select ok((select not n.snapshot ? 'agreement' from public.booking_notifications n where n.booking_id = pg_temp.id('free') and n.kind = 'confirmation'),
  'its confirmation is the one of before');
select pg_temp.book('fun', 'lena', 'Workshop', 60, '2027-03-03 14:00');
select is((select array[a.withdrawal, a.notice_version, a.early_text, a.early_at::text, a.withdraw_until::text, a.contract_at::text]
    from pg_temp.agreement('fun') a), array['leisure', null, null, null, null, pg_temp.berlin('2027-03-01 08:00')::text],
  'where there is no right to withdraw there is no notice, no consent and no end; the contract is dated');
select pg_temp.book('film', 'lena', 'Reparatur', 60, '2027-03-03 16:00', 'rosa@example.org');
select is((select a.withdrawal || ' ' || a.place from pg_temp.agreement('film') a), 'urgent Hausbesuch, München', 'an urgent repair at home');
select is((pg_temp.agreement('film')).service_description, null, 'a service without a description has none there either');
savepoint described;
update public.booking_services set description = 'Neu' where title = 'Massage';
select is((select array[a.service_description, public.booking_snapshot(b, 'reminder', 'visitor') #>> '{agreement,description}'] from pg_temp.agreement('now') a, pg_temp.booking('now') b),
  array_fill(E'Ganzkörper, mit warmem Öl.\nBitte ein Handtuch mitbringen.'::text, array[2]), 'another description afterwards changes nothing in what was agreed');
rollback to savepoint described;

-- A hold with a code, and a request: the contract comes with the confirmation.
select pg_temp.book('code', 'lena', 'Massage', 60, '2027-03-04 10:00', 'cora@example.org', '{"escalate": true}');
select is((select array[pg_temp.status('code'), a.contract_at::text, a.withdraw_until::text] from pg_temp.agreement('code') a),
  array['pending_code', null, null], 'a hold with a code is agreed, but no contract yet');
select pg_temp.clock('2027-03-01 08:05');
select public.booking_code(pg_temp.id('code'), 'confirm', (select n.snapshot ->> 'code' from public.booking_notifications n
  where n.booking_id = pg_temp.id('code') and n.kind = 'code'));
select is((select array[pg_temp.status('code'), a.contract_at::text, a.withdraw_until::text] from pg_temp.agreement('code') a),
  array['confirmed', pg_temp.berlin('2027-03-01 08:05')::text, pg_temp.berlin('2027-03-16 00:00')::text], 'the code makes it one');
select is((select n.snapshot #>> '{agreement,contractAt}' from public.booking_notifications n where n.booking_id = pg_temp.id('code')
  and n.kind = 'confirmation')::timestamptz, pg_temp.berlin('2027-03-01 08:05'), 'and the confirmation already knows it');
select pg_temp.clock('2027-03-01 08:00');
select pg_temp.book('ask', 'lena', 'Anfrage', 45, '2027-03-04 12:00', 'rosa@example.org');
select is((select array[pg_temp.status('ask'), a.contract_at::text] from pg_temp.agreement('ask') a), array['requested', null], 'a request is none yet');
-- The address's cap across Linkyo is reached: the confirmation of a paid booking is written all the same.
insert into public.booking_limits (key, scope, at) select pg_temp.hex('global:rosa@example.org'), 'booking_email', public.booking_clock() from generate_series(1, 10);
select pg_temp.clock('2027-03-02 07:00');
insert into public.booking_limits (key, scope, at) select pg_temp.hex('global:rosa@example.org'), 'booking_email', public.booking_clock() from generate_series(1, 10);
select pg_temp.keep('ask-yes', public.booking_owner_decide(pg_temp.uid('lena'), pg_temp.id('ask'), true));
select is((select array[pg_temp.status('ask'), a.contract_at::text, a.withdraw_until::text] from pg_temp.agreement('ask') a),
  array['confirmed', pg_temp.berlin('2027-03-02 07:00')::text, pg_temp.berlin('2027-03-17 00:00')::text], 'accepted a day later, the contract and the 14 days begin then');
select is(array[pg_temp.of('ask-yes') ->> 'mailed', (select n.snapshot #>> '{agreement,withdrawal}' from public.booking_notifications n
    where n.booking_id = pg_temp.id('ask') and n.kind = 'confirmation')], array['true', 'standard'],
  'and the confirmation goes out over the address''s daily cap');
select pg_temp.clock('2027-03-01 08:00');
select is((select count(*)::int from public.booking_limits l where l.key = pg_temp.hex('global:rosa@example.org') and l.at >= pg_temp.berlin('2027-03-02 00:00')), 10,
  'which it did not raise');

-- ── Until when ──────────────────────────────────────────────────────────────────────────────
select is(public.booking_withdraw_until(pg_temp.berlin(contract)), pg_temp.berlin(ends), what)
  from (values
    ('2027-03-01 08:00', '2027-03-16 00:00', 'the day of the contract does not count; 14 days later the whole day is left'),
    ('2027-03-01 00:00', '2027-03-16 00:00', 'the first moment of a day belongs to it'),
    ('2027-03-01 23:59', '2027-03-16 00:00', 'and the last'),
    ('2027-04-17 10:00', '2027-05-04 00:00', 'a Saturday that is a holiday too moves it to Monday'),
    ('2027-02-13 10:00', '2027-03-02 00:00', 'a Saturday moves it to Monday'),
    ('2027-02-20 10:00', '2027-03-10 00:00', 'and past a holiday that only Berlin and Mecklenburg-Vorpommern have'),
    ('2027-12-10 10:00', '2027-12-25 00:00', '24 December is a working day'),
    ('2026-12-11 10:00', '2026-12-29 00:00', 'Christmas and the weekend after it are none'),
    ('2027-08-01 10:00', '2027-08-17 00:00', 'Mariä Himmelfahrt, a Sunday in 2027'),
    ('2028-08-01 10:00', '2028-08-17 00:00', 'a holiday kept in parts of Bavaria counts'),
    ('2027-03-14 10:00', '2027-03-31 00:00', 'Easter, over the change to summer time')) t (contract, ends, what);
select is(public.booking_withdraw_until(null), null, 'without a contract there is no end');

-- ── Moving keeps what was agreed ────────────────────────────────────────────────────────────
savepoint moves;
update public.booking_service_options set price_cents = 9900 where id = pg_temp.opt('lena', 'Massage', 60);
update public.booking_services set title = 'Wohlfühlmassage', currency = 'CHF' where title = 'Massage' and profile_id = pg_temp.uid('lena');
select public.booking_visitor_reschedule(pg_temp.id('now'), 1::smallint, pg_temp.berlin('2027-03-08 10:00'), null, gen_random_uuid(), repeat('a', 64));
select is((select array[b.service_title, b.price_cents::text, b.currency, b.starts_at::text] from pg_temp.booking('now') b),
  array['Massage', '6000', 'EUR', pg_temp.berlin('2027-03-08 10:00')::text], 'the visitor''s move keeps the agreed service, price and currency');
select is((select array[a.starts_at::text, a.withdraw_until::text] from pg_temp.agreement('now') a),
  array[pg_temp.berlin('2027-03-08 10:00')::text, pg_temp.berlin('2027-03-16 00:00')::text], 'the agreement takes the new time, the end of the right stays');
select public.booking_owner_move(pg_temp.uid('lena'), pg_temp.id('now'), pg_temp.berlin('2027-03-09 10:00'), null, gen_random_uuid());
select is((select array[b.service_title, b.price_cents::text, b.starts_at::text] from pg_temp.booking('now') b),
  array['Massage', '6000', pg_temp.berlin('2027-03-09 10:00')::text], 'so does the creator''s');
select is(pg_temp.error_of(format('select public.booking_owner_move(%L, %L, %L, %L, gen_random_uuid())', pg_temp.uid('lena'), pg_temp.id('now'),
  pg_temp.berlin('2027-03-10 10:00'), pg_temp.opt('lena', 'Workshop', 60))), 'P0001 linkyo:agreed', 'who cannot move it to another service');
update public.booking_service_options set minutes = 75 where id = pg_temp.opt('lena', 'Wohlfühlmassage', 60);
select is(pg_temp.error_of(format('select public.booking_owner_move(%L, %L, %L, null, gen_random_uuid())', pg_temp.uid('lena'), pg_temp.id('now'),
  pg_temp.berlin('2027-03-10 10:00'))), 'P0001 linkyo:agreed', 'nor to another duration');
select is(pg_temp.error_of(format('select public.booking_visitor_reschedule(%L, 1::smallint, %L, null, gen_random_uuid(), repeat(''b'', 64))', pg_temp.id('now'),
  pg_temp.berlin('2027-03-10 10:00'))), 'P0001 linkyo:option', 'and a visitor whose option has another duration by now cannot either');
rollback to savepoint moves;

-- The cut-off is the agreed one, whatever the settings say since.
/** Until when the visitor may cancel: what "Dein Termin" shows, what the e-mails say, and what cancelling and moving do at `moment`. */
create function pg_temp.until(name text, moment text) returns text
language plpgsql as $$
declare
  answer text;
begin
  begin
    perform pg_temp.clock(moment);
    answer := concat_ws(', ', to_char((public.booking_for_manage(pg_temp.id(name), 1::smallint) ->> 'cancel_until')::timestamptz at time zone 'Europe/Berlin', 'DD HH24:MI'),
      (select public.booking_snapshot(b, 'reminder', 'visitor') #>> '{owner,cancelUntilMinutes}' from pg_temp.booking(name) b),
      split_part(pg_temp.error_of(format('select public.booking_visitor_cancel(%L, 1::smallint, null, null)', pg_temp.id(name))), ' ', 2));
    raise exception 'back';
  exception when raise_exception then
    return coalesce(answer, sqlerrm);
  end;
end;
$$;
savepoint cutoffs;
update public.booking_settings set cancel_until_minutes = 2880 where profile_id = pg_temp.uid('lena');
select is(array[pg_temp.until('now', '2027-03-01 10:01'), pg_temp.until('now', '2027-03-02 10:00'), pg_temp.until('now', '2027-03-02 10:01')],
  array['02 10:00, 1440, ', '02 10:00, 1440, ', '02 10:00, 1440, linkyo:cutoff'], 'a longer cut-off set later does not hold for a paid booking of before');
select is(pg_temp.until('free', '2027-03-01 12:01'), '01 12:00, 2880, linkyo:cutoff', 'a free one follows the settings');
select pg_temp.clock('2027-03-01 10:01');
select lives_ok(format('select public.booking_visitor_reschedule(%L, 1::smallint, %L, null, gen_random_uuid(), repeat(''a'', 64))', pg_temp.id('now'),
  pg_temp.berlin('2027-03-08 10:00')), 'and it can still be moved');
update public.booking_settings set cancel_until_minutes = 0 where profile_id = pg_temp.uid('lena');
select is(pg_temp.until('fun', '2027-03-02 14:01'), '02 14:00, 1440, linkyo:cutoff', 'a shorter one does not either');
rollback to savepoint cutoffs;
select pg_temp.clock('2027-03-01 08:00');

savepoint corrected;
select public.booking_email_correct(pg_temp.id('now'), 1::smallint, 'vera.neu@example.org', pg_temp.hex('account:neu'), pg_temp.hex('global:neu'));
select is((pg_temp.agreement('now')).visitor_email::text, 'vera.neu@example.org', 'a corrected address goes into the agreement');
rollback to savepoint corrected;

-- ── Withdrawing: what a sure declaration does ───────────────────────────────────────────────
select is(pg_temp.error_of(format('select pg_temp.withdraw(''x'', %L)', f.fields)), 'P0001 linkyo:invalid ' || f.detail, 'refused: ' || f.what)
  from (values ('{"name": "  "}'::jsonb, 'name', 'no name'), (jsonb_build_object('name', repeat('a', 121)), 'name', 'a name of 121 characters'),
    ('{"contract": ""}', 'contract', 'no appointment'), (jsonb_build_object('contract', repeat('a', 501)), 'contract', '501 characters on it'),
    (jsonb_build_object('creator', repeat('a', 201)), 'creator', '201 on the creator'), ('{"email": "vera"}', 'email', 'no address'), ('{"email": "<vera@example.org>"}', 'email', 'an address in angle brackets'),
    ('{"key": null}', 'input', 'no key'), ('{"hash": "abc"}', 'input', 'no hash'), ('{"email_key": null}', 'input', 'no check value of the address'),
    ('{"manage_id": "abc"}', 'input', 'a link that is none')) f (fields, detail, what);

select pg_temp.withdraw('w-now', pg_temp.link('now') || '{"contract": "Massage, 3. März"}');
select is(pg_temp.took('w-now'), 'sure cancelled', 'with the personal link it is sure, and the booking ends');
select is((select array[b.status, b.sequence::text, b.cancelled_at::text, b.expires_at::text] from pg_temp.booking('now') b),
  array['cancelled_visitor', '1', pg_temp.berlin('2027-03-01 08:00')::text, null], 'as when the visitor cancels');
select is(pg_temp.events('now'), 'visitor created, visitor cancelled, visitor withdrawn', 'the history says that it was a withdrawal');
select is((pg_temp.agreement('now')).withdrawn_at, pg_temp.berlin('2027-03-01 08:00'), 'the agreement when');
select is((select string_agg(n.kind || ' ' || n.state, ', ' order by n.kind) from public.booking_notifications n where n.booking_id = pg_temp.id('now')),
  'confirmation superseded, owner_new superseded, reminder superseded', 'nothing that waited is sent any more, and no e-mail of a cancellation is written');
select is(pg_temp.mails('w-now'), 'typed vera@example.org, owner lena@wd.example', 'the visitor and the creator each get one e-mail');
select is((select array_agg(distinct n.profile_id::text || ' ' || n.state || ' ' || (n.due_at = public.booking_clock()) || ' ' || (n.expires_at - n.due_at) || ' '
      || (n.claim::text = pg_temp.of('w-now') ->> 'claim') || ' ' || (n.claimed_until - n.due_at) || ' ' || coalesce(n.booking_id::text, 'no booking'))
    from public.booking_notifications n where n.dedupe_key like 'withdrawal:%'),
  array[pg_temp.uid('lena') || ' queued true 7 days true 00:02:00 no booking'],
  'due now, held by this request, tried for 7 days, and not tied to the booking');
select is(pg_temp.of('w-now') - 'id' - 'claim' - 'notifications', jsonb_build_object('receivedAt', pg_temp.berlin('2027-03-01 08:00'),
    'name', 'Vera Besucherin', 'contract', 'Massage, 3. März', 'creator', null, 'email', 'vera@example.org', 'mailed', true, 'state', 'cancelled',
    'named', true, 'contact', jsonb_build_object('name', 'Lena Muster', 'email', 'lena@legal.example', 'phone', '030 1234567')),
  'the answer repeats the declaration, when it arrived, that the appointment is cancelled, and whom to turn to');
select is((select array_agg(n ->> 'kind' || ' ' || (n ->> 'recipient')) from jsonb_array_elements(pg_temp.of('w-now') -> 'notifications') n),
  array['withdrawal visitor', 'owner_withdrawal owner'], 'and hands over both e-mails');
select is((select jsonb_build_object('w', m #> '{withdrawal,outcome}', 's', m #> '{withdrawal,stays}', 'seq', m #> '{booking,sequence}', 'st', m #> '{booking,status}',
    'who', m #> '{owner,displayName}', 'c', m #> '{contact,phone}', 'l', m -> 'locale') from pg_temp.mail('w-now', 'typed') m),
  '{"w": "cancelled", "s": false, "seq": 1, "st": "cancelled_visitor", "who": "Lena Studio", "c": "030 1234567", "l": "de"}'::jsonb,
  'the visitor''s has the booking as it is now');
select is((select jsonb_build_object('w', m #> '{withdrawal,outcome}', 'r', m #> '{withdrawal,refundBy}', 'ref', m #> '{withdrawal,reference}', 'd', m -> 'dashboard',
    'v', m #> '{visitor,email}') from pg_temp.mail('w-now', 'owner') m),
  jsonb_build_object('w', 'cancelled', 'r', '2027-03-15', 'ref', pg_temp.ref('now'), 'd', true, 'v', 'vera@example.org'),
  'the creator''s says by when to pay back, 14 days later');
select pg_temp.book('again', 'lena', 'Massage', 60, '2027-03-03 10:00', 'cora@example.org');
select is(pg_temp.status('again'), 'confirmed', 'the time is free again');
select is(public.booking_for_manage(pg_temp.id('now'), 1::smallint) #>> '{agreement,withdrawn_at}' is not null, true, '"Dein Termin" knows it');

-- The job takes over what the request did not send.
savepoint outbox;
create function pg_temp.claimed() returns text
language sql as $$
  select string_agg(c.kind || ' ' || c.recipient, ', ' order by c.kind) from public.booking_notifications_claim(100, 60, true) c
    where c.kind in ('withdrawal', 'owner_withdrawal');
$$;
select is(pg_temp.claimed(), null, 'the request holds its two e-mails');
select ok((select bool_and(public.booking_notification_start(n.id, (pg_temp.of('w-now') ->> 'claim')::uuid, 'Betreff', 10)) from public.booking_notifications n
  where n.dedupe_key like 'withdrawal:' || pg_temp.id('w-now') || ':%'), 'and may send them');
select pg_temp.clock('2027-03-01 08:02:01');
select is(pg_temp.claimed(), 'owner_withdrawal owner, withdrawal visitor', 'after two minutes the job takes them');
select ok((select bool_and(n.unsettled_at is not null) from public.booking_notifications n where n.dedupe_key like 'withdrawal:' || pg_temp.id('w-now') || ':%'),
  'and first asks whether they went out');
select pg_temp.clock('2027-03-08 07:59:59');
select is(pg_temp.claimed(), 'owner_withdrawal owner, withdrawal visitor', 'it tries for 7 days');
select pg_temp.clock('2027-03-08 08:01');
select pg_temp.claimed();
select is((select array_agg(distinct n.state || ' ' || n.snapshot) from public.booking_notifications n where n.dedupe_key like 'withdrawal:' || pg_temp.id('w-now') || ':%'),
  array['unknown {}'], 'then no more');
rollback to savepoint outbox;

-- The same form twice, another form for the same booking, another person's try.
select pg_temp.keep('form', jsonb_build_object('key', gen_random_uuid(), 'hash', repeat('1', 64), 'contract', 'Ein Termin', 'name', 'Tom', 'email', 'tom@example.org'));
select pg_temp.withdraw('t1', pg_temp.of('form'));
select pg_temp.withdraw('t2', pg_temp.of('form'));
select is(pg_temp.of('t2'), pg_temp.of('t1') || '{"claim": null, "notifications": []}', 'the same form sent twice is one declaration with one answer');
select pg_temp.withdraw('t3', pg_temp.of('form') || jsonb_build_object('hash', repeat('2', 64), 'name', 'Tom Tester'));
select isnt(pg_temp.id('t3'), pg_temp.id('t1'), 'the same form with corrected words is a new one');
select is((select count(*)::int from public.booking_withdrawals w where w.request_key = (pg_temp.of('form') ->> 'key')::uuid), 2, 'both are kept');
select pg_temp.clock('2027-03-02 09:00');
select pg_temp.withdraw('w-link2', pg_temp.link('now'));
select pg_temp.withdraw('w-number2', jsonb_build_object('contract', pg_temp.ref('now')));
select is(array[pg_temp.id('w-link2'), pg_temp.id('w-number2')], array[pg_temp.id('w-now'), pg_temp.id('w-now')],
  'a second one for the same booking, by link or by number, gets the first one''s answer');
select is(array[pg_temp.of('w-link2') ->> 'receivedAt', pg_temp.of('w-link2') ->> 'state', pg_temp.of('w-number2') ->> 'state']::text[],
  array[pg_temp.of('w-now') ->> 'receivedAt', 'cancelled', null], 'with the time of the first; only the link tells how the appointment stands');
select is(pg_temp.events('now'), 'visitor created, visitor cancelled, visitor withdrawn', 'and changes nothing');
select pg_temp.clock('2027-03-01 08:00');

-- By number and address.
/** Books an hour with Lena, writes `words` with its number for {n}, and says what happened. */
create function pg_temp.by_number(words text, email text default 'nora@example.org', fields jsonb default '{}'::jsonb) returns text
language plpgsql as $$
declare
  answer text;
begin
  begin
    perform pg_temp.book('n', 'lena', 'Massage', 60, '2027-03-05 10:00', 'nora@example.org');
    perform pg_temp.withdraw('n-w', jsonb_build_object('contract', replace(replace(replace(words, '{n}', pg_temp.ref('n')),
      '{low}', lower(pg_temp.ref('n'))), '{bare}', replace(pg_temp.ref('n'), '-', '')), 'email', email) || fields);
    answer := pg_temp.took('n-w') || ', ' || pg_temp.status('n') || ', ' || coalesce(pg_temp.of('n-w') ->> 'state', 'no word on it') || ', '
      || pg_temp.mails('n-w');
    raise exception 'back';
  exception when raise_exception then
    return coalesce(answer, sqlerrm);
  end;
end;
$$;
select is(pg_temp.by_number(words, address), 'sure cancelled, cancelled_visitor, no word on it, typed nora@example.org, owner lena@wd.example', what)
  from (values ('Buchung {n}', 'nora@example.org', 'a number with the address of its booking is sure'),
    ('{low} bitte', 'nora@example.org', 'in small letters'), ('{bare}', 'nora@example.org', 'without the dash'),
    ('{n}', 'Nora@Example.org ', 'the address in any case')) t (words, address, what);
select is(pg_temp.by_number('{n}', 'other@example.org'), 'unsure unmatched, confirmed, no word on it, typed other@example.org, owner lena@wd.example',
  'with another address it is passed on, and the booking stays');
select is(array(select public.booking_numbers(words)::text from unnest(array['LY-7K3M9Q', 'ly 7k3 m9q', 'LY7K3M9Q.', 'Nr. LY–OIL234 oder LY-123ABC', 'only 12',
    'LY-7K3', '', 'LY-٧K٣M٩Q']) words),
  array['{LY-7K3M9Q}', '{LY-7K3M9Q}', '{LY-7K3M9Q}', '{LY-011234,LY-123ABC}', '{}', '{}', '{}', '{LY-7K3M9Q}'],
  'a number is read as people type it: O as 0, I and L as 1, with spaces, other dashes or Arabic digits');
select is(cardinality(public.booking_numbers((select string_agg('LY' || lpad(i::text, 6, '0'), '') from generate_series(1, 60) i))), 10, 'at most ten in one text');
select is(public.booking_numbers(repeat('really nice, ', 30) || 'ly2222 LY-7K3M9Q') @> '{LY-7K3M9Q}', true, 'a number that is written as one is among them');

-- What the booking looks like decides.
/** Books with Lena, runs `steps`, withdraws by link at `moment`, and says what happened. */
create function pg_temp.after(steps text, moment text default '2027-03-01 08:10', service text default 'Massage', minutes integer default 60,
  extra jsonb default '{}'::jsonb) returns text
language plpgsql as $$
declare
  answer text;
begin
  begin
    perform pg_temp.book('a', 'lena', service, minutes, '2027-03-05 10:00', 'nora@example.org', extra);
    if steps <> '' then
      execute replace(steps, '{id}', quote_literal(pg_temp.id('a')));
    end if;
    perform pg_temp.clock(moment);
    perform pg_temp.withdraw('a-w', pg_temp.link('a'));
    answer := pg_temp.took('a-w') || ', ' || coalesce(pg_temp.status('a'), 'gone') || ', ' || coalesce(pg_temp.of('a-w') ->> 'state', 'no word on it')
      || ', ' || pg_temp.mails('a-w');
    raise exception 'back';
  exception when raise_exception then
    return coalesce(answer, sqlerrm);
  end;
end;
$$;
select is(pg_temp.after(''), 'sure cancelled, cancelled_visitor, cancelled, typed vera@example.org, booking nora@example.org, owner lena@wd.example',
  'by link with another address, both addresses get the receipt');
create function pg_temp.does(steps text, moment text, service text, minutes integer, extra jsonb) returns text
language sql as $$ select split_part(x, ', typed', 1) from pg_temp.after(steps, moment, service, minutes, extra) x; $$;
select is(pg_temp.does(steps, moment, service, minutes, extra), answer, what)
  from (values
    ('', '2027-03-01 08:10', 'Anfrage', 45, '{}'::jsonb, 'sure cancelled, cancelled_visitor, cancelled', 'a request that waits is taken back'),
    ($$select public.booking_owner_decide(pg_temp.uid('lena'), {id}, true)$$, '2027-03-01 08:00', 'Anfrage', 45, '{}',
      'sure cancelled, cancelled_visitor, cancelled', 'one accepted in the same moment too'),
    ($$select public.booking_owner_move(pg_temp.uid('lena'), {id}, pg_temp.berlin('2027-03-20 10:00'), null, gen_random_uuid())$$, '2027-03-12 10:00', 'Massage', 60, '{}',
      'sure cancelled, cancelled_visitor, cancelled', 'one that was moved, inside the 14 days'),
    ($$select public.booking_owner_move(pg_temp.uid('lena'), {id}, pg_temp.berlin('2027-03-20 10:00'), null, gen_random_uuid())$$, '2027-03-15 23:59:59', 'Massage', 60, '{}',
      'sure cancelled, cancelled_visitor, cancelled', 'in the last second of the last day'),
    ($$select public.booking_owner_move(pg_temp.uid('lena'), {id}, pg_temp.berlin('2027-03-20 10:00'), null, gen_random_uuid())$$, '2027-03-16 00:00', 'Massage', 60, '{}',
      'sure recorded, confirmed, stays', 'in the first second after it the declaration is kept and passed on, the booking stays'),
    ('', '2027-03-05 09:59:59', 'Massage', 60, '{}', 'sure cancelled, cancelled_visitor, cancelled', 'a second before the start, whatever the creator''s cut-off says'),
    ('', '2027-03-05 10:00', 'Massage', 60, '{}', 'sure recorded, confirmed, no word on it', 'once it has begun nothing is cancelled'),
    ($$select public.bookings_tick()$$, '2027-03-05 12:00', 'Massage', 60, '{}', 'sure recorded, confirmed, no word on it', 'nor after it is over'),
    ($$update public.bookings set status = 'no_show', starts_at = pg_temp.berlin('2027-03-01 06:00'), ends_at = pg_temp.berlin('2027-03-01 07:00') where id = {id}$$,
      '2027-03-01 08:10', 'Massage', 60, '{}', 'sure recorded, no_show, no word on it', 'nor for somebody who did not come'),
    ($$select public.booking_visitor_cancel({id}, 1::smallint, null, null)$$, '2027-03-01 08:10', 'Massage', 60, '{}',
      'sure already, cancelled_visitor, cancelled', 'cancelled by the visitor before: it stands beside it'),
    ($$select public.booking_owner_cancel(pg_temp.uid('lena'), {id}, null)$$, '2027-03-01 08:10', 'Massage', 60, '{}',
      'sure already, cancelled_owner, cancelled', 'cancelled by the creator'),
    ($$select public.booking_owner_decide(pg_temp.uid('lena'), {id}, false)$$, '2027-03-01 08:10', 'Anfrage', 45, '{}',
      'sure already, declined, no word on it', 'declined'),
    ($$select public.booking_code({id}, 'release')$$, '2027-03-01 08:10', 'Massage', 60, '{"escalate": true}', 'sure already, expired, no word on it', 'expired'),
    ('', '2027-03-01 08:10', 'Workshop', 60, '{}', 'sure recorded, confirmed, stays', 'where the creator says there is no right, it is passed on and the booking stays'),
    ('', '2027-03-01 08:10', 'Gespräch', 30, '{}', 'sure recorded, confirmed, stays', 'the same for a free one'),
    ('', '2027-03-01 08:05', 'Massage', 60, '{"escalate": true}', 'sure cancelled, expired, cancelled', 'a hold with a code ends'))
    t (steps, moment, service, minutes, extra, answer, what);

-- One that changed nothing does not stand in the way of a later one for a new day.
savepoint later;
select pg_temp.book('late', 'lena', 'Massage', 60, '2027-03-02 12:00', 'nora@example.org');
select pg_temp.clock('2027-03-02 12:05');
select pg_temp.withdraw('late-1', pg_temp.link('late') || '{"email": "nora@example.org"}');
select pg_temp.withdraw('late-2', pg_temp.link('late') || '{"email": "nora@example.org"}');
select is(array[pg_temp.took('late-1'), (pg_temp.id('late-2') = pg_temp.id('late-1'))::text], array['sure recorded', 'true'],
  'once it has begun it is passed on, and a second one gets the first one''s answer');
select is((pg_temp.agreement('late')).withdrawn_at, timestamptz '2027-03-02 12:05 Europe/Berlin', 'and the agreement says when');
select public.booking_owner_move(pg_temp.uid('lena'), pg_temp.id('late'), pg_temp.berlin('2027-03-10 10:00'), null, gen_random_uuid());
select pg_temp.clock('2027-03-04 09:00');
select pg_temp.withdraw('late-3', pg_temp.link('late') || '{"email": "nora@example.org"}');
select is(array[pg_temp.took('late-3'), pg_temp.status('late'), pg_temp.of('late-3') ->> 'state', pg_temp.of('late-3') ->> 'receivedAt', pg_temp.mails('late-3')],
  array['sure cancelled', 'cancelled_visitor', 'cancelled', to_jsonb(pg_temp.berlin('2027-03-04 09:00')) #>> '{}', 'typed nora@example.org, owner lena@wd.example'],
  'the creator moved it to a new day: the next one counts, with its own time and its own e-mails');
select is((pg_temp.agreement('late')).withdrawn_at, timestamptz '2027-03-04 09:00 Europe/Berlin', 'and the agreement carries the day of the one that ended it');
select pg_temp.withdraw('late-4', jsonb_build_object('contract', pg_temp.ref('late'), 'email', 'nora@example.org'));
select is(pg_temp.id('late-4'), pg_temp.id('late-3'), 'and answers what comes after it');
select is((select count(*)::int from public.booking_withdrawals w where w.booking_id = pg_temp.id('late') and w.sure), 2, 'both are kept');
rollback to savepoint later;
select pg_temp.clock('2027-03-01 08:00');

-- A hold: no code brings it back, and the creator, who never heard of it, hears nothing.
select pg_temp.book('hold', 'lena', 'Massage', 60, '2027-03-05 10:00', 'nora@example.org', '{"escalate": true}');
select pg_temp.keep('hold-code', to_jsonb((select n.snapshot ->> 'code' from public.booking_notifications n where n.booking_id = pg_temp.id('hold') and n.kind = 'code')));
select pg_temp.withdraw('hold-w', pg_temp.link('hold') || '{"email": "nora@example.org"}');
select is(public.booking_code(pg_temp.id('hold'), 'confirm', pg_temp.of('hold-code') #>> '{}') ->> 'ok', 'false', 'the code typed afterwards confirms nothing');
select is(array[pg_temp.status('hold'), pg_temp.mails('hold-w'), (select (w.done_at is not null)::text from public.booking_withdrawals w where w.id = pg_temp.id('hold-w'))],
  array['expired', 'typed nora@example.org', 'true'], 'the hold has ended, only the visitor gets an e-mail, and nothing is left to do');
select is(pg_temp.events('hold'), 'visitor created, visitor expired, visitor withdrawn', 'as when the visitor lets it go');

-- The other order of the same moment: withdrawn first, the creator's decision finds nothing to decide.
select pg_temp.book('race', 'lena', 'Anfrage', 45, '2027-03-05 10:00', 'nora@example.org');
select pg_temp.withdraw('race-w', pg_temp.link('race') || '{"email": "nora@example.org"}');
select is(public.booking_owner_decide(pg_temp.uid('lena'), pg_temp.id('race'), true) ->> 'decided', 'false', 'a request withdrawn first can no longer be accepted');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('race') and n.kind = 'confirmation'), 0, 'and no confirmation goes out');
select is(array[(pg_temp.agreement('race')).contract_at::text, pg_temp.status('race')], array[null, 'cancelled_visitor'], 'there never was a contract');

-- A booking the creator entered has no agreement: passed on, never cancelled.
select pg_temp.keep('entry', public.booking_owner_add(pg_temp.uid('lena'), jsonb_build_object('option_id', pg_temp.opt('lena', 'Massage', 60),
  'starts_at', pg_temp.berlin('2027-03-06 10:00'), 'name', 'Nora', 'email', 'nora@example.org', 'email_hmac', pg_temp.hex('account:nora@example.org'),
  'global_hmac', pg_temp.hex('global:nora@example.org'), 'idempotency_key', gen_random_uuid(), 'override', true)));
select pg_temp.withdraw('entry-w', jsonb_build_object('contract', (select b.reference from public.bookings b where b.id = pg_temp.id('entry')), 'email', 'nora@example.org'));
select is(array[pg_temp.took('entry-w'), pg_temp.status('entry')], array['sure recorded', 'confirmed'], 'an entry of the creator stays');

-- ── Not sure: whose number, which creator ───────────────────────────────────────────────────
select pg_temp.book('l1', 'lena', 'Massage', 60, '2027-03-08 10:00', 'nora@example.org');
select pg_temp.book('l2', 'lena', 'Massage', 60, '2027-03-08 12:00', 'nora@example.org');
select pg_temp.book('k1', 'kim', 'Massage', 60, '2027-03-08 10:00', 'nora@example.org');
/** For whom a declaration is: the account's name or 'nobody', whether a booking is named, and what became of the bookings. */
create function pg_temp.goes(fields jsonb) returns text
language plpgsql as $$
declare
  answer text;
begin
  begin
    perform pg_temp.withdraw('g', fields);
    select concat_ws(', ', pg_temp.took('g'), coalesce(p.username::text, 'nobody'), coalesce(w.reference, 'no number')) into answer
      from public.booking_withdrawals w left join public.profiles p on p.id = w.profile_id where w.id = pg_temp.id('g');
    raise exception 'back';
  exception when raise_exception then
    return coalesce(answer, sqlerrm);
  end;
end;
$$;
select is(pg_temp.goes('{"email": "nora@example.org"}'), 'unsure unmatched, lena-wd, no number', 'without a number it goes to the creator whose page the form was opened for');
select is(pg_temp.goes(jsonb_build_object('email', 'nora@example.org', 'contract', pg_temp.ref('l1') || ' und ' || pg_temp.ref('l2'))),
  'unsure unmatched, lena-wd, no number', 'two numbers are passed on as one text, though the address fits both');
select is(pg_temp.goes(jsonb_build_object('email', 'nora@example.org', 'contract', pg_temp.ref('l1') || ' und ' || pg_temp.ref('k1'), 'handle', 'kim-wd')),
  'unsure unmatched, kim-wd, no number', 'numbers of two creators leave the page''s name to decide');
select is(pg_temp.goes(jsonb_build_object('email', 'other@example.org', 'contract', pg_temp.ref('k1'))),
  'unsure unmatched, kim-wd, ' || pg_temp.ref('k1'), 'a number goes to its creator, whatever name the form had');
select is(pg_temp.goes(jsonb_build_object('email', 'nora@example.org', 'contract', pg_temp.ref('k1'))),
  'sure cancelled, kim-wd, ' || pg_temp.ref('k1'), 'and is sure with its address');
select is(pg_temp.goes(pg_temp.link('l1') || jsonb_build_object('contract', 'nicht ' || pg_temp.ref('l1') || ', sondern ' || pg_temp.ref('l2'))),
  'unsure unmatched, lena-wd, no number', 'the link of one booking and the number of another in the text: not sure');
select is(pg_temp.goes(pg_temp.link('l1') || jsonb_build_object('contract', pg_temp.ref('l2'), 'email', 'nora@example.org')),
  'sure cancelled, lena-wd, ' || pg_temp.ref('l2'), 'only the other number, with its address: that one');
select is(pg_temp.goes(pg_temp.link('l1') || '{"manage_version": 2, "email": "nora@example.org"}'), 'unsure unmatched, lena-wd, no number',
  'a link that no longer counts is as if there were none');
select is(array(select pg_temp.goes(jsonb_build_object('creator', c, 'handle', null)) from unnest(array['@kim-wd', 'https://linkyo.app/de/kim-wd?x=1', 'Kim-WD', 'Kim Muster',
    'someone-else']) c),
  array['unsure unmatched, kim-wd, no number', 'unsure unmatched, kim-wd, no number', 'unsure unmatched, kim-wd, no number', 'unsure unmatched, nobody, no number',
    'unsure unmatched, nobody, no number'], 'the creator is read from a name or an address; anything else is for nobody');
select is(pg_temp.goes('{"creator": "Kim Muster", "handle": "lena-wd"}'), 'unsure unmatched, nobody, no number', 'what the visitor typed counts, not the page''s name');
select is(pg_temp.goes('{"creator": "https://another-host.example/kim-wd", "handle": "lena-wd"}'), 'unsure unmatched, nobody, no number', 'a host this file does not know leads to nobody');
select is(pg_temp.goes('{"creator": "https://another-host.example/kim-wd", "creator_handle": "kim-wd", "handle": "lena-wd"}'), 'unsure unmatched, kim-wd, no number',
  'unless the server, which knows its hosts, says whose page it is');
select is(pg_temp.goes('{"creator_handle": "kim-wd", "handle": "lena-wd"}'), 'unsure unmatched, lena-wd, no number', 'and only for what the visitor typed');

-- The answer never says whether a booking was found.
select pg_temp.withdraw('blind-1', jsonb_build_object('email', 'x1@example.org', 'contract', pg_temp.ref('l1')));
select pg_temp.withdraw('blind-2', jsonb_build_object('email', 'x1@example.org', 'contract', 'LY-ZZZZZZ'));
select is(pg_temp.of('blind-1') - array['id', 'claim', 'notifications', 'contract'], pg_temp.of('blind-2') - array['id', 'claim', 'notifications', 'contract'],
  'a number with a wrong address and one that does not exist get the same answer');
select is(pg_temp.mail('blind-1', 'typed') - 'withdrawal', pg_temp.mail('blind-2', 'typed') - 'withdrawal', 'and the same receipt');
select is((pg_temp.mail('blind-1', 'typed') -> 'withdrawal') - array['id', 'contract'], (pg_temp.mail('blind-2', 'typed') -> 'withdrawal') - array['id', 'contract'],
  'down to its details');
select is(pg_temp.status('l1'), 'confirmed', 'the booking stays');
select is((select jsonb_build_object('s', m #> '{withdrawal,sure}', 'o', m #> '{withdrawal,outcome}', 'b', m -> 'booking', 'ref', m #> '{withdrawal,reference}')
    from pg_temp.mail('blind-1', 'owner') m), jsonb_build_object('s', false, 'o', null, 'b', null, 'ref', pg_temp.ref('l1')),
  'the creator''s e-mail names the number, not a booking');

-- The number of tries for one booking.
select pg_temp.withdraw('try-' || i, jsonb_build_object('email', 'try' || i || '@example.org', 'contract', pg_temp.ref('l2'))) from generate_series(1, 6) i;
select is((select count(*)::int from public.booking_limits l where l.scope = 'withdraw_number' and l.key = pg_temp.ref('l2')), 5, 'five wrong addresses for one number are counted');
select pg_temp.withdraw('try-right', jsonb_build_object('email', 'nora@example.org', 'contract', pg_temp.ref('l2')));
select is(array[pg_temp.took('try-right'), pg_temp.status('l2')], array['unsure unmatched', 'confirmed'], 'after them the right one is not sure either, that day');
select is((select array[w.booking_id::text, w.reference] from public.booking_withdrawals w where w.id = pg_temp.id('try-right')),
  array[pg_temp.id('l2')::text, pg_temp.ref('l2')], 'but the creator sees which booking the number belongs to');
select pg_temp.withdraw('try-link', pg_temp.link('l2') || '{"email": "nora@example.org"}');
select is(pg_temp.took('try-link'), 'sure cancelled', 'the personal link is sure all the same');
-- The number of tries with one address: texts with a number that is not one of its bookings.
savepoint guesses;
delete from public.booking_limits;
select pg_temp.book('l3', 'lena', 'Massage', 60, '2027-03-08 14:00', 'nora@example.org');
create function pg_temp.guess(name text, words text) returns void
language sql as $$ select pg_temp.withdraw(name, jsonb_build_object('email', 'nora@example.org', 'contract', words, 'ip_key', 'ip-guess')); $$;
select pg_temp.guess('no-number', 'Mein Termin am 8. März');
select is((select count(*)::int from public.booking_limits l where l.scope = 'withdraw_miss'), 0, 'words without a number are no try');
select pg_temp.guess('guess-' || i, 'LY-ZZZZ' || lpad(i::text, 2, '0')) from generate_series(1, 25) i;
select is(array[(select count(*) from public.booking_limits l where l.scope = 'withdraw_miss' and l.key = 'ip-guess:' || pg_temp.hex('global:nora@example.org')),
    (select count(*) from generate_series(1, 25) i where pg_temp.of('guess-' || i) ->> 'limit' = 'withdraw')], array[20::bigint, 6], 'twenty are counted, those that were refused too');
select pg_temp.guess('guess-hit', pg_temp.ref('l3'));
select is(array[pg_temp.of('guess-hit') ->> 'limit', pg_temp.status('l3')], array['withdraw', 'confirmed'], 'after them a right one from there gets the answer of the wrong ones');
savepoint guess_own;
select pg_temp.withdraw('guess-own', jsonb_build_object('email', 'nora@example.org', 'contract', pg_temp.ref('l3'), 'ip_key', 'ip-own'));
select is(array[pg_temp.took('guess-own'), pg_temp.status('l3')], array['sure cancelled', 'cancelled_visitor'],
  'from another connection the visitor withdraws as ever: nobody else can use up their tries');
rollback to savepoint guess_own;
select pg_temp.withdraw('guess-link', pg_temp.link('l3') || jsonb_build_object('email', 'nora@example.org', 'contract', pg_temp.ref('l3'), 'ip_key', 'ip-guess'));
select is(pg_temp.took('guess-link'), 'sure cancelled', 'the personal link is sure from everywhere');
rollback to savepoint guesses;

-- ── Names that change hands, pages that are closed ──────────────────────────────────────────
savepoint names;
update public.profiles set username = 'lena-neu' where id = pg_temp.uid('lena');
select is(pg_temp.goes('{}'), 'unsure unmatched, lena-neu, no number', 'the name a creator had when the booking was made still leads to them');
select is(pg_temp.goes('{"handle": "lena-neu"}'), 'unsure unmatched, lena-neu, no number', 'as the new one does');
update public.profiles set username = 'lena-wd' where id = pg_temp.uid('timo');
select is(pg_temp.goes('{}'), 'unsure unmatched, nobody, no number', 'taken by somebody else, the name leads to nobody');
select pg_temp.withdraw('two', '{"email": "two@example.org"}');
select is(array[pg_temp.of('two') ->> 'named', pg_temp.of('two') ->> 'contact', pg_temp.mails('two')], array['false', null, 'typed two@example.org, owner nobody'],
  'nobody is named, and the e-mail that would go to the creator waits for the server to fill in who gets it');
select is((select array[n.profile_id::text, n.snapshot ->> 'unknownCreator', n.snapshot ->> 'dashboard'] from public.booking_notifications n
    where n.dedupe_key = 'withdrawal:' || pg_temp.id('two') || ':owner'), array['00000000-0000-0000-0000-000000000000', 'true', 'false'], 'under no account');
select is(pg_temp.mail('two', 'typed') ->> 'unknownCreator', 'true', 'the receipt says so too');
select is(pg_temp.goes(jsonb_build_object('email', 'other@example.org', 'contract', pg_temp.ref('l1'))), 'unsure unmatched, lena-neu, ' || pg_temp.ref('l1'),
  'a number still finds its creator');
rollback to savepoint names;
select is(pg_temp.goes('{"handle": "timo-wd"}'), 'unsure unmatched, timo-wd, no number', 'somebody who never took bookings gets what is meant for them');

savepoint closed;
-- The e-mails of this day begin anew: how many a creator gets is told below.
delete from public.booking_limits;
create function pg_temp.lena_after(change text) returns text
language plpgsql as $$
declare
  answer text;
begin
  begin
    execute change;
    perform pg_temp.withdraw('c', pg_temp.link('l1') || '{"email": "nora@example.org"}');
    perform pg_temp.withdraw('c2', '{"email": "c2@example.org"}');
    answer := concat_ws(' | ', pg_temp.took('c'), pg_temp.of('c') #>> '{contact,name}', pg_temp.mail('c', 'owner') ->> 'dashboard', pg_temp.took('c2'),
      coalesce(pg_temp.of('c2') #>> '{contact,name}', 'no contact'), pg_temp.mails('c2'),
      public.public_page_extras('lena-wd') ->> 'withdraw');
    raise exception 'back';
  exception when raise_exception then
    return coalesce(answer, sqlerrm);
  end;
end;
$$;
select is(pg_temp.lena_after(change), answer, what)
  from (values
    ('select 1', 'sure cancelled | Lena Muster | true | unsure unmatched | Lena Muster | typed c2@example.org, owner lena@wd.example | true', 'open'),
    ($$update public.booking_settings set enabled = false where profile_id = pg_temp.uid('lena')$$,
      'sure cancelled | Lena Muster | true | unsure unmatched | Lena Muster | typed c2@example.org, owner lena@wd.example | true', 'bookings switched off'),
    ($$update public.sites set page = jsonb_set(page, '{profile,visibility,paused}', 'true') where profile_id = pg_temp.uid('lena')$$,
      'sure cancelled | Lena Muster | true | unsure unmatched | Lena Muster | typed c2@example.org, owner lena@wd.example | true', 'the page paused'),
    ($$insert into public.moderation_decisions (profile_id, username, action, block_id, ground, reason) values (pg_temp.uid('lena'), 'lena-wd', 'hide_block', 'profile.bookings', 'terms', 'A fixture of this test.')$$,
      'sure cancelled | Lena Muster | true | unsure unmatched | Lena Muster | typed c2@example.org, owner lena@wd.example | true', 'the bookings hidden by the team'),
    ($$update public.profiles set status = 'suspended' where id = pg_temp.uid('lena')$$,
      'sure cancelled | Lena Muster | false | unsure unmatched | no contact | typed c2@example.org, owner lena@wd.example | false',
      'the account suspended: with the link the trader of the agreement is named, without it nobody; the e-mails have no way to the dashboard'))
    t (change, answer, what);
rollback to savepoint closed;

-- The link on the creator's page as long as a right may run.
savepoint page_link;
update public.booking_settings set enabled = false where profile_id in (pg_temp.uid('lena'), pg_temp.uid('susi'));
select is(array[public.public_page_extras('lena-wd') ->> 'withdraw', public.public_page_extras('susi-wd') ->> 'withdraw'], array['true', 'false'],
  'closed, the page keeps the way to withdraw while a right runs, and has none without one');
select pg_temp.clock('2027-03-16 23:59');
select is(public.public_page_extras('lena-wd') ->> 'withdraw', 'true', 'until the last right has ended');
select pg_temp.clock('2027-03-17 00:00');
update public.booking_agreements set withdraw_until = pg_temp.berlin('2027-03-17 00:00') where withdraw_until is null and contract_at is not null and withdrawal = 'standard';
delete from public.booking_agreements where contract_at is null;
select is(public.public_page_extras('lena-wd') ->> 'withdraw', 'false', 'then it goes');
update public.booking_settings set enabled = true where profile_id = pg_temp.uid('susi');
select is(public.public_page_extras('susi-wd') ->> 'withdraw', 'true', 'an open page with paid services has it');
update public.booking_settings set payment_note = '' where profile_id = pg_temp.uid('susi');
select is(public.public_page_extras('susi-wd') ->> 'withdraw', 'false', 'one with free ones alone has not');
select is(public.public_page_extras('nobody-wd'), '{"feeds": null, "offer": null, "hours": null, "withdraw": false}'::jsonb,
  'a page that is not there has none, and says so');
rollback to savepoint page_link;
select pg_temp.clock('2027-03-01 08:00');

-- ── The limits of a day ─────────────────────────────────────────────────────────────────────
savepoint limits;
delete from public.booking_limits;
delete from public.booking_withdrawals w where not w.sure;
select pg_temp.withdraw('ip-' || i, jsonb_build_object('ip_key', 'ip-many', 'email', 'ip' || i || '@example.org')) from generate_series(1, 21) i;
select is((select count(*)::int from public.booking_withdrawals w where not w.sure), 20, 'twenty declarations of one connection a day are kept');
select is(pg_temp.of('ip-21'), '{"limit": "withdraw"}'::jsonb, 'the next one is told that it does not work online');
select pg_temp.withdraw('ip-other', '{"ip_key": "ip-other", "email": "ip22@example.org"}');
select is(pg_temp.took('ip-other'), 'unsure unmatched', 'another connection goes on');
select pg_temp.withdraw('ip-wrong', jsonb_build_object('ip_key', 'ip-many', 'email', 'wrong@example.org', 'contract', pg_temp.ref('l1')));
select is(array[pg_temp.of('ip-wrong') ->> 'limit', (select count(*)::text from public.booking_limits l where l.scope = 'withdraw_number' and l.key = pg_temp.ref('l1'))],
  array['withdraw', '1'], 'a wrong address for a number counts there too');
select pg_temp.withdraw('ip-sure', jsonb_build_object('ip_key', 'ip-many', 'email', 'nora@example.org', 'contract', pg_temp.ref('l1')));
select is(pg_temp.took('ip-sure'), 'sure cancelled', 'a sure one is never refused');
-- The creator's e-mails about what is not sure: ten a day, the last one says so; the dashboard has them all.
select is((select count(*)::int || ' ' || count(*) filter (where n.snapshot -> 'last' = 'true'::jsonb) from public.booking_notifications n
    where n.kind = 'owner_withdrawal' and n.snapshot #>> '{withdrawal,sure}' = 'false' and n.dedupe_key in
      (select 'withdrawal:' || (k.answer ->> 'id') || ':owner' from pg_temp.kept k where k.name like 'ip-%')), '10 1', 'ten e-mails to the creator, the last with the word that it is');
select is(pg_temp.mail('ip-10', 'owner') -> 'last', 'true'::jsonb, 'which is the tenth');
select is(pg_temp.mail('ip-sure', 'owner') #>> '{withdrawal,outcome}', 'cancelled', 'a sure one has its own');
-- Receipts to one address.
select pg_temp.withdraw('to-' || i, '{"email": "flood@example.org"}') from generate_series(1, 6) i;
select is(array(select pg_temp.of('to-' || i) ->> 'mailed' from generate_series(1, 6) i), array['true', 'true', 'true', 'true', 'true', 'false'],
  'five receipts a day to one address; the sixth declaration is kept without one');
select pg_temp.book('fl', 'lena', 'Massage', 60, '2027-03-09 10:00', 'flood@example.org');
select pg_temp.withdraw('fl-w', jsonb_build_object('email', 'flood@example.org', 'contract', pg_temp.ref('fl')));
select is(array[pg_temp.took('fl-w'), pg_temp.of('fl-w') ->> 'mailed', pg_temp.mails('fl-w')],
  array['sure cancelled', 'true', 'typed flood@example.org, owner lena@wd.example'], 'the booking''s own address always gets its receipt');
select pg_temp.book('fl2', 'lena', 'Massage', 60, '2027-03-09 12:00', 'nora@example.org');
select pg_temp.withdraw('fl2-w', pg_temp.link('fl2') || '{"email": "flood@example.org"}');
select is(array[pg_temp.of('fl2-w') ->> 'mailed', pg_temp.mails('fl2-w')], array['false', 'booking nora@example.org, owner lena@wd.example'],
  'also when the one typed gets none any more');
-- What nobody's dashboard shows.
insert into public.booking_limits (key, scope, at) select 'all', 'withdraw_unknown', public.booking_clock() from generate_series(1, 99);
select pg_temp.withdraw('un-1', '{"handle": "nobody-wd", "email": "un1@example.org"}');
select pg_temp.withdraw('un-2', '{"handle": "nobody-wd", "email": "un2@example.org"}');
select is(array[pg_temp.took('un-1'), pg_temp.of('un-2') ->> 'limit'], array['unsure unmatched', 'withdraw'], 'a hundred a day for nobody are kept');
select pg_temp.withdraw('un-3', '{"email": "un3@example.org"}');
select is(pg_temp.took('un-3'), 'unsure unmatched', 'which holds up nobody who names a creator');
-- With them used up, the answer still does not tell whether there is a booking with a number.
select pg_temp.withdraw('un-real', jsonb_build_object('handle', null, 'email', 'un5@example.org', 'contract', pg_temp.ref('l1')));
select pg_temp.withdraw('un-none', '{"handle": null, "email": "un5@example.org", "contract": "LY-ZZZZZZ"}');
select is(array[pg_temp.of('un-real'), pg_temp.of('un-none')], array_fill('{"limit": "withdraw"}'::jsonb, array[2]), 'without a page''s name a number that exists is answered as one that does not');
select pg_temp.withdraw('un-real2', jsonb_build_object('email', 'un6@example.org', 'contract', pg_temp.ref('l1')));
select pg_temp.withdraw('un-none2', '{"email": "un6@example.org", "contract": "LY-ZZZZZZ"}');
select is(array[pg_temp.took('un-real2'), pg_temp.took('un-none2')], array_fill('unsure unmatched'::text, array[2]), 'and with one too');
update public.profiles set status = 'suspended' where id = pg_temp.uid('lena');
select pg_temp.withdraw('un-4', '{"email": "un4@example.org"}');
select is(pg_temp.of('un-4') ->> 'limit', 'withdraw', 'a suspended account has no dashboard');
select is((select count(*)::int from public.booking_withdrawals w where w.email::text in ('un2@example.org', 'un4@example.org', 'un5@example.org', 'ip21@example.org', 'wrong@example.org')), 0,
  'nothing is kept of what was refused');
select pg_temp.clock('2027-03-02 00:00');
update public.profiles set status = 'active' where id = pg_temp.uid('lena');
select pg_temp.withdraw('ip-next', '{"ip_key": "ip-many", "email": "next@example.org"}');
select is(pg_temp.took('ip-next'), 'unsure unmatched', 'the next Berlin day everything counts anew');
rollback to savepoint limits;
select pg_temp.clock('2027-03-01 08:00');

-- ── The creator's side ──────────────────────────────────────────────────────────────────────
select pg_temp.act_as('lena');
select pg_temp.keep('mine', public.my_booking_withdrawals());
select is((select array_agg(distinct (w ->> 'doneAt' is null)::text || ' ' || (w ->> 'sure')) from jsonb_array_elements(pg_temp.of('mine')) w), array['false true', 'true false', 'true true'],
  'a creator reads the open and the finished, the sure and the others');
select is((select array_agg((w ->> 'doneAt' is null) || ' ' || (w ->> 'sure') order by n) from jsonb_array_elements(pg_temp.of('mine')) with ordinality t (w, n)),
  (select array_agg((w ->> 'doneAt' is null) || ' ' || (w ->> 'sure') order by w ->> 'doneAt' is null desc, w ->> 'sure' desc) from jsonb_array_elements(pg_temp.of('mine')) w),
  'open ones first, sure ones before the others');
select is((select w - 'id' from jsonb_array_elements(pg_temp.of('mine')) w where w ->> 'id' = pg_temp.id('w-now')::text), jsonb_build_object(
    'receivedAt', pg_temp.berlin('2027-03-01 08:00'), 'name', 'Vera Besucherin', 'contract', 'Massage, 3. März', 'email', 'vera@example.org',
    'reference', pg_temp.ref('now'), 'bookingId', pg_temp.id('now'), 'serviceTitle', 'Massage', 'startsAt', pg_temp.berlin('2027-03-03 10:00'),
    'sure', true, 'outcome', 'cancelled', 'right', 'standard', 'refundBy', '2027-03-15', 'doneAt', null), 'with everything there is to know');
select is((select w -> 'right' from jsonb_array_elements(pg_temp.of('mine')) w where w ->> 'id' = pg_temp.id('entry-w')::text), 'null'::jsonb,
  'a booking without an agreement has no right of its own');
set local role authenticated;
select pg_temp.act_as('lena');
select is(public.booking_withdrawal_done(pg_temp.id('w-now'), true) ->> 'doneAt', to_jsonb(pg_temp.berlin('2027-03-01 08:00')) #>> '{}', 'a creator marks one as done');
select is(public.booking_withdrawal_done(pg_temp.id('w-now'), false) -> 'doneAt', 'null'::jsonb, 'or not after all');
select is(jsonb_array_length(public.my_booking_agreements(pg_temp.id('fun'))), 1, 'and reads what was agreed for one booking');
select is((select a - 'id' - 'trader' - 'terms' from jsonb_array_elements(public.my_booking_agreements(pg_temp.id('fun'))) a), jsonb_build_object('bookingId', pg_temp.id('fun'),
    'reference', pg_temp.ref('fun'), 'username', 'lena-wd', 'serviceTitle', 'Workshop', 'serviceDescription', null, 'place', 'Studio, Hauptstraße 2, 80331 München', 'minutes', 60, 'priceCents', 4000,
    'currency', 'EUR', 'startsAt', pg_temp.berlin('2027-03-03 14:00'), 'withdrawal', 'leisure', 'noticeVersion', null, 'earlyText', null, 'earlyAt', null, 'locale', 'de',
    'visitorName', 'Vera Besucherin', 'visitorEmail', 'vera@example.org', 'agreedAt', pg_temp.berlin('2027-03-01 08:00'), 'contractAt', pg_temp.berlin('2027-03-01 08:00'),
    'withdrawUntil', null, 'withdrawnAt', null), 'in full');
select is(jsonb_array_length(public.my_booking_agreements()) > 5, true, 'or for all of them');
select pg_temp.act_as('kim');
select is(pg_temp.error_of(format('select public.booking_withdrawal_done(%L, true)', pg_temp.id('w-now'))), 'P0001 linkyo:notFound', 'another account''s cannot be marked');
select is(pg_temp.error_of('select public.booking_withdrawal_done(gen_random_uuid(), null)'), 'P0001 linkyo:invalid done', 'nor without saying how');
select is(public.my_booking_agreements(pg_temp.id('fun')), '[]'::jsonb, 'or read');
select is((select count(*)::int from jsonb_array_elements(public.my_booking_withdrawals()) w where w ->> 'id' = pg_temp.id('w-now')::text), 0, 'nor its withdrawals');
select pg_temp.act_as('olga');
select is(array[public.my_booking_agreements(), public.my_booking_withdrawals()], array['[]'::jsonb, '[]'::jsonb], 'somebody without bookings has none');
select throws_ok($$select * from public.booking_agreements$$, '42501', null, 'nobody signed in reads the agreements');
select throws_ok($$select * from public.booking_withdrawals$$, '42501', null, 'or the declarations');
select throws_ok($$select public.booking_withdraw('{}')$$, '42501', null, 'or declares anything past the server');
reset role;
update public.profiles set status = 'suspended' where id = pg_temp.uid('olga');
set local role authenticated;
select is(pg_temp.error_of('select public.my_booking_withdrawals()'), 'P0001 linkyo:forbidden', 'a suspended account reads nothing');
set local role anon;
select throws_ok($$select public.my_booking_withdrawals()$$, '42501', null, 'a visitor reads no list');
select throws_ok($$select public.booking_withdraw('{}')$$, '42501', null, 'and declares through the server alone');
reset role;
set local role service_role;
select lives_ok(format('select public.booking_withdraw(%L)', jsonb_build_object('key', gen_random_uuid(), 'hash', repeat('9', 64), 'handle', 'lena-wd', 'name', 'S', 'contract', 'S',
  'email', 's@example.org', 'email_key', repeat('9', 64))), 'which may');
select throws_ok($$delete from public.booking_withdrawals$$, '42501', null, 'but deletes no proof');
select throws_ok($$update public.booking_agreements set price_cents = 1$$, '42501', null, 'and changes none');
reset role;

-- ── The end of the details, the end of the proof ────────────────────────────────────────────
savepoint forgotten;
select pg_temp.book('f1', 'lena', 'Massage', 60, '2027-03-10 10:00', 'fay@example.org');
select pg_temp.withdraw('f1-w', pg_temp.link('f1') || '{"email": "fay@example.org"}');
select public.booking_visitor_forget(pg_temp.id('f1'), 1::smallint);
select is((select array[b.visitor_email::text, a.visitor_email::text, a.visitor_name] from pg_temp.booking('f1') b, pg_temp.agreement('f1') a),
  array[null, 'fay@example.org', 'Vera Besucherin'], '"Angaben löschen" empties the booking; the proof of the contract stays');
select is((select string_agg(n.state, ' ') from public.booking_notifications n where n.dedupe_key like 'withdrawal:' || pg_temp.id('f1-w') || ':%'), 'queued queued',
  'and so do the receipts that wait');
select pg_temp.book('f2', 'lena', 'Massage', 60, '2027-03-10 12:00', 'gus@example.org');
select public.booking_owner_cancel(pg_temp.uid('lena'), pg_temp.id('f2'), null);
set local role authenticated;
select pg_temp.act_as('lena');
select public.booking_owner_forget(pg_temp.id('f2'), true);
reset role;
select is((pg_temp.agreement('f2')).visitor_email::text, 'gus@example.org', 'the same when the creator deletes them');
select pg_temp.withdraw('f2-w', jsonb_build_object('email', 'gus@example.org', 'contract', pg_temp.ref('f2')));
select is(array[pg_temp.took('f2-w'), pg_temp.mails('f2-w')], array['sure already', 'typed gus@example.org, owner lena@wd.example'],
  'number and address are still sure then');
rollback to savepoint forgotten;

savepoint purged;
select pg_temp.book('p1', 'lena', 'Massage', 60, '2027-03-10 10:00', 'pia@example.org');
select pg_temp.book('p2', 'lena', 'Anfrage', 45, '2027-03-10 12:00', 'pia@example.org');
select public.booking_owner_decide(pg_temp.uid('lena'), pg_temp.id('p2'), false);
select pg_temp.withdraw('p-w', '{"email": "pia@example.org", "contract": "Irgendeiner"}');
delete from public.bookings where id = pg_temp.id('p1');
select pg_temp.withdraw('p1-w', jsonb_build_object('email', 'pia@example.org', 'contract', pg_temp.ref('p1')));
select is(array[pg_temp.took('p1-w'), pg_temp.mails('p1-w')], array['sure already', 'typed pia@example.org, owner lena@wd.example'], 'the booking''s row is gone: the agreement still tells whose it was');
select is((select w ->> 'bookingId' || (w ->> 'serviceTitle') from jsonb_array_elements((select x from (select pg_temp.act_as('lena'), public.my_booking_withdrawals() as x) y)) w
  where w ->> 'id' = pg_temp.id('p1-w')::text), null, 'the creator is given no way to a booking that is gone');
/** What is left of a moment later: agreements of p1 and p2, declarations p-w and p1-w. */
create function pg_temp.left_at(moment text) returns text
language plpgsql as $$
begin
  perform pg_temp.clock(moment);
  perform public.booking_purge();
  return (select concat_ws(' ', count(*) filter (where a.reference = pg_temp.ref('p1')), count(*) filter (where a.reference = pg_temp.ref('p2'))) from public.booking_agreements a)
    || ' ' || (select count(*) from public.booking_withdrawals w where w.id in (pg_temp.id('p-w'), pg_temp.id('p1-w')));
end;
$$;
select is(pg_temp.left_at('2027-03-31 07:00'), '1 1 2', 'nothing goes in the first 30 days');
select is(pg_temp.left_at('2027-04-01 10:00'), '1 0 2', 'what was agreed for a request that was declined goes with it, 30 days later');
-- Months are counted in UTC, and the clocks have been changed since.
select is(pg_temp.left_at('2028-04-01 09:00'), '1 0 2', 'the proof of a contract and of a withdrawal stays 13 months');
select is(pg_temp.left_at('2028-04-01 09:01'), '0 0 0', 'and then goes');
rollback to savepoint purged;
savepoint unconfirmed;
select pg_temp.book('u1', 'lena', 'Massage', 60, '2027-03-10 10:00', 'uta@example.org', '{"escalate": true}');
select pg_temp.book('u2', 'lena', 'Massage', 60, '2027-03-10 12:00', 'ute@example.org', '{"escalate": true}');
select pg_temp.withdraw('u2-w', pg_temp.link('u2') || '{"email": "ute@example.org"}');
/** What is left of both a moment later: the booking and what was agreed, u1 then u2. */
create function pg_temp.holds_at(moment text) returns text
language plpgsql as $$
begin
  perform pg_temp.clock(moment);
  perform public.bookings_tick();
  perform public.booking_purge();
  return (select string_agg((select count(*) from public.bookings b where b.id = pg_temp.id(n)) || '-'
    || (select count(*) from public.booking_agreements a where a.booking_id = pg_temp.id(n)), ' ' order by n) from unnest(array['u1', 'u2']) n);
end;
$$;
select is(pg_temp.holds_at('2027-03-02 07:59'), '1-1 1-1', 'a booking whose code was never typed stays a day');
select is(pg_temp.holds_at('2027-03-02 09:00'), '0-0 0-1', 'then it goes with what was agreed, unless somebody withdrew from it');
select is(pg_temp.holds_at('2027-04-01 09:00'), '0-0 0-0', 'and that goes after 30 days, as no contract came about');
select is((select w.reference from public.booking_withdrawals w where w.id = pg_temp.id('u2-w')), pg_temp.ref('u2'), 'the declaration stays');
rollback to savepoint unconfirmed;
savepoint counted;
select pg_temp.clock('2028-04-03 08:00');
select is((select array[(p ->> 'agreements')::int > 3, (p ->> 'withdrawals')::int > 3] from public.booking_purge() p), array[true, true], 'the job says how many');
select is((select count(*)::int from public.booking_agreements) + (select count(*)::int from public.booking_withdrawals), 0, 'none is left');
rollback to savepoint counted;

-- ── An account that goes ────────────────────────────────────────────────────────────────────
select pg_temp.clock('2027-03-01 08:00');
select pg_temp.book('su1', 'susi', 'Massage', 60, '2027-03-10 10:00', 'ina@example.org');
select pg_temp.book('su2', 'susi', 'Massage', 60, '2027-03-11 10:00', 'ina@example.org');
select pg_temp.withdraw('su1-w', pg_temp.link('su1') || '{"email": "ina@example.org", "handle": "susi-wd"}');
select pg_temp.keep('su-form', jsonb_build_object('key', gen_random_uuid(), 'hash', repeat('5', 64), 'handle', 'susi-wd', 'email', 'ina@example.org'));
select pg_temp.withdraw('su-1', pg_temp.of('su-form'));
select pg_temp.withdraw('su-2', pg_temp.of('su-form') || jsonb_build_object('hash', repeat('6', 64), 'name', 'Ina Berg'));
delete from auth.users where id = pg_temp.uid('susi');
select is((select string_agg(n.kind || ' ' || n.state || ' ' || coalesce(n.snapshot ->> 'dashboard', '-'), ', ' order by n.kind) from public.booking_notifications n
    where n.dedupe_key like 'withdrawal:' || pg_temp.id('su1-w') || ':%'), 'owner_withdrawal queued false, withdrawal queued -',
  'both e-mails about a withdrawal still go out, the creator''s without a way to the dashboard');
select is((select n.snapshot #>> '{agreement,username}' from public.booking_notifications n where n.booking_id is null and n.kind = 'cancelled'
    and n.snapshot #>> '{booking,id}' = pg_temp.id('su2')::text), 'susi-wd', 'the cancellation of the other booking names what was agreed');
select is((select array_agg(concat_ws(' ', a.profile_id, a.visitor_name, a.visitor_email, a.username, a.trader ->> 'email')) from public.booking_agreements a where a.username = 'susi-wd'),
  array['susi-wd susi@legal.example', 'susi-wd susi@legal.example'], 'the agreements stay without the account and without the visitor''s name and address');
select is((select array[w.profile_id::text, w.name, w.contract, w.creator, w.email::text, w.outcome] from public.booking_withdrawals w where w.id = pg_temp.id('su1-w')),
  array[null, null, null, null, null, 'cancelled'], 'so does the declaration, without its words');
select is((select count(*)::int from public.booking_withdrawals w where w.id in (pg_temp.id('su1-w'), pg_temp.id('su-1'), pg_temp.id('su-2'))
    and w.request_hash = repeat('0', 64) and w.request_key <> (pg_temp.of('su-form') ->> 'key')::uuid), 3,
  'and without the check value over them, also where a form came twice with other words');
select pg_temp.withdraw('gone-1', jsonb_build_object('email', 'ina@example.org', 'contract', pg_temp.ref('su2'), 'handle', null));
select is(array[pg_temp.took('gone-1'), pg_temp.mails('gone-1'), pg_temp.of('gone-1') ->> 'contact', pg_temp.mail('gone-1', 'owner') ->> 'dashboard'],
  array['unsure unmatched', 'typed ina@example.org, owner susi@legal.example', null, 'false'],
  'later nothing is sure any more; by number it goes to the address of the legal notice of then');
select pg_temp.withdraw('gone-2', '{"email": "ina2@example.org", "handle": "susi-wd"}');
select is(array[pg_temp.mails('gone-2'), pg_temp.of('gone-2') ->> 'named', pg_temp.of('gone-2') ->> 'contact'],
  array['typed ina2@example.org, owner susi@legal.example', 'true', null], 'and by name, as long as nobody else has it');
update public.profiles set username = 'susi-wd' where id = pg_temp.uid('timo');
select is(pg_temp.goes('{"email": "ina3@example.org", "handle": "susi-wd"}'), 'unsure unmatched, nobody, no number', 'who takes the name does not get what was meant for another');

select * from finish();
rollback;
