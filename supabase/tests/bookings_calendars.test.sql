-- Appointment booking, slice 7: calendars without credentials (20261223100000_booking_calendars.sql; ADR 0110 §3, §4,
-- §5 step 7, §12, §13, §14; plan phase B7 items 1–4). The creator's busy calendars (an iCal address kept in Vault,
-- only start and end of each busy time stored), the 15-minute job's claims and stores, the 6-hour alert in the outbox,
-- busy times in the slot rules with buffers and travel, the private feed and its rotation.
-- The clock: public.booking_clock() is replaced inside this transaction so `test.clock` fixes the time every write and
-- job judges by, as bookings.test.sql does. Run: pnpm db:test. Everything happens in one transaction and is rolled
-- back.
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
    when 'kalle' then 'b7000000-0000-4000-8000-000000000001'
    when 'mona' then 'b7000000-0000-4000-8000-000000000002'
    when 'olaf' then 'b7000000-0000-4000-8000-000000000003'
    when 'gerd' then 'b7000000-0000-4000-8000-000000000004'
    when 'nele' then 'b7000000-0000-4000-8000-000000000005'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`); null: signed out. */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', case when handle is null then jsonb_build_object('role', 'authenticated')
    else jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated') end::text, true);
$$;

/** A Berlin wall-clock time ('2027-03-03 10:00') as an instant. */
create function pg_temp.berlin(local text) returns timestamptz
language sql immutable as $$ select local::timestamp at time zone 'Europe/Berlin'; $$;

/** Fixes the clock of every booking write and job at a Berlin wall-clock time. */
create function pg_temp.clock(local text) returns void
language sql as $$ select set_config('test.clock', pg_temp.berlin(local)::text, true); $$;

/** Fixes the clock at an instant. */
create function pg_temp.clock_at(at timestamptz) returns void
language sql as $$ select set_config('test.clock', at::text, true); $$;

create function pg_temp.hex(seed text) returns text
language sql immutable as $$ select encode(extensions.digest(seed, 'sha256'), 'hex'); $$;

/** sqlstate, message and detail of a statement's error, or 'ok' (its writes are undone either way on error). */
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

/** The constraint a statement violates, or 'ok'. */
create function pg_temp.constraint_of(statement text) returns text
language plpgsql as $$
declare
  name text;
begin
  execute statement;
  return 'ok';
exception when others then
  get stacked diagnostics name = constraint_name;
  return coalesce(nullif(name, ''), sqlstate);
end;
$$;

/** A connection row written directly (bypassing every function), from a base row with `patch` on top. */
create function pg_temp.raw_connection(patch jsonb default '{}'::jsonb) returns uuid
language sql as $$
  insert into public.connections
    select * from jsonb_populate_record(null::public.connections, jsonb_build_object('id', gen_random_uuid(),
      'profile_id', pg_temp.uid('mona'), 'provider', 'ics', 'vault_secret_id', gen_random_uuid(), 'scopes', '{}',
      'label', 'Fixture', 'host', 'cal.example.org', 'url_hash', pg_temp.hex(gen_random_uuid()::text), 'state', 'new',
      'reread', false, 'created_at', public.booking_clock()) || patch)
  returning id;
$$;

/** The account's connection with this label. */
create function pg_temp.conn(handle text, conn_label text) returns uuid
language sql stable as $$
  select c.id from public.connections c where c.profile_id = pg_temp.uid(handle) and c.label = conn_label;
$$;

/** The owner's own claim of one connection (no minimum age, any state, whatever `enabled` says): its claim. */
create function pg_temp.claim_of(connection uuid) returns uuid
language sql as $$ select c.claim from public.booking_calendars_claim(1, 60, 0, null, connection, null) c; $$;

/** A busy span written directly, Berlin wall-clock bounds. */
create function pg_temp.busy(connection uuid, from_local text, to_local text, all_day boolean default false) returns void
language sql as $$
  insert into public.booking_busy (profile_id, connection_id, span, all_day)
    select c.profile_id, c.id, tstzrange(pg_temp.berlin(from_local), pg_temp.berlin(to_local), '[)'), all_day
    from public.connections c where c.id = connection;
$$;

create function pg_temp.opt(handle text, service_title text, option_minutes integer) returns uuid
language sql stable as $$
  select so.id from public.booking_service_options so join public.booking_services v on v.id = so.service_id
  where v.profile_id = pg_temp.uid(handle) and v.title = service_title and so.minutes = option_minutes;
$$;

/** What booking_slot_problems says of Kalle's option at a Berlin start, judged at the fixed clock. */
create function pg_temp.problems(service_title text, option_minutes integer, start_local text) returns text[]
language sql as $$
  select public.booking_slot_problems(pg_temp.uid('kalle'), pg_temp.opt('kalle', service_title, option_minutes),
    pg_temp.berlin(start_local), public.booking_clock(), null);
$$;

/** A booking written directly (bypassing every function), for the feed's window and statuses. */
create function pg_temp.raw_booking(handle text, starts timestamptz, minutes integer, booking_status text,
  name text default 'Lena Maria Muster') returns uuid
language sql as $$
  insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, price_cents, currency, place_kind,
      place_label, place_detail, starts_at, ends_at, status, source, visitor_name, visitor_email, visitor_phone,
      visitor_address, visitor_note, idempotency_key, request_hash)
    values (public.booking_reference_new(), pg_temp.uid(handle), 'Massage 60', minutes, 'fixed', 6000, 'EUR', 'visit',
      'Hausbesuch', 'Berlin', starts, starts + make_interval(mins => minutes), booking_status, 'visitor', name,
      'lena.muster@example.org', '+49 30 1234567', 'Feldweg 7, 10115 Berlin', 'Bitte klingeln', gen_random_uuid(),
      repeat('a', 64))
  returning id;
$$;

/**
 * The contract accepted and the health question answered "no", written directly (no revision used up): without both a
 * calendar is refused (20270101100000_booking_ready.sql; bookings_ready.test.sql tests that).
 */
create function pg_temp.agrees(handle text) returns void
language sql as $$
  insert into public.booking_settings (profile_id, dpa_version, dpa_accepted_at, health_answer)
    values (pg_temp.uid(handle), '2026-12-25', now(), 'no')
  on conflict (profile_id) do update set dpa_version = excluded.dpa_version, dpa_accepted_at = excluded.dpa_accepted_at,
    health_answer = excluded.health_answer;
$$;

-- The version after 2026-12-25 (20270104100000) is not part of what this file tells.
delete from public.booking_dpa_versions where version = '2027-01-15';

-- Only this file's connections are claimable (a shared stack may hold others).
update public.connections set claim = gen_random_uuid(), claimed_until = 'infinity';

-- ── People and pages ────────────────────────────────────────────────────────────────────────
-- Kalle offers massages at home visits (with travel) and short talks in the studio; Mona is the other customer; Olaf
-- has bookings switched off; Gerd deletes his account.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('kalle'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'kalle@example.com', '{"username":"kalle-b7","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('mona'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mona@example.com', '{"username":"mona-b7","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('olaf'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olaf@example.com', '{"username":"olaf-b7","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('gerd'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gerd@example.com', '{"username":"gerd-b7","locale":"de"}', '{}', now(), now(), now());
insert into public.sites (profile_id, onboarded, theme, page, legal)
select pg_temp.uid(h), true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', initcap(h) || ' Studio', 'visibility', jsonb_build_object('paused', false)),
    'blocks', jsonb_build_array(jsonb_build_object('id', 'web', 'type', 'link', 'title', 'Web', 'url', 'https://example.com/' || h))),
  jsonb_build_object('name', initcap(h) || ' Muster', 'address', 'Musterstraße 1, 10115 Berlin', 'email', h || '@example.com',
    'phone', '030 1234567')
from unnest(array['kalle', 'mona', 'olaf', 'gerd']) as t (h);

-- Every write runs at Monday 1 March 2027, 08:00 in Berlin (07:00 UTC), unless a block moves the clock.
select pg_temp.clock('2027-03-01 08:00');

set local role authenticated;
select pg_temp.act_as('kalle');
select public.booking_settings_save('{"enabled": true, "payment_note": "Bar oder mit Karte"}', 0);
select public.booking_places_save(jsonb_build_array(
  jsonb_build_object('kind', 'studio', 'label', 'Studio', 'detail', 'Musterstraße 1, 10115 Berlin'),
  jsonb_build_object('kind', 'visit', 'label', 'Hausbesuch', 'detail', 'Berlin Mitte', 'travel_before', 30, 'approval', 'auto')), 1);
reset role;
select set_config('test.services', jsonb_build_array(
    jsonb_build_object('title', 'Massage', 'buffer_after', 15, 'options', jsonb_build_array(
      jsonb_build_object('minutes', 60, 'place_id', (select p.id from public.booking_places p
        where p.profile_id = pg_temp.uid('kalle') and p.label = 'Hausbesuch'), 'price_mode', 'fixed', 'price_cents', 6000))),
    jsonb_build_object('title', 'Gespräch', 'options', jsonb_build_array(
      jsonb_build_object('minutes', 30, 'place_id', (select p.id from public.booking_places p
        where p.profile_id = pg_temp.uid('kalle') and p.label = 'Studio'), 'price_mode', 'free'))))::text, true);
set local role authenticated;
select pg_temp.act_as('kalle');
select public.booking_services_save(current_setting('test.services')::jsonb, 2);
-- Every day 06:00–22:00, so only notice, window and busy times close a start in these cases.
select public.booking_hours_save((select jsonb_agg(jsonb_build_object('weekday', d, 'start', 360, 'end', 1320))
  from generate_series(1, 7) d), 3);
select public.booking_dpa_accept('2026-12-25');
select public.booking_health_answer('no');
select pg_temp.act_as('mona');
select public.booking_settings_save('{"enabled": true}', 0);
select pg_temp.act_as('olaf');
select public.booking_settings_save('{"enabled": false}', 0);
reset role;
select pg_temp.agrees(h) from unnest(array['mona', 'olaf']) h;
select is(jsonb_typeof(public.booking_offer('kalle-b7') -> 'offer'), 'object', 'fixture: Kalle''s offer is open');

-- ── 1. Structure: two tables, nobody reaches them from a client ─────────────────────────────
select has_table('public', 'connections', 'public.connections holds the creator''s calendars (ADR 0110 §3)');
select has_table('public', 'booking_busy', 'public.booking_busy holds their busy times');
select ok((select bool_and(c.relrowsecurity) from pg_class c
    where c.oid in ('public.connections'::regclass, 'public.booking_busy'::regclass)), 'row level security is on for both');
select is((select count(*)::int from pg_policy p
    where p.polrelid in ('public.connections'::regclass, 'public.booking_busy'::regclass)), 0, 'with no policy: functions only');
select is((select count(*)::int from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.connections', 'public.booking_busy']) t
    where has_table_privilege(r, t, 'select,insert,update,delete,truncate,references,trigger')
      or has_any_column_privilege(r, t, 'select,insert,update,references')),
  0, 'anon and authenticated hold no privilege on either table, nor on a column');
select ok(not has_sequence_privilege('authenticated', 'public.booking_busy_id_seq', 'usage')
    and not has_sequence_privilege('anon', 'public.booking_busy_id_seq', 'usage'), 'nor on booking_busy''s identity sequence');
select columns_are('public', 'connections', array['id', 'profile_id', 'provider', 'vault_secret_id', 'scopes',
  'refreshed_at', 'label', 'host', 'url_hash', 'state', 'last_read_at', 'last_ok_at', 'last_error', 'etag',
  'last_modified', 'window_end', 'read_zone', 'events', 'claim', 'claimed_until', 'created_at', 'reread', 'reading_since'],
  'connections has exactly its columns');
select hasnt_column('public', 'connections', 'url', 'and no URL column: the address lives in Vault only');
select columns_are('public', 'booking_busy', array['id', 'profile_id', 'connection_id', 'span', 'all_day', 'synced_at'],
  'booking_busy holds start and end only: no title, no UID, no description');
select is((select am.amname::text from pg_class c join pg_am am on am.oid = c.relam where c.oid = 'public.booking_busy_span'::regclass),
  'gist', 'busy spans are found through a gist index');
select is((select pg_get_indexdef('public.booking_busy_span'::regclass)),
  'CREATE INDEX booking_busy_span ON public.booking_busy USING gist (profile_id, span)', 'on (profile_id, span)');
select is((select pg_get_constraintdef(oid) from pg_constraint where conname = 'one_url_per_account'),
  'UNIQUE (profile_id, url_hash)', 'one address once per account');

select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"provider": "google"}')$$), 'provider_known',
  'only ics connections in wave 1 (B9 adds Google and Microsoft)');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"label": ""}')$$), 'label_length', 'a label is not empty');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection(jsonb_build_object('label', repeat('x', 41)))$$), 'label_length',
  'nor longer than 40 characters');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection(jsonb_build_object('label', 'a' || chr(10) || 'b'))$$),
  'label_length', 'nor holds a control character');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"host": "localhost"}')$$), 'host_format', 'a host has a dot');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"host": "Cal.Example.org"}')$$), 'host_format',
  'and is lower case');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"host": "cal.example.org:443"}')$$), 'host_format',
  'without a port');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"url_hash": "abc"}')$$), 'url_hash_format',
  'url_hash is 64 hex');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"state": "unknown"}')$$), 'state_known',
  'state is new, ok, stale or broken');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"last_error": "teapot"}')$$), 'last_error_known',
  'last_error is a known code');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"etag": "a b"}')$$), 'etag_length',
  'an etag is printable ASCII without spaces');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection(jsonb_build_object('etag', repeat('e', 201)))$$), 'etag_length',
  'of at most 200 characters');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection(jsonb_build_object('last_modified', repeat('m', 65)))$$),
  'last_modified_length', 'last_modified at most 64');
select is(pg_temp.constraint_of($$select pg_temp.raw_connection('{"events": 5001}')$$), 'events_range', 'events 0 to 5000');
select is(pg_temp.constraint_of(format($$select pg_temp.raw_connection(jsonb_build_object('url_hash', %L)) from generate_series(1, 2)$$,
  pg_temp.hex('twice'))), 'one_url_per_account', 'the same address twice in one account is refused');
select pg_temp.raw_connection(jsonb_build_object('label', 'Spans', 'url_hash', pg_temp.hex('spans')));
select is(pg_temp.constraint_of(format($$insert into public.booking_busy (profile_id, connection_id, span)
    values (%L, %L, tstzrange('2027-03-01 10:00+00', '2027-03-01 10:00+00'))$$, pg_temp.uid('mona'), pg_temp.conn('mona', 'Spans'))),
  'span_valid', 'an empty span is refused');
select is(pg_temp.constraint_of(format($$insert into public.booking_busy (profile_id, connection_id, span)
    values (%L, %L, tstzrange('2027-03-01 10:00+00', '2027-03-01 11:00+00', '(]'))$$, pg_temp.uid('mona'), pg_temp.conn('mona', 'Spans'))),
  'span_valid', 'a span is [start, end)');
select is(pg_temp.constraint_of(format($$insert into public.booking_busy (profile_id, connection_id, span)
    values (%L, %L, tstzrange('2027-03-01 10:00+00', null))$$, pg_temp.uid('mona'), pg_temp.conn('mona', 'Spans'))),
  'span_valid', 'and bounded');
delete from public.connections where profile_id = pg_temp.uid('mona');

select has_column('public', 'booking_settings', 'busy_all_day', 'booking_settings.busy_all_day (all-day events block the day)');
select col_default_is('public', 'booking_settings', 'busy_all_day', 'true', 'on by default');
select has_column('public', 'booking_settings', 'feed_rotated_at', 'booking_settings.feed_rotated_at (the feed''s age)');
select ok(has_column_privilege('authenticated', 'public.booking_settings', 'busy_all_day', 'select')
    and has_column_privilege('authenticated', 'public.booking_settings', 'feed_rotated_at', 'select'),
  'owners read both under RLS');
select ok(not has_column_privilege('authenticated', 'public.booking_settings', 'feed_token_hash', 'select'),
  'never the feed token''s hash');
select ok((select pg_get_constraintdef(oid) like '%calendar_add%' from pg_constraint where conname = 'scope_known'
    and conrelid = 'public.booking_limits'::regclass), 'booking_limits counts calendar adds (scope calendar_add)');

-- ── 2. Grants: who may call what ──────────────────────────────────────────────────────────
select is(
  (select array_agg(f order by f) from unnest(array['booking_calendar_add(text,text)', 'booking_calendar_remove(uuid)',
    'my_booking_calendars()', 'my_booking_busy(timestamp with time zone,timestamp with time zone)', 'booking_feed_stop()',
    'booking_feed_rotate()']) f
    where has_function_privilege('authenticated', 'public.' || f, 'execute')
      and not has_function_privilege('anon', 'public.' || f, 'execute')),
  array['booking_calendar_add(text,text)', 'booking_calendar_remove(uuid)', 'booking_feed_rotate()', 'booking_feed_stop()',
    'my_booking_busy(timestamp with time zone,timestamp with time zone)', 'my_booking_calendars()'],
  'the owner''s six calendar and feed functions run for signed-in people only');
select is(
  (select array_agg(f order by f) from unnest(array[
    'booking_calendars_claim(integer,integer,integer,text,uuid,uuid)',
    'booking_calendar_store(uuid,uuid,jsonb,text,text,timestamp with time zone,text)',
    'booking_calendar_not_modified(uuid,uuid)', 'booking_calendar_failed(uuid,uuid,text,boolean)', 'booking_feed(text)']) f
    where has_function_privilege('service_role', 'public.' || f, 'execute')
      and not has_function_privilege('anon', 'public.' || f, 'execute')
      and not has_function_privilege('authenticated', 'public.' || f, 'execute')),
  array['booking_calendar_failed(uuid,uuid,text,boolean)', 'booking_calendar_not_modified(uuid,uuid)',
    'booking_calendar_store(uuid,uuid,jsonb,text,text,timestamp with time zone,text)',
    'booking_calendars_claim(integer,integer,integer,text,uuid,uuid)', 'booking_feed(text)'],
  'the job''s and the feed''s five functions run for the service role only');
select is((select count(*)::int from unnest(array['public.booking_owner_contact(uuid)', 'public.booking_calendar_secret_clear()',
      'public.booking_calendars_outdated(uuid)', 'public.booking_service_reads_further()']) f,
    unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, f, 'execute')), 0,
  'booking_owner_contact, booking_calendars_outdated and the two triggers run for nobody');
select ok(not has_function_privilege('service_role', 'public.worker_call(public.worker_job)', 'execute')
    and not has_function_privilege('authenticated', 'public.worker_call(public.worker_job)', 'execute'),
  'worker_call still runs for nobody but its owner');
select ok((select p.prosecdef from pg_proc p where p.oid = 'public.booking_calendar_secret_clear()'::regprocedure)
    and (select pg_get_userbyid(p.proowner) from pg_proc p where p.oid = 'public.booking_calendar_secret_clear()'::regprocedure) = 'postgres',
  'the clean-up trigger runs as postgres, Vault''s user');
select has_trigger('public', 'connections', 'booking_calendar_secret_clear', 'a connection''s deletion empties its address');

-- ── 3. Adding a calendar ──────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('kalle');
select is(public.booking_calendar_add(
    ' webcal://Calendar.Google.COM/calendar/ical/kalle%40example.com/Private-AbC123/basic.ics ', null) - 'id',
  '{"label": "Google", "host": "calendar.google.com"}'::jsonb,
  'webcal:// becomes https://, the host is lower case and a Google host is labelled Google');
select pg_temp.clock('2027-03-01 08:00:10');
select is(public.booking_calendar_add('https://outlook.office365.com/owa/calendar/ab12@example.com/cd34/calendar.ics', '')
    - 'id', '{"label": "Outlook", "host": "outlook.office365.com"}'::jsonb, 'an Outlook host is labelled Outlook (an @ in the path is fine)');
-- The stored address may be 2048 characters long (webcal's one character more does not count).
select pg_temp.clock('2027-03-01 08:00:20');
select is(public.booking_calendar_add('webcal://p42-caldav.icloud.com/published/2/' || repeat('A', 2049 - char_length('webcal://p42-caldav.icloud.com/published/2/')), '   ')
    - 'id', '{"label": "iCloud", "host": "p42-caldav.icloud.com"}'::jsonb, 'an iCloud host is labelled iCloud');
reset role;
select is((select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'calendar:' || pg_temp.conn('kalle', 'Google')),
  'https://calendar.google.com/calendar/ical/kalle%40example.com/Private-AbC123/basic.ics',
  'Vault holds the normalised address under calendar:<id>; the path keeps its case');
select is((select c.vault_secret_id from public.connections c where c.id = pg_temp.conn('kalle', 'Google')),
  (select s.id from vault.secrets s where s.name = 'calendar:' || pg_temp.conn('kalle', 'Google')), 'the row keeps only the secret''s id');
select is((select c.url_hash from public.connections c where c.id = pg_temp.conn('kalle', 'Google')),
  pg_temp.hex('https://calendar.google.com/calendar/ical/kalle%40example.com/Private-AbC123/basic.ics'),
  'and the SHA-256 of the normalised address');
select is((select char_length(s.decrypted_secret) from vault.decrypted_secrets s where s.name = 'calendar:' || pg_temp.conn('kalle', 'iCloud')),
  2048, 'an address of 2048 characters is kept whole');
select is((select c.state || ' ' || (c.created_at = pg_temp.berlin('2027-03-01 08:00'))::text from public.connections c
    where c.id = pg_temp.conn('kalle', 'Google')), 'new true', 'a new calendar starts as new, created at the bookings'' clock');
select is((select revision from public.booking_settings where profile_id = pg_temp.uid('kalle')), 9,
  'each add bumps the settings revision (6 before)');
select is((select count(*)::int from public.booking_limits l where l.scope = 'calendar_add' and l.key = pg_temp.uid('kalle')::text), 3,
  'and is counted against the daily adds');

set local role authenticated;
select pg_temp.act_as('kalle');
select is(pg_temp.error_of($$select public.booking_calendar_add('http://cal.example.org/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'http:// is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('ftp://cal.example.org/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'as is any other scheme');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://192.168.10.4/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'an IPv4 address is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://[2001:db8::1]/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'as is an IPv6 address');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org:8443/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'a port is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://kalle:secret@cal.example.org/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'user info is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://intranet/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'a host without a dot is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org/a b.ics', null)$$),
  'P0001 linkyo:invalid url', 'whitespace inside is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org/k.ics' || chr(7), null)$$),
  'P0001 linkyo:invalid url', 'a control character is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.ex_ample.org/k.ics', null)$$),
  'P0001 linkyo:invalid url', 'a host that is not a host name is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add(null, null)$$), 'P0001 linkyo:invalid url', 'no address is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org/' || repeat('a', 2049 - char_length('https://cal.example.org/')), null)$$),
  'P0001 linkyo:invalid url', 'an address of 2049 characters is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org/k.ics', repeat('L', 41))$$),
  'P0001 linkyo:invalid label', 'a label of 41 characters is refused');
select is(pg_temp.error_of($$select public.booking_calendar_add('WEBCALS://CALENDAR.google.com/calendar/ical/kalle%40example.com/Private-AbC123/basic.ics', 'Zweimal')$$),
  'P0001 linkyo:conflict duplicate', 'the same address again, written otherwise, is a duplicate');
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org/k.ics', 'Vierter')$$),
  'P0001 linkyo:limit calendars', 'a fourth calendar is refused (at most three)');
select pg_temp.act_as(null);
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal.example.org/k.ics', null)$$),
  'P0001 linkyo:forbidden', 'signed out: forbidden');
reset role;
set local role anon;
select throws_ok($$select public.booking_calendar_add('https://cal.example.org/k.ics', null)$$, '42501', null,
  'a visitor cannot call it at all');
reset role;

-- Labels: written ones are trimmed with their whitespace collapsed; otherwise the host.
set local role authenticated;
select pg_temp.act_as('mona');
select is(public.booking_calendar_add('https://cal.example.org/m.ics', '  Privat' || chr(9) || '  Kalender ') - 'id',
  '{"label": "Privat Kalender", "host": "cal.example.org"}'::jsonb, 'a written label is trimmed and its whitespace collapsed');
select is(public.booking_calendar_add('https://calendars.a-very-long-subdomain-name.example.org/m.ics', null) ->> 'label',
  'calendars.a-very-long-subdomain-name.exa', 'without a label, another host is the label, cut to 40 characters');
select is(public.booking_calendar_add('https://google.com/m.ics', null) ->> 'label', 'Google', 'google.com itself is Google');
reset role;
-- Mona removes and adds again: the 11th add of a day is refused, removals or not.
delete from public.connections where profile_id = pg_temp.uid('mona');
set local role authenticated;
select pg_temp.act_as('mona');
do $$
begin
  for i in 4 .. 10 loop
    perform public.booking_calendar_remove((public.booking_calendar_add(format('https://cal-%s.example.org/m.ics', i), null) ->> 'id')::uuid);
  end loop;
end;
$$;
select is(pg_temp.error_of($$select public.booking_calendar_add('https://cal-11.example.org/m.ics', null)$$),
  'P0001 linkyo:limit calendar_adds', 'the 11th add within 24 hours is refused, even after removals');
reset role;
select pg_temp.clock('2027-03-02 08:01');
set local role authenticated;
select pg_temp.act_as('mona');
select is(public.booking_calendar_add('https://cal-11.example.org/m.ics', 'Mona') ->> 'label', 'Mona', 'a day later it works again');
reset role;
select pg_temp.clock('2027-03-01 08:00');

-- ── 4. The owner's list: label and host, never the address ──────────────────────────────────
set local role authenticated;
select pg_temp.act_as('kalle');
select is((select array_agg(c.label order by c.n) from public.my_booking_calendars() with ordinality as c (id, label, host,
    state, stale, last_read_at, last_ok_at, last_error, events, created_at, n)),
  array['Google', 'Outlook', 'iCloud'], 'Kalle sees his three calendars, oldest first');
select is((select array_agg(distinct k order by k) from public.my_booking_calendars() c, jsonb_object_keys(to_jsonb(c)) k),
  array['created_at', 'events', 'host', 'id', 'label', 'last_error', 'last_ok_at', 'last_read_at', 'stale', 'state'],
  'with exactly these keys: no url, vault_secret_id, url_hash, etag or claim');
select pg_temp.act_as('olaf');
select is((select count(*)::int from public.my_booking_calendars()), 0, 'Olaf sees none of them');
reset role;
-- Stale: 30 minutes without a good read (since the add when there never was one).
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 08:00') - interval '29 minutes 59 seconds'
  where id = pg_temp.conn('kalle', 'Google');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 08:00') - interval '30 minutes'
  where id = pg_temp.conn('kalle', 'Outlook');
update public.connections set created_at = pg_temp.berlin('2027-03-01 08:00') - interval '29 minutes'
  where id = pg_temp.conn('kalle', 'iCloud');
set local role authenticated;
select pg_temp.act_as('kalle');
select is((select array_agg(c.label || ':' || c.stale::text order by c.label collate "C") from public.my_booking_calendars() c),
  array['Google:false', 'Outlook:true', 'iCloud:false'], 'stale is false at 29 min 59 s and true at 30 min');
reset role;
update public.connections set created_at = pg_temp.berlin('2027-03-01 08:00') - interval '30 minutes'
  where id = pg_temp.conn('kalle', 'iCloud');
set local role authenticated;
select pg_temp.act_as('kalle');
select is((select c.stale from public.my_booking_calendars() c where c.label = 'iCloud'), true,
  'a calendar never read turns stale 30 minutes after it was added');
reset role;
update public.connections set created_at = pg_temp.berlin('2027-03-01 08:00'), last_ok_at = null
  where profile_id = pg_temp.uid('kalle');

-- ── 5. Removing a calendar ────────────────────────────────────────────────────────────────
select pg_temp.clock('2027-03-01 08:00');
select pg_temp.agrees('gerd');
set local role authenticated;
select pg_temp.act_as('gerd');
select public.booking_calendar_add('https://gerd.example.org/remove.ics', 'Weg');
select public.booking_calendar_add('https://gerd.example.org/stays.ics', 'Bleibt');
reset role;
select pg_temp.busy(pg_temp.conn('gerd', 'Weg'), '2027-03-03 10:00', '2027-03-03 11:00');
update public.connections set created_at = pg_temp.berlin('2027-03-01 08:00') - interval '7 hours'
  where id = pg_temp.conn('gerd', 'Weg');
update public.booking_settings set enabled = true where profile_id = pg_temp.uid('gerd');
select is(public.booking_calendar_failed(pg_temp.conn('gerd', 'Weg'), pg_temp.claim_of(pg_temp.conn('gerd', 'Weg')), 'timeout', false),
  'stale', 'fixture: a failed read 7 hours after the add queues an alert');
create temporary table removed as select pg_temp.conn('gerd', 'Weg') as id;
grant select on pg_temp.removed to authenticated;
set local role authenticated;
select pg_temp.act_as('mona');
select is(pg_temp.error_of(format($$select public.booking_calendar_remove(%L)$$, (select id from pg_temp.removed))),
  'P0001 linkyo:notFound', 'another account''s calendar is not found');
select is(pg_temp.error_of(format($$select public.booking_calendar_remove(%L)$$, gen_random_uuid())),
  'P0001 linkyo:notFound', 'nor is one that does not exist');
select pg_temp.act_as('gerd');
select lives_ok(format($$select public.booking_calendar_remove(%L)$$, (select id from pg_temp.removed)), 'Gerd removes his own');
reset role;
select is((select s.decrypted_secret || '|' || s.name from vault.decrypted_secrets s where s.id = (
    select c.vault_secret_id from public.connections c where c.id = pg_temp.conn('gerd', 'Bleibt'))),
  'https://gerd.example.org/stays.ics|calendar:' || pg_temp.conn('gerd', 'Bleibt'), 'the other calendar keeps its address');
select is((select s.decrypted_secret || '|' || s.name from vault.decrypted_secrets s
    where s.name = 'calendar-removed:' || (select id from pg_temp.removed)), '|calendar-removed:' || (select id from pg_temp.removed),
  'the removed address is emptied in Vault and renamed calendar-removed:<id>');
select is((select count(*)::int from vault.secrets s where s.name = 'calendar:' || (select id from pg_temp.removed)), 0,
  'no calendar:<id> entry is left');
select is((select count(*)::int from public.booking_busy y where y.connection_id = (select id from pg_temp.removed)), 0,
  'its busy times are gone');
select is((select n.state || ':' || n.last_error from public.booking_notifications n where n.kind = 'calendar_stale'
    and n.snapshot ->> 'calendar' is null and n.profile_id = pg_temp.uid('gerd')), 'superseded:removed',
  'its queued alert is superseded (and its snapshot emptied)');
select is((select revision from public.booking_settings where profile_id = pg_temp.uid('gerd')), 3,
  'the removal bumps the revision (two adds, one removal)');

-- ── 6. An account's deletion empties its calendar addresses ─────────────────────────────────
create temporary table gerd_secrets as
  select c.vault_secret_id as id, c.id as connection from public.connections c where c.profile_id = pg_temp.uid('gerd');
delete from auth.users where id = pg_temp.uid('gerd');
select is((select count(*)::int from public.connections c where c.profile_id = pg_temp.uid('gerd')), 0,
  'Gerd''s calendars go with his account');
select is((select array_agg(s.decrypted_secret || '|' || s.name) from vault.decrypted_secrets s
    join pg_temp.gerd_secrets g on g.id = s.id), array['|calendar-removed:' || (select connection from pg_temp.gerd_secrets)],
  'and their addresses are emptied in Vault inside the cascade');

-- ── 7. The job's claim ──────────────────────────────────────────────────────────────────────
select pg_temp.clock('2027-03-01 08:00');
set local role authenticated;
select pg_temp.act_as('olaf');
select public.booking_calendar_add('https://olaf.example.org/o.ics', 'Olaf');
reset role;
-- Mona keeps the one calendar she added a day later (section 3).
update public.connections set created_at = pg_temp.berlin('2027-03-01 08:00') where profile_id = pg_temp.uid('mona');

create temporary table job_claim as select * from public.booking_calendars_claim(10, 60, 840);
select is((select array_agg(j.id order by j.id) from pg_temp.job_claim j),
  (select array_agg(c.id order by c.id) from public.connections c where c.profile_id in (pg_temp.uid('kalle'), pg_temp.uid('mona'))),
  'the job claims every calendar of the accounts with bookings on, never read ones first; not Olaf''s (bookings off)');
select is((select array_agg(distinct j.claim is not null) from pg_temp.job_claim j), array[true], 'each with a claim');
select is((select j.url from pg_temp.job_claim j where j.id = pg_temp.conn('kalle', 'Outlook')),
  'https://outlook.office365.com/owa/calendar/ab12@example.com/cd34/calendar.ics', 'and the address read from Vault');
select is((select c.last_read_at::text || ' ' || c.claimed_until::text from public.connections c where c.id = pg_temp.conn('kalle', 'Outlook')),
  pg_temp.berlin('2027-03-01 08:00')::text || ' ' || pg_temp.berlin('2027-03-01 08:01')::text,
  'claiming marks the read and leases the row for 60 s');
select is((select j.time_zone || ' ' || j.window_from::text || ' ' || j.window_to::text from pg_temp.job_claim j
    where j.id = pg_temp.conn('kalle', 'Google')),
  'Europe/Berlin ' || (pg_temp.berlin('2027-03-01 08:00') - interval '1 day')::text || ' '
    || (pg_temp.berlin('2027-03-01 08:00') + interval '69 days')::text,
  'the window: a day back, and max_days_ahead (60) + 1 + 8 days ahead');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0) c
    where c.profile_id in (pg_temp.uid('kalle'), pg_temp.uid('mona'))), 0, 'a claimed row is not claimed again while its lease runs');
select pg_temp.clock_at(pg_temp.berlin('2027-03-01 08:01') + interval '1 second');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 840) c), 0,
  'after the lease, not before the minimum age (840 s)');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0) c
    where c.profile_id in (pg_temp.uid('kalle'), pg_temp.uid('mona'))), 4, 'with no minimum age the lapsed leases are claimed again');
select pg_temp.clock('2027-03-01 08:16');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 840) c), 4, 'and 14 minutes later by the job');
select pg_temp.clock('2027-03-01 08:20');
select is((select count(*)::int from public.booking_calendars_claim(0, 60, 0) c), 0, 'max_rows 0 claims nothing');
select is((select count(*)::int from public.booking_calendars_claim(2, 60, 0) c), 2, 'max_rows limits the claim');
select is((select count(*)::int from public.booking_calendars_claim(50, 60, 0) c), 2, 'the rest come with the next');
select pg_temp.clock('2027-03-01 08:30');
select is((select count(*)::int from public.booking_calendars_claim(1, 1, 0, null, pg_temp.conn('kalle', 'Google'), null) c), 1,
  'fixture: the owner''s read of Google');
select is((select c.claimed_until::text from public.connections c where c.id = pg_temp.conn('kalle', 'Google')),
  (pg_temp.berlin('2027-03-01 08:30') + interval '10 seconds')::text, 'a lease is at least 10 s');
select pg_temp.clock('2027-03-01 08:40');
select is((select count(*)::int from public.booking_calendars_claim(1, 9999, 0, null, pg_temp.conn('kalle', 'Google'), null) c), 1,
  'fixture: and again');
select is((select c.claimed_until::text from public.connections c where c.id = pg_temp.conn('kalle', 'Google')),
  (pg_temp.berlin('2027-03-01 08:40') + interval '120 seconds')::text, 'and at most 120 s');

-- Scope: the visitor's refresh by username, the owner's read of one calendar.
select pg_temp.clock('2027-03-01 09:00');
select is((select array_agg(c.id order by c.id) from public.booking_calendars_claim(10, 60, 0, 'Kalle-B7 ') c),
  (select array_agg(c.id order by c.id) from public.connections c where c.profile_id = pg_temp.uid('kalle')),
  'a handle claims that account''s calendars only');
select pg_temp.clock('2027-03-01 09:10');
select is((select array_agg(c.id) from public.booking_calendars_claim(10, 60, 0, null, null, pg_temp.uid('mona')) c),
  array[pg_temp.conn('mona', 'Mona')], 'an account claims its own');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0, 'olaf-b7') c), 0,
  'the visitor''s refresh skips an account with bookings off');
select is((select array_agg(c.id) from public.booking_calendars_claim(1, 60, 60, null, pg_temp.conn('olaf', 'Olaf'), pg_temp.uid('olaf')) c),
  array[pg_temp.conn('olaf', 'Olaf')], 'the owner''s read of one calendar works whatever enabled says');
select is((select count(*)::int from public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('kalle', 'Google'), pg_temp.uid('mona')) c),
  0, 'another account''s calendar is never claimed for this one');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0, 'nobody-b7') c), 0, 'an unknown handle claims nothing');
select pg_temp.clock('2027-03-01 09:10:30');
update public.connections set claim = null, claimed_until = null where id = pg_temp.conn('olaf', 'Olaf');
select is((select count(*)::int from public.booking_calendars_claim(1, 60, 60, null, pg_temp.conn('olaf', 'Olaf'), pg_temp.uid('olaf')) c),
  0, 'the owner''s read again within its minimum age (60 s) claims nothing');

-- A broken calendar: the job and the visitors' refresh retry it hourly; the owner's own read at once.
select pg_temp.clock('2027-03-01 12:00');
update public.connections set state = 'broken', last_error = 'gone', last_read_at = pg_temp.berlin('2027-03-01 11:01'),
    claim = null, claimed_until = null
  where id = pg_temp.conn('kalle', 'Outlook');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0) c where c.id = pg_temp.conn('kalle', 'Outlook')), 0,
  'the job leaves a broken calendar read 59 minutes ago');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0, 'kalle-b7') c where c.id = pg_temp.conn('kalle', 'Outlook')), 0,
  'as does the visitors'' refresh');
update public.connections set last_read_at = pg_temp.berlin('2027-03-01 11:00') where id = pg_temp.conn('kalle', 'Outlook');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0) c where c.id = pg_temp.conn('kalle', 'Outlook')), 1,
  'and takes it again after an hour');
update public.connections set last_read_at = pg_temp.berlin('2027-03-01 11:30'), claim = null, claimed_until = null
  where id = pg_temp.conn('kalle', 'Outlook');
select is((select count(*)::int from public.booking_calendars_claim(1, 60, 60, null, pg_temp.conn('kalle', 'Outlook'), pg_temp.uid('kalle')) c),
  1, 'the owner''s "Neu lesen" reads a broken calendar without waiting the hour');

-- A calendar whose Vault entry is empty is never handed out: it turns broken (not_found).
update public.connections set state = 'ok', last_error = null, claim = null, claimed_until = null where profile_id = pg_temp.uid('kalle');
select vault.update_secret((select c.vault_secret_id from public.connections c where c.id = pg_temp.conn('mona', 'Mona')), '');
select pg_temp.clock('2027-03-01 13:00');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0, null, null, pg_temp.uid('mona')) c), 0,
  'an emptied Vault entry hands out nothing');
select is((select c.state || ':' || c.last_error || ':' || (c.claim is null)::text from public.connections c
    where c.id = pg_temp.conn('mona', 'Mona')), 'broken:not_found:true', 'and marks the calendar broken (not_found)');

-- The window follows the services' own max_days_ahead.
update public.booking_services set max_days_ahead = 90 where profile_id = pg_temp.uid('kalle') and title = 'Gespräch';
select pg_temp.clock('2027-03-01 13:10');
select is((select c.window_to::text from public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('kalle', 'Google'), null) c),
  (pg_temp.berlin('2027-03-01 13:10') + interval '99 days')::text, 'a service that books 90 days ahead widens the window to 99 days');
update public.booking_services set max_days_ahead = null where profile_id = pg_temp.uid('kalle');

-- Conditional reads: the etag only while the last read was good, in the same zone and the stored spans reach far enough.
create function pg_temp.conditional(local text) returns text
language plpgsql as $$
begin
  update public.connections set claim = null, claimed_until = null where id = pg_temp.conn('kalle', 'Google');
  perform pg_temp.clock(local);
  return (select coalesce(c.etag, '-') || ' ' || coalesce(c.last_modified, '-')
    from public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('kalle', 'Google'), null) c);
end;
$$;
update public.connections set state = 'ok', etag = '"v1"', last_modified = 'Mon, 01 Mar 2027 12:00:00 GMT',
    window_end = pg_temp.berlin('2027-03-01 14:00') + interval '61 days', read_zone = 'Europe/Berlin'
  where id = pg_temp.conn('kalle', 'Google');
select is(pg_temp.conditional('2027-03-01 14:00'), '"v1" Mon, 01 Mar 2027 12:00:00 GMT',
  'a good read in the same zone that reaches the window gives its etag and last-modified');
select is(pg_temp.conditional('2027-03-01 14:01'), '- -', 'not when the stored spans fall short of the window');
update public.connections set window_end = pg_temp.berlin('2027-03-01 15:00') + interval '61 days' where id = pg_temp.conn('kalle', 'Google');
update public.booking_settings set time_zone = 'Europe/Vienna' where profile_id = pg_temp.uid('kalle');
select is(pg_temp.conditional('2027-03-01 14:02'), '- -', 'not after a change of zone');
update public.booking_settings set time_zone = 'Europe/Berlin' where profile_id = pg_temp.uid('kalle');
update public.connections set state = 'stale' where id = pg_temp.conn('kalle', 'Google');
select is(pg_temp.conditional('2027-03-01 14:03'), '- -', 'not when the last read was not good');
update public.connections set state = 'ok' where id = pg_temp.conn('kalle', 'Google');
select is(pg_temp.conditional('2027-03-01 14:04'), '"v1" Mon, 01 Mar 2027 12:00:00 GMT', 'and again once all three hold');

-- The account's own bookings are named, so their invites never block the owner's own moves. Those that are over too: a
-- booking moved to an earlier date may have left its old copy, with the same UID, on a later one.
create temporary table kalle_bookings as select
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-10 10:00'), 60, 'confirmed') as upcoming,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-02-28 09:00'), 60, 'cancelled_visitor') as yesterday,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2026-02-25 09:00'), 60, 'completed') as old,
  pg_temp.raw_booking('mona', pg_temp.berlin('2027-03-10 10:00'), 60, 'confirmed') as mona;
select is((select array_agg(o order by o) from public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('kalle', 'iCloud'), null) c,
    unnest(c.own_ids) o),
  (select array_agg(o order by o) from pg_temp.kalle_bookings b, unnest(array[b.upcoming, b.yesterday, b.old]) o),
  'own_ids holds the account''s bookings, any status and any age, and nobody else''s');
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, price_cents, currency, place_kind,
    place_label, place_detail, starts_at, ends_at, status, source, idempotency_key, request_hash)
  select 'LY-' || lpad(i::text, 6, '0'), pg_temp.uid('kalle'), 'Massage 60', 60, 'fixed', 6000, 'EUR', 'visit', 'Hausbesuch',
    'Berlin', x.starts, x.starts + interval '1 hour', 'completed', 'visitor', gen_random_uuid(), repeat('a', 64)
  from generate_series(1, 4999) i, lateral (select pg_temp.berlin('2026-12-01 10:00') - make_interval(hours => i) as starts) x;
select pg_temp.clock('2027-03-01 14:10');
select ok((select cardinality(c.own_ids) = 5000 and c.own_ids @> array[b.upcoming, b.yesterday] and not b.old = any (c.own_ids)
    from pg_temp.kalle_bookings b, public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('kalle', 'iCloud'), null) c),
  'at most 5000, the latest ones');
delete from public.bookings where profile_id in (pg_temp.uid('kalle'), pg_temp.uid('mona'));

-- ── 8. Store, not modified, failed ──────────────────────────────────────────────────────────
select pg_temp.clock('2027-03-01 15:00');
update public.connections set claim = null, claimed_until = null, state = 'new', etag = null, last_modified = null,
    window_end = null, read_zone = null, last_ok_at = null
  where profile_id = pg_temp.uid('kalle');
create temporary table stored as select pg_temp.claim_of(pg_temp.conn('kalle', 'Google')) as claim;
select is(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), gen_random_uuid(), '[]'::jsonb, null, null,
    pg_temp.berlin('2027-05-10 00:00'), 'Europe/Berlin'), false, 'a store without the row''s claim answers false');
select is((select c.state from public.connections c where c.id = pg_temp.conn('kalle', 'Google')), 'new', 'and changes nothing');
select ok(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), (select claim from pg_temp.stored),
    jsonb_build_array(
      jsonb_build_object('start', pg_temp.berlin('2027-03-03 10:00'), 'end', pg_temp.berlin('2027-03-03 11:00'), 'allDay', false),
      jsonb_build_object('start', pg_temp.berlin('2027-03-04 00:00'), 'end', pg_temp.berlin('2027-03-05 00:00'), 'allDay', true)),
    '"etag-1"', 'Mon, 01 Mar 2027 14:00:00 GMT', pg_temp.berlin('2027-05-10 00:00'), 'Europe/Berlin'),
  'a store under the claim answers true');
select is((select array_agg(y.span::text || ' ' || y.all_day::text order by lower(y.span)) from public.booking_busy y
    where y.connection_id = pg_temp.conn('kalle', 'Google')),
  array[tstzrange(pg_temp.berlin('2027-03-03 10:00'), pg_temp.berlin('2027-03-03 11:00'))::text || ' false',
    tstzrange(pg_temp.berlin('2027-03-04 00:00'), pg_temp.berlin('2027-03-05 00:00'))::text || ' true'],
  'the spans are stored, the all-day one flagged');
select is((select c.state || ' ' || c.events || ' ' || c.etag || ' ' || c.last_modified || ' ' || c.read_zone || ' '
      || (c.window_end = pg_temp.berlin('2027-05-10 00:00'))::text || ' ' || (c.last_ok_at = pg_temp.berlin('2027-03-01 15:00'))::text
      || ' ' || (c.claim is null and c.claimed_until is null)::text
    from public.connections c where c.id = pg_temp.conn('kalle', 'Google')),
  'ok 2 "etag-1" Mon, 01 Mar 2027 14:00:00 GMT Europe/Berlin true true true',
  'the calendar is ok with its count, etag, last-modified, window end, zone and the good read; the claim is released');
select is(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), (select claim from pg_temp.stored), '[]'::jsonb, null, null,
    null, null), false, 'the same claim cannot store twice');
select pg_temp.clock('2027-03-01 15:15');
select is(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')),
    jsonb_build_array(jsonb_build_object('start', pg_temp.berlin('2027-03-03 10:00'), 'end', pg_temp.berlin('2027-03-03 11:00'))),
    repeat('e', 250), repeat('m', 70), pg_temp.berlin('2027-05-10 00:00'), 'Europe/Berlin'), true, 'the next read stores again');
select is((select count(*)::int from public.booking_busy y where y.connection_id = pg_temp.conn('kalle', 'Google')), 1,
  'replacing the spans (allDay defaults to false)');
select is((select char_length(c.etag) || ' ' || char_length(c.last_modified) from public.connections c
    where c.id = pg_temp.conn('kalle', 'Google')), '200 64', 'an over-long etag and last-modified are cut to the columns');
select is(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')),
    jsonb_build_array(jsonb_build_object('start', pg_temp.berlin('2027-03-03 10:00'), 'end', pg_temp.berlin('2027-03-03 11:00'))),
    '   ', 'Mon,' || chr(10) || ' 01 Mar', pg_temp.berlin('2027-05-10 00:00'), 'Europe/Berlin'), true, 'blank values store');
select is((select coalesce(c.etag, '-') || ' ' || coalesce(c.last_modified, '-') from public.connections c
    where c.id = pg_temp.conn('kalle', 'Google')), '- -', 'a blank etag and a last-modified with a control character become null');
select is(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')),
    '[]'::jsonb, 'a b', null, pg_temp.berlin('2027-05-10 00:00'), 'Europe/Berlin'), true, 'an empty calendar stores');
select is((select coalesce(c.etag, '-') || ' ' || c.events || ' ' || (select count(*) from public.booking_busy y where y.connection_id = c.id)
    from public.connections c where c.id = pg_temp.conn('kalle', 'Google')), '- 0 0', 'with no spans; an etag with a space becomes null');
select is(pg_temp.error_of(format($$select public.booking_calendar_store(%L, %L, (select jsonb_agg(jsonb_build_object(
      'start', '2027-03-03 10:00+00'::timestamptz + make_interval(mins => i), 'end', '2027-03-03 10:00+00'::timestamptz + make_interval(mins => i + 1)))
      from generate_series(1, 5001) i), null, null, null, null)$$,
    pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')))),
  'P0001 linkyo:invalid spans', '5001 spans are refused');
select is(pg_temp.error_of(format($$select public.booking_calendar_store(%L, %L, (select jsonb_agg(jsonb_build_object(
      'start', '2027-03-03 10:00+00'::timestamptz + make_interval(mins => i), 'end', '2027-03-03 10:00+00'::timestamptz + make_interval(mins => i + 1)))
      from generate_series(1, 5000) i), null, null, null, null)$$,
    pg_temp.conn('kalle', 'Google'), (select c.claim from public.connections c where c.id = pg_temp.conn('kalle', 'Google')))),
  'ok', '5000 are stored');
select is((select c.events from public.connections c where c.id = pg_temp.conn('kalle', 'Google')), 5000, 'all of them');
select is(pg_temp.error_of(format($$select public.booking_calendar_store(%L, %L, '[{"start": "2027-03-03T10:00:00Z", "end": "2027-03-03T10:00:00Z"}]', null, null, null, null)$$,
    pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')))),
  'P0001 linkyo:invalid spans', 'a span that ends at its start is refused');
select is(pg_temp.error_of(format($$select public.booking_calendar_store(%L, %L, '[{"start": "gestern", "end": "heute"}]', null, null, null, null)$$,
    pg_temp.conn('kalle', 'Google'), (select c.claim from public.connections c where c.id = pg_temp.conn('kalle', 'Google')))),
  'P0001 linkyo:invalid spans', 'as is one that is not a time');
select is(pg_temp.error_of(format($$select public.booking_calendar_store(%L, %L, '{"start": "2027-03-03T10:00:00Z"}', null, null, null, null)$$,
    pg_temp.conn('kalle', 'Google'), (select c.claim from public.connections c where c.id = pg_temp.conn('kalle', 'Google')))),
  'P0001 linkyo:invalid spans', 'and anything that is not a list');
select is((select c.events from public.connections c where c.id = pg_temp.conn('kalle', 'Google')), 5000, 'a refused store changes nothing');
delete from public.booking_busy where connection_id = pg_temp.conn('kalle', 'Google');

select ok((select strpos(p.prosrc, 'from public.profiles p') between 1 and strpos(p.prosrc, 'for update')
      and strpos(p.prosrc, 'for key share') between 1 and strpos(p.prosrc, 'for update')
    from pg_proc p where p.oid = 'public.booking_calendar_store(uuid,uuid,jsonb,text,text,timestamptz,text)'::regprocedure),
  'a store takes the profile in key share before the calendar''s row, the order of an account''s deletion (B7 review)');

-- Not modified (304): a good read that keeps the spans.
select pg_temp.clock('2027-03-01 15:30');
select pg_temp.busy(pg_temp.conn('kalle', 'Google'), '2027-03-03 10:00', '2027-03-03 11:00');
update public.connections set claim = null, claimed_until = null, state = 'stale', last_error = 'timeout'
  where id = pg_temp.conn('kalle', 'Google');
select is(public.booking_calendar_not_modified(pg_temp.conn('kalle', 'Google'), gen_random_uuid()), false,
  'not modified without the claim answers false');
select ok(public.booking_calendar_not_modified(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google'))),
  'with it, true');
select is((select c.state || ' ' || coalesce(c.last_error, '-') || ' ' || (c.last_ok_at = pg_temp.berlin('2027-03-01 15:30'))::text
      || ' ' || (c.claim is null)::text || ' ' || (select count(*) from public.booking_busy y where y.connection_id = c.id)
    from public.connections c where c.id = pg_temp.conn('kalle', 'Google')), 'ok - true true 1',
  'the calendar is ok again with a good read now; its spans stay');

-- Failed: transient → stale, permanent → broken.
select is(public.booking_calendar_failed(pg_temp.conn('kalle', 'Google'), gen_random_uuid(), 'timeout', false), null,
  'a failure without the claim answers null');
select is(public.booking_calendar_failed(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')),
  'timeout', false), 'stale', 'a transient failure makes it stale');
select is((select c.state || ' ' || c.last_error || ' ' || (c.claim is null)::text || ' ' || (c.last_ok_at = pg_temp.berlin('2027-03-01 15:30'))::text
    from public.connections c where c.id = pg_temp.conn('kalle', 'Google')), 'stale timeout true true',
  'with its code, the claim released and the last good read kept');
select is(public.booking_calendar_failed(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')),
  'gone', true), 'broken', 'a permanent failure breaks it');
select is(pg_temp.error_of(format($$select public.booking_calendar_failed(%L, %L, 'teapot', false)$$,
    pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')))),
  'P0001 linkyo:invalid code', 'an unknown code is refused');
select is((select count(*)::int from public.booking_busy y where y.connection_id = pg_temp.conn('kalle', 'Google')), 1,
  'a failure keeps the last copy of the spans');

-- ── 9. The 6-hour alert: one outbox row per calendar and Berlin day ────────────────────────
delete from public.booking_notifications where profile_id = pg_temp.uid('kalle');
update public.connections set claim = null, claimed_until = null, state = 'ok', last_error = null where profile_id = pg_temp.uid('kalle');
/** A failed read by a job that has been trying every 15 minutes. */
create function pg_temp.fail(connection uuid) returns text
language sql as $$
  update public.connections set last_read_at = public.booking_clock() - interval '15 minutes' where id = connection;
  select public.booking_calendar_failed(connection, pg_temp.claim_of(connection), 'http_error', false);
$$;
create function pg_temp.alerts(connection uuid) returns integer
language sql stable as $$
  select count(*)::int from public.booking_notifications n where n.kind = 'calendar_stale' and n.dedupe_key like 'calendar_stale:' || connection || ':%';
$$;
select pg_temp.clock('2027-03-01 16:00');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 16:00') - interval '5 hours 59 minutes'
  where id = pg_temp.conn('kalle', 'Google');
select pg_temp.fail(pg_temp.conn('kalle', 'Google'));
select is(pg_temp.alerts(pg_temp.conn('kalle', 'Google')), 0, 'at 5 h 59 min without a good read: no alert');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 16:00') - interval '6 hours'
  where id = pg_temp.conn('kalle', 'Google');
select pg_temp.fail(pg_temp.conn('kalle', 'Google'));
select is(pg_temp.alerts(pg_temp.conn('kalle', 'Google')), 1, 'at 6 h: one alert');
select is((select n.kind || ' ' || coalesce(n.booking_id::text, 'null') || ' ' || n.recipient || ' ' || n.state || ' ' || n.sequence
      || ' ' || n.nth || ' ' || n.dedupe_key || ' ' || (n.due_at = pg_temp.berlin('2027-03-01 16:00'))::text
      || ' ' || (n.expires_at = pg_temp.berlin('2027-03-02 16:00'))::text || ' ' || (n.claim is null)::text
    from public.booking_notifications n where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':%'),
  'calendar_stale null owner queued 0 0 calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':2027-03-01 true true true',
  'kind calendar_stale, no booking, to the owner, queued and unclaimed for the job, due now, expiring in 24 h, deduplicated by calendar and Berlin day');
select is((select n.snapshot - 'owner' - 'calendar' from public.booking_notifications n
    where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':%'),
  '{"kind": "calendar_stale", "recipient": "owner", "busyStale": "open"}'::jsonb, 'the snapshot names the kind and busy_stale');
select is((select n.snapshot -> 'calendar' from public.booking_notifications n
    where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':%'),
  jsonb_build_object('id', pg_temp.conn('kalle', 'Google'), 'label', 'Google', 'host', 'calendar.google.com',
    'lastOkAt', pg_temp.berlin('2027-03-01 10:00'), 'since', pg_temp.berlin('2027-03-01 10:00'), 'known', true),
  'the calendar by id, label and host with its last good read, and that its busy times are kept: never its address');
select is((select n.snapshot -> 'owner' from public.booking_notifications n
    where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':%'),
  '{"displayName": "Kalle Studio", "email": "kalle@example.com", "locale": "de", "timeZone": "Europe/Berlin", "discreet": false}'::jsonb,
  'and the owner: name, the account''s address (no verified notification address), language, zone');
select is(pg_temp.fail(pg_temp.conn('kalle', 'Google')), 'stale', 'a second failure the same Berlin day');
select is(pg_temp.alerts(pg_temp.conn('kalle', 'Google')), 1, 'adds no alert');
select pg_temp.clock('2027-03-01 23:59');
select pg_temp.fail(pg_temp.conn('kalle', 'Google'));
select is(pg_temp.alerts(pg_temp.conn('kalle', 'Google')), 1, 'nor one at 23:59 Berlin');
-- In winter Berlin is UTC+1: 23:30 UTC on 1 March is 00:30 on 2 March in Berlin, the next day (under any session zone).
select set_config('timezone', 'America/Los_Angeles', true);
select pg_temp.clock_at('2027-03-01 23:30+00');
select pg_temp.fail(pg_temp.conn('kalle', 'Google'));
select is(pg_temp.alerts(pg_temp.conn('kalle', 'Google')), 2, 'the next Berlin day adds one');
select ok(exists (select 1 from public.booking_notifications n
    where n.dedupe_key = 'calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':2027-03-02'),
  'dated by Berlin time: a failure at 23:30 UTC in winter belongs to the next date');
select set_config('timezone', 'UTC', true);
-- A verified notification address takes the alert.
update public.booking_settings set notify_email = 'termine@kalle.example.org', notify_email_verified_at = now()
  where profile_id = pg_temp.uid('kalle');
select is(public.booking_owner_contact(pg_temp.uid('kalle')) ->> 'email', 'termine@kalle.example.org',
  'with a verified notification address the alert goes there');
update public.booking_settings set notify_email_verified_at = null where profile_id = pg_temp.uid('kalle');
select is(public.booking_owner_contact(pg_temp.uid('kalle')) ->> 'email', 'kalle@example.com', 'unverified, to the account''s address');
-- No alert while bookings are off.
select pg_temp.clock('2027-03-01 16:00');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 08:00') where id = pg_temp.conn('olaf', 'Olaf');
select is(pg_temp.fail(pg_temp.conn('olaf', 'Olaf')), 'stale', 'Olaf''s calendar fails 8 hours on');
select is(pg_temp.alerts(pg_temp.conn('olaf', 'Olaf')), 0, 'but bookings are off: no alert');
-- A good read supersedes the queued alert.
select pg_temp.clock_at('2027-03-02 00:00+00');
select ok(public.booking_calendar_store(pg_temp.conn('kalle', 'Google'), pg_temp.claim_of(pg_temp.conn('kalle', 'Google')), '[]'::jsonb,
  null, null, pg_temp.berlin('2027-05-10 00:00'), 'Europe/Berlin'), 'the calendar reads well again');
select is((select array_agg(n.state || ':' || coalesce(n.last_error, '-') || ':' || (n.snapshot = '{}'::jsonb)::text) from public.booking_notifications n
    where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'Google') || ':%'),
  array['superseded:recovered:true', 'superseded:recovered:true'], 'its queued alerts are superseded, snapshots emptied');
-- Not modified supersedes too; a claimed alert (in flight) is left to its sender.
select pg_temp.clock('2027-03-02 16:00');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-02 08:00') where id = pg_temp.conn('kalle', 'Outlook');
select pg_temp.fail(pg_temp.conn('kalle', 'Outlook'));
update public.connections set last_ok_at = pg_temp.berlin('2027-03-02 08:00') where id = pg_temp.conn('kalle', 'iCloud');
select pg_temp.fail(pg_temp.conn('kalle', 'iCloud'));
update public.booking_notifications set claim = gen_random_uuid(), claimed_until = pg_temp.berlin('2027-03-02 16:05')
  where dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'iCloud') || ':%';
select ok(public.booking_calendar_not_modified(pg_temp.conn('kalle', 'Outlook'), pg_temp.claim_of(pg_temp.conn('kalle', 'Outlook'))),
  'Outlook answers 304');
select is((select n.state from public.booking_notifications n where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'Outlook') || ':%'),
  'superseded', 'which supersedes its alert');
select ok(public.booking_calendar_not_modified(pg_temp.conn('kalle', 'iCloud'), pg_temp.claim_of(pg_temp.conn('kalle', 'iCloud'))),
  'iCloud answers 304');
select is((select n.state from public.booking_notifications n where n.dedupe_key like 'calendar_stale:' || pg_temp.conn('kalle', 'iCloud') || ':%'),
  'queued', 'but its alert, claimed by a sender, stays with that sender');

-- ── 10. Slots: busy times block starts, with the option's buffers and travel ───────────────
-- Massage 60 min at a home visit: 30 min travel before, a 15 min buffer after. Busy Wednesday 10:00–11:00 Berlin.
select pg_temp.clock('2027-03-01 08:00');
delete from public.booking_busy where profile_id = pg_temp.uid('kalle');
update public.connections set claim = null, claimed_until = null, state = 'ok', last_error = null,
    last_ok_at = pg_temp.berlin('2027-03-01 08:00'), last_read_at = pg_temp.berlin('2027-03-01 08:00')
  where profile_id = pg_temp.uid('kalle');
select pg_temp.busy(pg_temp.conn('kalle', 'Google'), '2027-03-03 10:00', '2027-03-03 11:00');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), '{}'::text[], 'fixture: Wednesday noon is free');
select is(pg_temp.problems('Massage', 60, '2027-03-03 09:00'), array['busy'], '09:00 is busy (it ends 10:00, +15 min)');
select is(pg_temp.problems('Massage', 60, '2027-03-03 09:45'), array['busy'], '09:45 is busy (it ends 10:45)');
select is(pg_temp.problems('Massage', 60, '2027-03-03 11:00'), array['busy'], '11:00 is busy (30 min travel before)');
select is(pg_temp.problems('Massage', 60, '2027-03-03 08:45'), '{}'::text[], '08:45 is fine: it ends 09:45, +15 = 10:00');
select is(pg_temp.problems('Massage', 60, '2027-03-03 11:30'), '{}'::text[], '11:30 is fine: 11:00 + 30');
select is(pg_temp.problems('Gespräch', 30, '2027-03-03 09:30'), '{}'::text[],
  'a busy span has no buffers of its own: a talk without any ends at 10:00 and is fine');
select is(pg_temp.problems('Gespräch', 30, '2027-03-03 11:00'), '{}'::text[], 'and one starting at 11:00');
select is(pg_temp.problems('Gespräch', 30, '2027-03-03 10:45'), array['busy'], 'one inside is busy');
-- An all-day event counts only with busy_all_day.
select pg_temp.busy(pg_temp.conn('kalle', 'Outlook'), '2027-03-04 00:00', '2027-03-05 00:00', true);
select is(pg_temp.problems('Gespräch', 30, '2027-03-04 14:00'), array['busy'], 'an all-day event blocks the day (busy_all_day on)');
update public.booking_settings set busy_all_day = false where profile_id = pg_temp.uid('kalle');
select is(pg_temp.problems('Gespräch', 30, '2027-03-04 14:00'), '{}'::text[], 'not with busy_all_day off');
select is(pg_temp.problems('Gespräch', 30, '2027-03-03 10:15'), array['busy'], 'timed events still block then');
update public.booking_settings set busy_all_day = true where profile_id = pg_temp.uid('kalle');
-- Another account's busy times count for nothing.
select pg_temp.busy(pg_temp.conn('mona', 'Mona'), '2027-03-03 12:00', '2027-03-03 13:00');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), '{}'::text[], 'Mona''s busy times never block Kalle');
-- busy_stale: closed with a stale calendar closes every start, open keeps using the last copy.
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 07:29') where id = pg_temp.conn('kalle', 'iCloud');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), '{}'::text[], 'a stale calendar with busy_stale open blocks nothing new');
update public.booking_settings set busy_stale = 'closed' where profile_id = pg_temp.uid('kalle');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), array['busy'], 'with busy_stale closed every start is busy');
select is(pg_temp.problems('Massage', 60, '2027-03-25 12:00'), array['busy'], 'any day');
-- While bookings are off nothing reads the calendars, so their age closes nothing: the owner still moves and adds.
update public.booking_settings set enabled = false where profile_id = pg_temp.uid('kalle');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), '{}'::text[],
  'not while bookings are off: nobody reads the calendars then, and only the owner sets a time');
select is(pg_temp.problems('Massage', 60, '2027-03-03 09:00'), array['busy'], 'a busy time of the last copy still counts then');
update public.booking_settings set enabled = true where profile_id = pg_temp.uid('kalle');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 07:31') where id = pg_temp.conn('kalle', 'iCloud');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), '{}'::text[], 'a calendar read 29 minutes ago is not stale');
update public.connections set last_ok_at = null, created_at = pg_temp.berlin('2027-03-01 07:50') where id = pg_temp.conn('kalle', 'iCloud');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), '{}'::text[], 'nor is a new one never read, younger than 30 minutes');
update public.connections set created_at = pg_temp.berlin('2027-03-01 07:30') where id = pg_temp.conn('kalle', 'iCloud');
select is(pg_temp.problems('Massage', 60, '2027-03-03 12:00'), array['busy'], 'at 30 minutes it is');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 08:00') where id = pg_temp.conn('kalle', 'iCloud');
-- 'busy' comes after 'taken'.
select pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-03 10:00'), 30, 'confirmed');
select is(pg_temp.problems('Gespräch', 30, '2027-03-03 10:00'), array['taken', 'busy'], 'busy is judged after taken');
delete from public.bookings where profile_id = pg_temp.uid('kalle');
-- The writers: a visitor is refused with 'busy', the owner is warned.
select is(pg_temp.error_of(format($$select public.booking_create(jsonb_build_object('handle', 'kalle-b7', 'option_id', %L,
    'starts_at', %L, 'name', 'Vera Besucherin', 'email', 'vera@example.org', 'email_hmac', %L, 'global_hmac', %L,
    'ip_key', 'ip-b7', 'locale', 'de', 'time_zone', 'Europe/Berlin', 'idempotency_key', gen_random_uuid(),
    'request_hash', %L, 'address', 'Feldweg 7', 'early_text', 'Bitte schon vorher beginnen, {name}.', 'agreed',
    jsonb_path_query_first(public.booking_offer('kalle-b7'), '$.offer.services[*].options[*].agreed')))$$, pg_temp.opt('kalle', 'Massage', 60), pg_temp.berlin('2027-03-03 09:00'),
    pg_temp.hex('account:vera'), pg_temp.hex('global:vera'), pg_temp.hex('request:busy'))),
  'P0001 linkyo:busy', 'booking_create refuses a busy time with linkyo:busy');
select is(public.booking_visitor_answer(array['busy']), 'busy', 'which booking_visitor_answer names busy');
select is((select public.booking_owner_add(pg_temp.uid('kalle'), jsonb_build_object('option_id', pg_temp.opt('kalle', 'Gespräch', 30),
    'starts_at', pg_temp.berlin('2027-03-03 10:15'), 'name', 'Telefon', 'idempotency_key', 'b7000000-0000-4000-8000-0000000000a1'))
    - 'id'), '{"saved": false, "warnings": ["busy"]}'::jsonb, 'the owner''s own entry gets busy as a warning, unsaved');
select is((select x ->> 'saved' || ' ' || (x -> 'warnings')::text from public.booking_owner_add(pg_temp.uid('kalle'),
    jsonb_build_object('option_id', pg_temp.opt('kalle', 'Gespräch', 30), 'starts_at', pg_temp.berlin('2027-03-03 10:15'),
      'name', 'Telefon', 'idempotency_key', 'b7000000-0000-4000-8000-0000000000a2', 'override', true)) x),
  'true ["busy"]', 'and saves it with override (busy never flags a booking)');
select is((select b.flagged from public.bookings b where b.profile_id = pg_temp.uid('kalle')), false, 'unflagged');
delete from public.bookings where profile_id = pg_temp.uid('kalle');

-- ── 11. The engine's read: busy, busyClosed, calendarsDue ───────────────────────────────────
select pg_temp.busy(pg_temp.conn('kalle', 'Google'), '2027-04-20 10:00', '2027-04-20 11:00');
select pg_temp.busy(pg_temp.conn('kalle', 'iCloud'), '2027-03-02 23:30', '2027-03-03 00:30');
update public.booking_settings set busy_stale = 'open' where profile_id = pg_temp.uid('kalle');
create function pg_temp.availability() returns jsonb
language sql as $$ select public.booking_availability('kalle-b7', '2027-03-03', '2027-03-04', null); $$;
select is(pg_temp.availability() -> 'busy', jsonb_build_array(
    jsonb_build_object('start', pg_temp.berlin('2027-03-02 23:30'), 'end', pg_temp.berlin('2027-03-03 00:30')),
    jsonb_build_object('start', pg_temp.berlin('2027-03-03 10:00'), 'end', pg_temp.berlin('2027-03-03 11:00')),
    jsonb_build_object('start', pg_temp.berlin('2027-03-04 00:00'), 'end', pg_temp.berlin('2027-03-05 00:00'))),
  'busy lists the account''s spans around the dates, by start, the all-day one with busy_all_day on; not Mona''s, not April''s');
update public.booking_settings set busy_all_day = false where profile_id = pg_temp.uid('kalle');
select is(jsonb_array_length(pg_temp.availability() -> 'busy'), 2, 'without the all-day one when busy_all_day is off');
update public.booking_settings set busy_all_day = true where profile_id = pg_temp.uid('kalle');
select is(pg_temp.availability() -> 'busyClosed', 'false'::jsonb, 'busyClosed is false while every calendar is fresh');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 07:00') where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'busyClosed', 'false'::jsonb, 'and with a stale one under busy_stale open');
update public.booking_settings set busy_stale = 'closed' where profile_id = pg_temp.uid('kalle');
select is(pg_temp.availability() -> 'busyClosed', 'true'::jsonb, 'true with a stale one under busy_stale closed');
update public.connections set last_ok_at = pg_temp.berlin('2027-03-01 08:00') where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'busyClosed', 'false'::jsonb, 'false again once it reads well');
update public.booking_settings set busy_stale = 'open' where profile_id = pg_temp.uid('kalle');
select is(pg_temp.availability() -> 'calendarsDue', 'false'::jsonb, 'calendarsDue is false while every calendar was read within 15 minutes');
select pg_temp.clock('2027-03-01 08:15');
select is(pg_temp.availability() -> 'calendarsDue', 'true'::jsonb, 'true once one was read 15 minutes ago');
update public.connections set claim = gen_random_uuid(), claimed_until = pg_temp.berlin('2027-03-01 08:16') where profile_id = pg_temp.uid('kalle');
select is(pg_temp.availability() -> 'calendarsDue', 'false'::jsonb, 'false while they are being read (a live claim)');
update public.connections set claim = null, claimed_until = null, last_read_at = null where profile_id = pg_temp.uid('kalle');
select is(pg_temp.availability() -> 'calendarsDue', 'true'::jsonb, 'true for calendars never read');
update public.connections set last_read_at = pg_temp.berlin('2027-03-01 08:05') where profile_id = pg_temp.uid('kalle');
update public.connections set state = 'broken', last_read_at = pg_temp.berlin('2027-03-01 07:30') where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'calendarsDue', 'false'::jsonb, 'a broken calendar read 45 minutes ago is not due (the job retries it hourly)');
update public.connections set last_read_at = pg_temp.berlin('2027-03-01 07:15') where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'calendarsDue', 'true'::jsonb, 'after an hour it is');
-- A save asked for another read (reread): due a minute after the last attempt, as the claim hands it out.
update public.connections set last_read_at = pg_temp.berlin('2027-03-01 08:14') where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'calendarsDue', 'false'::jsonb, 'fixture: a broken calendar tried a minute ago is not due');
update public.connections set reread = true where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'calendarsDue', 'true'::jsonb, 'one that a save asks to be read again is, a minute after its last attempt');
update public.connections set last_read_at = pg_temp.berlin('2027-03-01 08:14') + interval '1 second'
  where id = pg_temp.conn('kalle', 'Outlook');
select is(pg_temp.availability() -> 'calendarsDue', 'false'::jsonb, 'not earlier');
update public.connections set reread = false where id = pg_temp.conn('kalle', 'Outlook');
update public.connections set state = 'ok', last_read_at = pg_temp.berlin('2027-03-01 08:05') where id = pg_temp.conn('kalle', 'Outlook');
select pg_temp.clock('2027-03-01 08:00');

-- The owner's week view reads the spans.
set local role authenticated;
select pg_temp.act_as('kalle');
select is((select array_agg(b.start_at::text || ' ' || b.end_at::text || ' ' || b.all_day::text order by b.start_at)
    from public.my_booking_busy(pg_temp.berlin('2027-03-03 00:00'), pg_temp.berlin('2027-03-04 00:00')) b),
  array[pg_temp.berlin('2027-03-02 23:30')::text || ' ' || pg_temp.berlin('2027-03-03 00:30')::text || ' false',
    pg_temp.berlin('2027-03-03 10:00')::text || ' ' || pg_temp.berlin('2027-03-03 11:00')::text || ' false'],
  'my_booking_busy: the owner''s spans overlapping the range, by start (the all-day one of Thursday is outside)');
select is((select count(*)::int from public.my_booking_busy(pg_temp.berlin('2027-03-01 00:00'), pg_temp.berlin('2027-03-08 00:00')) b
    where b.all_day), 1, 'all-day spans come flagged');
select is(pg_temp.error_of($$select * from public.my_booking_busy('2027-03-01 00:00+00', '2027-04-02 00:00+00')$$),
  'P0001 linkyo:invalid range', 'more than 31 days is refused');
select is(pg_temp.error_of($$select * from public.my_booking_busy('2027-03-02 00:00+00', '2027-03-01 00:00+00')$$),
  'P0001 linkyo:invalid range', 'as is a range that ends before it starts');
select pg_temp.act_as('mona');
select is((select count(*)::int from public.my_booking_busy(pg_temp.berlin('2027-03-03 00:00'), pg_temp.berlin('2027-03-04 00:00'))), 1,
  'Mona sees her own span only');
reset role;

-- ── 12. The private feed ────────────────────────────────────────────────────────────────────
select pg_temp.clock('2027-03-20 12:00');
create temporary table feed_rows as select
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-25 10:00'), 60, 'confirmed') as confirmed,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-26 10:00'), 60, 'requested', 'Jo') as requested,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-27 10:00'), 60, 'pending_code') as pending,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-28 10:00'), 60, 'cancelled_visitor') as cancelled,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-28 12:00'), 60, 'declined') as declined,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-28 14:00'), 60, 'expired') as expired,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-15 10:00'), 60, 'confirmed', null) as past_confirmed,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-10 10:00'), 60, 'completed') as completed,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-02-19 10:00'), 60, 'no_show') as no_show,
  pg_temp.raw_booking('kalle', pg_temp.berlin('2027-02-18 10:00'), 60, 'completed') as too_old,
  pg_temp.raw_booking('mona', pg_temp.berlin('2027-03-25 10:00'), 60, 'confirmed') as mona;
-- As postgres with Kalle's claims (temporary tables stay the test's): auth.uid() reads the claims, not the role.
select pg_temp.act_as('kalle');
create temporary table feed_token as select public.booking_feed_rotate() as token;
select ok((select token ~ '^[0-9a-f]{64}$' from pg_temp.feed_token), 'booking_feed_rotate hands out a token of 64 hex once');
select is((select feed_rotated_at from public.booking_settings where profile_id = pg_temp.uid('kalle')), pg_temp.berlin('2027-03-20 12:00'),
  'and records when (feed_rotated_at)');
create function pg_temp.feed() returns jsonb
language sql as $$ select public.booking_feed(pg_temp.hex((select token from pg_temp.feed_token))); $$;
select is(pg_temp.feed() - 'events', '{"locale": "de", "timeZone": "Europe/Berlin", "names": false}'::jsonb,
  'the feed answers the owner''s language and zone and whether names are on');
select is((select array_agg(e ->> 'id' order by e ->> 'start') from jsonb_array_elements(pg_temp.feed() -> 'events') e),
  (select array[no_show, completed, past_confirmed, confirmed, requested]::text[] from pg_temp.feed_rows),
  'upcoming requests and confirmations, plus the last 30 days (completed, no-show, confirmed); never holds, cancelled, declined or expired; by start');
select is((select array_agg(distinct k order by k) from jsonb_array_elements(pg_temp.feed() -> 'events') e, jsonb_object_keys(e) k),
  array['end', 'firstName', 'id', 'sequence', 'service', 'start', 'status', 'updatedAt'], 'each event has exactly these keys');
select is((select e - 'id' - 'updatedAt' from jsonb_array_elements(pg_temp.feed() -> 'events') e
    where e ->> 'id' = (select confirmed::text from pg_temp.feed_rows)),
  jsonb_build_object('sequence', 0, 'status', 'confirmed', 'start', pg_temp.berlin('2027-03-25 10:00'),
    'end', pg_temp.berlin('2027-03-25 11:00'), 'service', null, 'firstName', null), 'with names off no service and no name');
select ok(pg_temp.feed()::text !~ '(lena\.muster@example\.org|1234567|Feldweg|klingeln|Hausbesuch|"Berlin"|LY-)',
  'and never the visitor''s e-mail, phone, address or note, the place or the reference');
select ok((select p.prosrc !~ '(visitor_email|visitor_phone|visitor_address|visitor_note|place_detail|place_label|reference|email_hmac|token_version|request_hash)'
    from pg_proc p where p.oid = 'public.booking_feed(text)'::regprocedure), 'booking_feed never selects those columns');
set local role authenticated;
select pg_temp.act_as('kalle');
select public.booking_settings_save('{"feed_includes_names": true}', (select revision from public.booking_settings where profile_id = pg_temp.uid('kalle')));
reset role;
select is((select array_agg(coalesce(e ->> 'service', '-') || ' · ' || coalesce(e ->> 'firstName', '-') order by e ->> 'start')
    from jsonb_array_elements(pg_temp.feed() -> 'events') e),
  array['Massage 60 · Lena', 'Massage 60 · Lena', 'Massage 60 · -', 'Massage 60 · Lena', 'Massage 60 · Jo'],
  'names on: the service and the first word of the name; an erased name gives none');
select is(pg_temp.feed() -> 'names', 'true'::jsonb, 'and names says so');
-- An owner may paste a name whose words a no-break space or a tab holds together.
create function pg_temp.first_name(name text) returns text
language sql as $$
  update public.bookings set visitor_name = name where id = (select confirmed from pg_temp.feed_rows);
  select e ->> 'firstName' from jsonb_array_elements(pg_temp.feed() -> 'events') e
    where e ->> 'id' = (select confirmed::text from pg_temp.feed_rows);
$$;
select is((select array_agg(pg_temp.first_name(n) order by i) from unnest(array['Lena' || chr(160) || 'Muster',
      'Lena' || chr(8239) || 'Muster', 'Lena' || chr(9) || 'Muster', chr(160) || 'Lena Muster', 'Lena']) with ordinality as t (n, i)),
  array['Lena', 'Lena', 'Lena', 'Lena', 'Lena'], 'the first word ends at any white space, not only at an ordinary one');
select is(public.booking_feed(pg_temp.hex('unknown')), null, 'an unknown hash answers null');
select is(public.booking_feed('XYZ'), null, 'a malformed one too');
select is(public.booking_feed(upper(pg_temp.hex((select token from pg_temp.feed_token)))), null, 'upper-case hex too');
select is(public.booking_feed(null), null, 'and null');
update public.profiles set status = 'suspended' where id = pg_temp.uid('kalle');
select is(pg_temp.feed(), null, 'a suspended account''s feed answers null');
update public.profiles set status = 'active' where id = pg_temp.uid('kalle');
select pg_temp.clock('2027-03-20 12:05');
select pg_temp.act_as('kalle');
create temporary table feed_token_2 as select public.booking_feed_rotate() as token;
select is(pg_temp.feed(), null, 'after a rotation the old address answers null');
select isnt(public.booking_feed(pg_temp.hex((select token from pg_temp.feed_token_2))), null, 'and the new one answers');
select is((select feed_rotated_at from public.booking_settings where profile_id = pg_temp.uid('kalle')), pg_temp.berlin('2027-03-20 12:05'),
  'feed_rotated_at moves with it');
create temporary table revision_before_stop as select revision from public.booking_settings where profile_id = pg_temp.uid('kalle');
set local role authenticated;
select pg_temp.act_as('kalle');
select lives_ok($$select public.booking_feed_stop()$$, 'booking_feed_stop ends the subscription');
reset role;
select is(public.booking_feed(pg_temp.hex((select token from pg_temp.feed_token_2))), null, 'after it the address answers null');
select is((select coalesce(feed_token_hash, '-') || ' ' || coalesce(feed_rotated_at::text, '-') || ' ' || (revision - (select revision from pg_temp.revision_before_stop))
    from public.booking_settings where profile_id = pg_temp.uid('kalle')), '- - 1', 'the hash and the date are gone, the revision bumped');
set local role authenticated;
select pg_temp.act_as('kalle');
select is((select x -> 'settings' -> 'busy_all_day' from (select public.my_bookings_state() as x) s), 'true'::jsonb,
  'my_bookings_state carries busy_all_day');
select ok((select (x -> 'settings') ? 'feed_rotated_at' and not (x -> 'settings') ? 'feed_token_hash'
    from (select public.my_bookings_state() as x) s), 'and feed_rotated_at, never the hash');
reset role;
delete from public.bookings where profile_id in (pg_temp.uid('kalle'), pg_temp.uid('mona'));

-- ── 13. Settings: busy_all_day ────────────────────────────────────────────────────────────
create temporary table revision_before_save as select revision from public.booking_settings where profile_id = pg_temp.uid('kalle');
grant select on pg_temp.revision_before_save to authenticated;
set local role authenticated;
select pg_temp.act_as('kalle');
select is((public.booking_settings_save('{"busy_all_day": false}', (select revision from pg_temp.revision_before_save)) ->> 'revision')::int,
  (select revision + 1 from pg_temp.revision_before_save), 'booking_settings_save takes busy_all_day and bumps the revision');
select is((select busy_all_day from public.booking_settings where profile_id = pg_temp.uid('kalle')), false, 'saved');
select is(pg_temp.error_of(format($$select public.booking_settings_save('{"busy_everything": true}', %s)$$,
    (select revision + 1 from pg_temp.revision_before_save))), 'P0001 linkyo:invalid busy_everything', 'an unknown key is still refused');
select is(pg_temp.error_of(format($$select public.booking_settings_save('{"busy_all_day": "maybe"}', %s)$$,
    (select revision + 1 from pg_temp.revision_before_save))), 'P0001 linkyo:invalid settings', 'and a value that is not a boolean');
reset role;

-- ── 14. The cron job and worker_call ────────────────────────────────────────────────────────
select is((select c.schedule || ' ' || c.command || ' ' || c.username from cron.job c where c.jobname = 'linkyo-booking-calendars'),
  '*/15 * * * * select public.worker_call(''booking-calendars'') postgres', 'linkyo-booking-calendars wakes its route every 15 minutes');
select is((select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e where e.enumtypid = 'public.worker_job'::regtype),
  array['bookings', 'booking-calendars'], 'the enum holds the two jobs');
delete from vault.secrets where name in ('worker_origin', 'worker_secret', 'worker_env');
select vault.create_secret('https://linkyo.example', 'worker_origin');
select vault.create_secret('worker-secret', 'worker_secret');
select ok(public.worker_call('booking-calendars') is not null, 'worker_call(''booking-calendars'') is queued in pg_net');
select is((select q.url || ' ' || (q.headers ->> 'Authorization') || ' ' || q.timeout_milliseconds from net.http_request_queue q
    order by q.id desc limit 1), 'https://linkyo.example/api/maintenance/booking-calendars Bearer worker-secret 5000',
  'to the calendars route, with the worker secret and a 5 s timeout');
select ok(public.worker_call('bookings') is not null, 'the bookings job is unchanged');
select is((select q.url from net.http_request_queue q order by q.id desc limit 1), 'https://linkyo.example/api/maintenance/bookings',
  'and still posts to its own route');
select ok(public.booking_limit('calendar_read_minutes') = 15 and public.booking_limit('max_calendars') = 3
    and public.booking_limit('send_tries') = 6, 'booking_limit knows the calendar numbers and keeps the others');
select is(pg_temp.error_of($$select public.booking_heartbeat_beat('booking-calendars', true)$$), 'ok',
  'the heartbeat takes the job''s name');

-- ── 15. booking_owner_contact is the snapshot's owner ───────────────────────────────────────
create temporary table contact_booking as select pg_temp.raw_booking('kalle', pg_temp.berlin('2027-03-25 10:00'), 60, 'confirmed') as id;
update public.booking_settings set discreet_emails = true, owner_locale = 'ar' where profile_id = pg_temp.uid('kalle');
select is(public.booking_owner_contact(pg_temp.uid('kalle')),
  (select jsonb_object_agg(o.key, o.value) from public.bookings b,
      jsonb_each(public.booking_snapshot(b, 'owner_new', 'owner') -> 'owner') o
    where b.id = (select id from pg_temp.contact_booking) and o.key in ('displayName', 'email', 'locale', 'timeZone', 'discreet')),
  'booking_owner_contact equals booking_snapshot''s owner on displayName, email, locale, timeZone and discreet');
select is(public.booking_owner_contact(pg_temp.uid('kalle')) ->> 'locale', 'ar', 'the owner''s mail language (owner_locale)');
select is(public.booking_owner_contact(gen_random_uuid()), null, 'an unknown account has none');

-- ── 16. Who is read, in which order and since when (B7 review) ──────────────────────────────
-- Nele has two calendars and bookings on; the others' are held, so the job's claims below are hers.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('nele'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nele@example.com', '{"username":"nele-b7","locale":"de"}', '{}', now(), now(), now());
update public.connections set claim = gen_random_uuid(), claimed_until = 'infinity';
select pg_temp.clock('2027-04-01 08:00');
/** Saves Nele's settings on whatever revision they are. */
create function pg_temp.nele_saves(patch jsonb) returns void
language sql as $$
  select pg_temp.act_as('nele');
  select public.booking_settings_save(patch, coalesce((select revision from public.booking_settings where profile_id = pg_temp.uid('nele')), 0));
$$;
/** The job's claims now, by label, in the order it takes them one at a time; each is read well at once. */
create function pg_temp.job_reads(good boolean default true) returns text[]
language plpgsql as $$
declare
  taken text[] := '{}';
  c record;
begin
  loop
    select j.id, j.claim, x.label, j.window_to, j.time_zone into c
      from public.booking_calendars_claim(1, 60, 840) j join public.connections x on x.id = j.id;
    exit when c.id is null or cardinality(taken) >= 20;
    taken := taken || c.label;
    if good then
      perform public.booking_calendar_store(c.id, c.claim, '[]'::jsonb, null, null, c.window_to, c.time_zone);
    else
      perform public.booking_calendar_failed(c.id, c.claim, 'timeout', false);
    end if;
  end loop;
  return taken;
end;
$$;
/** The calendar's last attempt, and 'again' while a save asks for another read. */
create function pg_temp.nele_last_read(conn_label text) returns text
language sql stable as $$
  select coalesce(to_char(c.last_read_at at time zone 'Europe/Berlin', 'MM-DD HH24:MI'), 'never')
    || case when c.reread then ' again' else '' end
  from public.connections c where c.id = pg_temp.conn('nele', conn_label);
$$;
select pg_temp.nele_saves('{"enabled": true}');
select pg_temp.agrees('nele');
select public.booking_calendar_add('https://nele.example.org/a.ics', 'A');
select pg_temp.clock('2027-04-01 08:01');
select public.booking_calendar_add('https://nele.example.org/b.ics', 'B');
select is(pg_temp.job_reads(), array['A', 'B'], 'fixture: the job reads both of Nele''s calendars');

-- A read that failed or took long counts as an hour younger: a calendar that never answers holds a reader for 15 s, one
-- that answers after 14 s nearly as long, and a few of them would use up a run.
update public.connections set state = 'stale', last_error = 'timeout', last_read_at = pg_temp.berlin('2027-04-01 07:30')
  where id = pg_temp.conn('nele', 'A');
select pg_temp.clock('2027-04-01 08:16');
select is(pg_temp.job_reads(), array['B', 'A'], 'a calendar whose last read failed comes after the healthy ones');
update public.connections set last_read_at = pg_temp.berlin('2027-04-01 08:00'),
    last_ok_at = pg_temp.berlin('2027-04-01 08:00') + interval '14 seconds'
  where id = pg_temp.conn('nele', 'A');
select pg_temp.clock('2027-04-01 08:31');
select is(pg_temp.job_reads(), array['B', 'A'], 'so does one whose last read was good, but took 14 seconds');
update public.connections set last_read_at = pg_temp.berlin('2027-04-01 08:15'),
    last_ok_at = pg_temp.berlin('2027-04-01 08:15') + interval '5 seconds'
  where id = pg_temp.conn('nele', 'A');
select pg_temp.clock('2027-04-01 08:46');
select is(pg_temp.job_reads(), array['A', 'B'], 'not one that took 5 seconds: the longest unread comes first');
update public.connections set state = 'stale', last_error = 'timeout', last_read_at = pg_temp.berlin('2027-04-01 07:47')
  where id = pg_temp.conn('nele', 'A');
select pg_temp.clock('2027-04-01 09:01');
select is((select x.label from public.booking_calendars_claim(1, 60, 840) j join public.connections x on x.id = j.id), 'B',
  'a failed read of 07:47 comes after a good one of 08:46');
update public.connections set claim = null, claimed_until = null, last_read_at = pg_temp.berlin('2027-04-01 08:46')
  where id = pg_temp.conn('nele', 'B');
update public.connections set last_read_at = pg_temp.berlin('2027-04-01 07:45') where id = pg_temp.conn('nele', 'A');
select is(pg_temp.job_reads(), array['A', 'B'],
  'one of 07:45 comes before it: a timeout never shuts a calendar out for good of runs that are full');

-- A suspended account's calendars are not read, whoever asks.
update public.profiles set status = 'suspended' where id = pg_temp.uid('nele');
select pg_temp.clock('2027-04-01 09:16');
select is(pg_temp.job_reads(), '{}'::text[], 'the job reads no calendar of a suspended account');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 0, 'nele-b7') c), 0, 'nor does a visitor''s refresh');
select is((select count(*)::int from public.booking_calendars_claim(1, 60, 60, null, pg_temp.conn('nele', 'A'), pg_temp.uid('nele')) c), 0,
  'nor the owner''s own read');
update public.profiles set status = 'active' where id = pg_temp.uid('nele');
select pg_temp.clock('2027-04-03 08:00');
-- The owner saves before the next run: that must not hide how long ago the last attempt was.
select pg_temp.nele_saves('{"max_days_ahead": 180}');
select is(pg_temp.job_reads(false), array['A', 'B'], 'active again two days later, both are read, and both time out');
select is(pg_temp.alerts(pg_temp.conn('nele', 'A')) + pg_temp.alerts(pg_temp.conn('nele', 'B')), 0,
  'which sends no e-mail, whatever the owner saved before: nobody had tried for two days, so the 6 hours begin with this read');
select pg_temp.nele_saves('{"max_days_ahead": 60}');
do $$
begin
  for i in 1 .. 23 loop
    perform pg_temp.clock_at(pg_temp.berlin('2027-04-03 08:00') + make_interval(mins => 15 * i));
    perform pg_temp.job_reads(false);
  end loop;
end;
$$;
select is(pg_temp.alerts(pg_temp.conn('nele', 'A')), 0, 'nor after 5 h 45 min of failed reads');
select pg_temp.clock('2027-04-03 14:00');
update public.connections set events = null where id = pg_temp.conn('nele', 'B'); -- as the purge leaves it
select is(pg_temp.job_reads(false), array['A', 'B'], 'after 6 hours of them');
select is((select n.snapshot -> 'calendar' ->> 'since' from public.booking_notifications n
    where n.dedupe_key = 'calendar_stale:' || pg_temp.conn('nele', 'A') || ':2027-04-03'),
  (select to_jsonb(pg_temp.berlin('2027-04-03 08:00')) #>> '{}'), 'the owner hears of it, since the first of them');
select is((select array_agg(n.snapshot -> 'calendar' ->> 'known' order by n.snapshot -> 'calendar' ->> 'label') from public.booking_notifications n
    where n.dedupe_key = any (select 'calendar_stale:' || pg_temp.conn('nele', l) || ':2027-04-03' from unnest(array['A', 'B']) l)),
  array['true', 'false'], 'and whether the busy times of its last read are still there, or deleted');

-- Bookings switched on: the calendars are due at once, and the 6 hours begin.
select pg_temp.clock('2027-04-03 14:15');
select is(pg_temp.job_reads(), array['A', 'B'], 'fixture: both read well again');
update public.connections set state = 'broken', last_error = 'gone' where id = pg_temp.conn('nele', 'B');
select pg_temp.nele_saves('{"enabled": false}');
select pg_temp.clock('2027-04-03 19:00');
select is(pg_temp.job_reads(), '{}'::text[], 'with bookings off nothing is read (D-14)');
select pg_temp.clock('2027-04-03 19:05');
select is(public.booking_calendar_failed(pg_temp.conn('nele', 'A'), pg_temp.claim_of(pg_temp.conn('nele', 'A')), 'timeout', false), 'stale',
  'fixture: the owner''s own read of A fails meanwhile');
select is(public.booking_calendar_failed(pg_temp.conn('nele', 'B'), pg_temp.claim_of(pg_temp.conn('nele', 'B')), 'gone', true), 'broken',
  'fixture: and that of B');
select pg_temp.clock('2027-04-03 19:05:30');
select pg_temp.nele_saves('{"min_notice_minutes": 60}');
select is(array[pg_temp.nele_last_read('A'), pg_temp.nele_last_read('B')], array['04-03 19:05', '04-03 19:05'],
  'any other save leaves the calendars alone');
select pg_temp.nele_saves('{"enabled": true}');
select is(array[pg_temp.nele_last_read('A'), pg_temp.nele_last_read('B')], array['04-03 19:05 again', '04-03 19:05 again'],
  'switching bookings on asks for another read of every calendar, a broken one too');
select pg_temp.nele_saves('{"enabled": true}');
select pg_temp.clock('2027-04-03 19:05:59');
select is(pg_temp.job_reads(false), '{}'::text[], 'never within a minute of the last attempt');
select pg_temp.clock('2027-04-03 19:06');
select is(pg_temp.job_reads(false), array['B', 'A'], 'then at once, the broken one without its hour (first: it is not one that timed out)');
select pg_temp.clock('2027-04-03 20:20');
delete from public.booking_notifications where profile_id = pg_temp.uid('nele');
select is(pg_temp.job_reads(false), array['A', 'B'], 'fixture: a later run fails on both');
select is(pg_temp.alerts(pg_temp.conn('nele', 'A')), 0,
  'over 6 hours after the last good read, but one after bookings came on: no e-mail yet');
select is(pg_temp.job_reads(false), '{}'::text[], 'and a calendar that fails is not claimed again in the same run');

-- A change that outdates the stored copy brings the next read forward: the zone (all-day events) and more days ahead.
-- The last attempt stays, so no save lifts the brake of one read a minute.
select pg_temp.clock('2027-04-03 20:35');
select is(pg_temp.job_reads(), array['A', 'B'], 'fixture: both read well, 69 days ahead');
select pg_temp.nele_saves('{"max_days_ahead": 67}');
select is(pg_temp.nele_last_read('A'), '04-03 20:35', 'more days ahead that were read already need no new read');
select pg_temp.nele_saves('{"max_days_ahead": 180}');
select is(pg_temp.nele_last_read('A'), '04-03 20:35 again', 'days nobody has read ask for another read');
select pg_temp.clock('2027-04-03 20:35:59');
select is((select count(*)::int from public.booking_calendars_claim(10, 60, 840) c)
    + (select count(*)::int from public.booking_calendars_claim(10, 60, 900, 'nele-b7') c)
    + (select count(*)::int from public.booking_calendars_claim(1, 60, 60, null, pg_temp.conn('nele', 'A'), pg_temp.uid('nele')) c), 0,
  'nobody reads it within a minute of the last attempt: not the job, a visitor''s refresh or the owner');
select pg_temp.clock('2027-04-03 20:36');
select is((select count(*)::int from public.booking_calendars_claim(1, 60, 900, 'nele-b7') c), 1, 'a minute after it the visitors'' refresh does');
update public.connections set claim = null, claimed_until = null, last_read_at = pg_temp.berlin('2027-04-03 20:35'), reread = true
  where profile_id = pg_temp.uid('nele');
select is(pg_temp.job_reads(false), array['A', 'B'], 'and the job; fixture: that read fails');
select pg_temp.clock('2027-04-03 20:37');
select is(pg_temp.job_reads(false), '{}'::text[],
  'a copy that falls short does not make a failing calendar due again: one try, then the next run');
select pg_temp.nele_saves('{"max_days_ahead": 180, "policy": "Bitte pünktlich."}');
select is(pg_temp.nele_last_read('A'), '04-03 20:36', 'nor does a save that raises nothing');
-- An owner who saves between the claims of one run: each calendar is handed out once, in its turn.
create function pg_temp.saves_between_claims() returns text[]
language plpgsql as $$
declare
  taken text[] := '{}';
  c record;
begin
  for i in 1 .. 6 loop
    select j.id, j.claim, x.label, j.window_to, j.time_zone into c
      from public.booking_calendars_claim(1, 60, 840) j join public.connections x on x.id = j.id;
    if c.id is not null then
      taken := taken || c.label;
      perform public.booking_calendar_store(c.id, c.claim, '[]'::jsonb, null, null, c.window_to, c.time_zone);
    end if;
    perform pg_temp.nele_saves(jsonb_build_object('time_zone', case when i % 2 = 1 then 'Europe/Vienna' else 'Europe/Berlin' end));
  end loop;
  return taken;
end;
$$;
select pg_temp.clock('2027-04-03 20:51');
select is(pg_temp.saves_between_claims(), array['A', 'B'],
  'however often the owner saves meanwhile, a run hands each calendar out once, and none out of its turn');
select pg_temp.clock('2027-04-03 20:52');
select is(pg_temp.job_reads(), array['A', 'B'], 'a minute later what was saved is read, 189 days ahead');
select pg_temp.nele_saves('{"max_days_ahead": 60}');
select is(pg_temp.nele_last_read('A'), '04-03 20:52', 'fewer days need no new read');
update public.connections set state = 'broken', last_error = 'gone' where id = pg_temp.conn('nele', 'B');
select pg_temp.nele_saves('{"time_zone": "America/New_York"}');
select is(array[pg_temp.nele_last_read('A'), pg_temp.nele_last_read('B')], array['04-03 20:52 again', '04-03 20:52'],
  'another zone does: an all-day event is another day there; a broken calendar keeps its hour');
select pg_temp.clock('2027-04-03 20:53');
select is(pg_temp.job_reads(), array['A'], 'fixture: read in the new zone');
update public.connections set state = 'ok', last_error = null, read_zone = 'America/New_York' where id = pg_temp.conn('nele', 'B');
-- The same for a service of its own: a new one, one that is raised, and one that is only renamed.
insert into public.booking_services (profile_id, title, max_days_ahead) values (pg_temp.uid('nele'), 'Kurz', 60), (pg_temp.uid('nele'), 'Ohne', null);
select is(pg_temp.nele_last_read('A'), '04-03 20:53', 'a service within the days read needs no new read');
insert into public.booking_services (profile_id, title, max_days_ahead) values (pg_temp.uid('nele'), 'Weit', 120);
select is(array[pg_temp.nele_last_read('A'), pg_temp.nele_last_read('B')], array['04-03 20:53 again', '04-03 20:52'],
  'a new one that books further ahead asks for another read of the short calendar (B was read 189 days ahead)');
select pg_temp.clock('2027-04-03 20:54');
select is(pg_temp.job_reads(), array['A'], 'fixture: read 129 days ahead');
update public.booking_services set max_days_ahead = 121 where profile_id = pg_temp.uid('nele') and title = 'Weit';
select is(pg_temp.nele_last_read('A'), '04-03 20:54', 'raised within the days read: nothing');
update public.booking_services set max_days_ahead = 200 where profile_id = pg_temp.uid('nele') and title = 'Weit';
select is(array[pg_temp.nele_last_read('A'), pg_temp.nele_last_read('B')], array['04-03 20:54 again', '04-03 20:52 again'],
  'raised past them: both are to be read again');
select pg_temp.clock('2027-04-03 20:55');
select is(pg_temp.job_reads(false), array['B', 'A'], 'fixture: which fails');
update public.booking_services set max_days_ahead = 200, title = 'Weiter' where profile_id = pg_temp.uid('nele') and title = 'Weit';
select is(pg_temp.nele_last_read('A'), '04-03 20:55', 'a save that raises nothing leaves a failing calendar to its next run');
-- A save while a calendar's first read is on its way: its zone and its days are not known yet, so it is read again.
select pg_temp.clock('2027-04-03 20:56');
select public.booking_calendar_add('https://nele.example.org/c.ics', 'C');
/** C's first read, with `change` made while it runs. */
create function pg_temp.first_read_of_c(change text) returns text
language plpgsql as $$
declare
  c record;
begin
  update public.connections set state = 'new', last_read_at = null, last_ok_at = null, window_end = null, read_zone = null, reread = false
    where id = pg_temp.conn('nele', 'C');
  select * into c from public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('nele', 'C'), null);
  execute change;
  perform public.booking_calendar_store(c.id, c.claim, '[]'::jsonb, null, null, c.window_to, c.time_zone);
  return pg_temp.nele_last_read('C');
end;
$$;
select is(pg_temp.first_read_of_c('select 1'), '04-03 20:56', 'fixture: a first read with nothing saved meanwhile');
select is(pg_temp.first_read_of_c($$select pg_temp.nele_saves('{"time_zone": "Europe/Berlin"}')$$), '04-03 20:56 again',
  'another zone saved during a calendar''s first read asks for a second');
select is(pg_temp.first_read_of_c($$update public.booking_services set max_days_ahead = 220 where title = 'Weiter'$$), '04-03 20:56 again',
  'so do more days ahead');
delete from public.connections where id = pg_temp.conn('nele', 'C');

-- ── 17. The purge: busy times nobody reads any more, and cancelled bookings (B7 review; ADR §17) ────────
delete from public.booking_services where profile_id = pg_temp.uid('nele');
delete from public.booking_busy;
update public.connections set claim = null, claimed_until = null, state = 'ok', last_error = null, etag = '"v1"', last_modified = 'x',
    window_end = pg_temp.berlin('2027-07-01 00:00'), events = 2, last_ok_at = pg_temp.berlin('2027-05-02 05:00')
  where profile_id = pg_temp.uid('nele');
select pg_temp.busy(pg_temp.conn('nele', l), d || ' 10:00', d || ' 11:00')
  from unnest(array['A', 'B']) l, unnest(array['2027-05-30', '2027-05-31', '2027-06-20']) d;
create function pg_temp.left_of(conn_label text) returns text
language sql stable as $$
  select (select count(*) from public.booking_busy y where y.connection_id = c.id) || ' ' || coalesce(c.etag, '-') || ' '
    || coalesce(c.last_modified, '-') || ' ' || coalesce(c.window_end::date::text, '-') || ' ' || coalesce(c.events::text, '-')
  from public.connections c where c.id = pg_temp.conn('nele', conn_label);
$$;
select pg_temp.clock('2027-06-01 05:00');
select lives_ok($$select public.booking_purge()$$, 'the purge, 30 days to the hour after the last good read');
select is(pg_temp.left_of('A'), '3 "v1" x 2027-06-30 2', 'leaves the copy');
update public.connections set last_ok_at = last_ok_at - interval '1 minute' where id = pg_temp.conn('nele', 'A');
update public.connections set last_ok_at = null, created_at = pg_temp.berlin('2027-04-01 08:00'), claim = gen_random_uuid(),
  claimed_until = pg_temp.berlin('2027-06-01 05:01') where id = pg_temp.conn('nele', 'B');
select is((public.booking_purge() ->> 'busy')::int, 3, 'a minute later its busy times go');
select is(pg_temp.left_of('A'), '0 - - - -',
  'with the etag, last-modified and the window (an unchanged file, 304, would leave the calendar empty) and their count, which holds no more');
select is(pg_temp.left_of('B'), '3 "v1" x 2027-06-30 2', 'one that is being read right now is left to its reader');
update public.connections set claimed_until = pg_temp.berlin('2027-06-01 04:59') where id = pg_temp.conn('nele', 'B');
select public.booking_purge();
select is(pg_temp.left_of('B'), '0 - - - -', 'after a lapsed claim it goes too, counted from the add when nothing was ever read');
select is((select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'calendar:' || pg_temp.conn('nele', 'A')),
  'https://nele.example.org/a.ics', 'the address stays until the owner removes the calendar');
-- Busy times that are over go two days later, whatever becomes of the calendar.
update public.connections set last_ok_at = pg_temp.berlin('2027-06-01 04:00') where id = pg_temp.conn('nele', 'A');
select pg_temp.busy(pg_temp.conn('nele', 'A'), '2027-05-30 04:00', '2027-05-30 04:59');
select pg_temp.busy(pg_temp.conn('nele', 'A'), '2027-05-30 04:00', '2027-05-30 05:00');
select pg_temp.busy(pg_temp.conn('nele', 'A'), '2027-05-01 04:00', '2027-06-20 05:00');
select is((public.booking_purge() ->> 'busy')::int, 1, 'busy times that ended more than two days ago go');
select is((select count(*)::int from public.booking_busy y where y.connection_id = pg_temp.conn('nele', 'A')), 2, 'the others stay');

-- A cancelled booking keeps its row until its date: the creator's calendar may still hold its event, known by the id.
create temporary table closed_rows as select
  pg_temp.raw_booking('nele', pg_temp.berlin('2027-07-20 10:00'), 60, 'cancelled_visitor') as by_visitor,
  pg_temp.raw_booking('nele', pg_temp.berlin('2027-07-21 10:00'), 60, 'cancelled_owner') as by_owner,
  pg_temp.raw_booking('nele', pg_temp.berlin('2027-07-22 10:00'), 60, 'declined') as declined,
  pg_temp.raw_booking('nele', pg_temp.berlin('2027-07-23 10:00'), 60, 'cancelled_owner') as lately,
  pg_temp.raw_booking('nele', pg_temp.berlin('2027-05-20 10:00'), 60, 'cancelled_owner') as over;
update public.bookings set cancelled_at = pg_temp.berlin('2027-05-02 04:59'), updated_at = pg_temp.berlin('2027-05-02 04:59'),
    cancel_reason = 'Krank', email_hmac = pg_temp.hex('a'), email_global_hmac = pg_temp.hex('b'), visitor_time_zone = 'Europe/Berlin'
  where profile_id = pg_temp.uid('nele');
update public.bookings set cancelled_at = pg_temp.berlin('2027-05-02 05:01') where id = (select lately from pg_temp.closed_rows);
insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at, state, snapshot)
  select by_visitor, pg_temp.uid('nele'), 'cancelled', 'visitor', 1, 0, pg_temp.berlin('2027-05-02 05:00'), pg_temp.berlin('2027-07-20 11:00'),
    'sent', '{}'::jsonb from pg_temp.closed_rows;
create function pg_temp.nele_bookings() returns text[]
language sql stable as $$
  select array_agg(k.name || ':' || case when b.visitor_name is null and b.visitor_email is null and b.visitor_phone is null
        and b.visitor_address is null and b.visitor_note is null and b.cancel_reason is null and b.email_hmac is null
        and b.email_global_hmac is null and b.visitor_time_zone is null and b.request_hash = repeat('0', 64) then 'empty'
      when b.visitor_name is not null and b.cancel_reason is not null and b.request_hash <> repeat('0', 64) then 'whole' else 'partly' end
      order by k.name)
  from pg_temp.closed_rows r, jsonb_each_text(to_jsonb(r)) k (name, id) join public.bookings b on b.id = k.id::uuid;
$$;
select is((public.booking_purge() ->> 'closed')::int, 2, '30 days after they closed, a declined booking and a cancelled one whose date is past go');
select is(pg_temp.nele_bookings(), array['by_owner:empty', 'by_visitor:empty', 'lately:whole'],
  'one cancelled for a date still ahead stays without a trace of the visitor; a cancellation younger than that is untouched');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = (select by_visitor from pg_temp.closed_rows)), 0,
  'its settled e-mails go');
select ok((select c.own_ids @> array[r.by_visitor, r.by_owner] from pg_temp.closed_rows r,
    public.booking_calendars_claim(1, 60, 0, null, pg_temp.conn('nele', 'A'), null) c),
  'so its leftover event in the creator''s calendar still blocks nothing');
select pg_temp.clock('2027-07-20 10:59');
select public.booking_purge();
select is(pg_temp.nele_bookings(), array['by_owner:empty', 'by_visitor:empty', 'lately:empty'], 'until its end');
select pg_temp.clock('2027-07-23 11:01');
select public.booking_purge();
select is(pg_temp.nele_bookings(), null, 'then the rows go');

select * from finish();
rollback;
