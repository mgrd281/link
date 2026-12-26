-- Appointment booking, slice 1 (20261220100000_bookings.sql, ADR 0110 §1, §3–§6, §10, §12, §17; plan phase B2), with
-- the review's fixes (20261220120000_booking_review.sql; blocks marked "review n").
-- Each block names the line of the phase's acceptance list it proves (EW*/EG* are the critique's points).
-- The clock: public.booking_clock() is replaced inside this transaction so `test.clock` fixes the time every write and
-- job judges by; booking_reference_new() is replaced the same way to force a collision. Two things need two
-- connections and live in apps/web/e2e/bookings-db-real.spec.ts (@real): the race of the tick against the owner's
-- decision (EG7) and the 55P03 of a held settings row.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'chili' then 'b2000000-0000-4000-8000-000000000001'
    when 'mira' then 'b2000000-0000-4000-8000-000000000002'
    when 'nova' then 'b2000000-0000-4000-8000-000000000003'
    when 'vera' then 'b2000000-0000-4000-8000-000000000004'
    when 'luis' then 'b2000000-0000-4000-8000-000000000005'
    when 'pia' then 'b2000000-0000-4000-8000-000000000006'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** A Berlin wall-clock time ('2027-03-02 10:00') as an instant. */
create function pg_temp.berlin(local text) returns timestamptz
language sql immutable as $$
  select local::timestamp at time zone 'Europe/Berlin';
$$;

/** Fixes the clock of every booking write and job (null: the real clock again). */
create function pg_temp.clock(local text) returns void
language sql as $$
  select set_config('test.clock', coalesce(pg_temp.berlin(local)::text, ''), true);
$$;

create function pg_temp.hex(seed text) returns text
language sql immutable as $$
  select encode(extensions.digest(seed, 'sha256'), 'hex');
$$;

/** sqlstate, message and detail of a statement's error, or 'ok' (the statement's writes are undone either way on error). */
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

create function pg_temp.place(handle text, place_label text) returns uuid
language sql stable as $$
  select p.id from public.booking_places p where p.profile_id = pg_temp.uid(handle) and p.label = place_label;
$$;

create function pg_temp.opt(handle text, service_title text, option_minutes integer) returns uuid
language sql stable as $$
  select so.id from public.booking_service_options so join public.booking_services v on v.id = so.service_id
  where v.profile_id = pg_temp.uid(handle) and v.title = service_title and so.minutes = option_minutes;
$$;

/** What the page sends with a paid option: the digest its offer has now and the words beside the box; {} for a free one. */
create function pg_temp.agreed(handle text, option_id uuid) returns jsonb
language sql stable as $$
  select coalesce((
    select jsonb_build_object('agreed', o -> 'agreed', 'early_text', 'Bitte vor Ablauf der Widerrufsfrist beginnen, {name}.')
    from public.profiles p, jsonb_path_query(public.booking_offer_for(p.id, public.public_page(handle)), '$.services[*].options[*]') o
    where p.username = handle::citext and o ->> 'id' = agreed.option_id::text and o ? 'agreed'), '{}'::jsonb);
$$;

/** A visitor books as the create route would: both HMACs, the IP key, a fresh key and hash unless given. */
create function pg_temp.book(handle text, option_id uuid, starts timestamptz, email text default 'vera@example.org',
  ip text default 'ip-a', extra jsonb default '{}'::jsonb) returns jsonb
language sql as $$
  select public.booking_create(jsonb_build_object('handle', handle, 'option_id', option_id, 'starts_at', starts,
    'name', 'Vera Besucherin', 'email', email, 'email_hmac', pg_temp.hex('account:' || email),
    'global_hmac', pg_temp.hex('global:' || email), 'ip_key', ip, 'locale', 'de', 'time_zone', 'Europe/Berlin',
    'idempotency_key', gen_random_uuid(), 'request_hash', pg_temp.hex(gen_random_uuid()::text))
    || pg_temp.agreed(handle, option_id) || extra);
$$;

create function pg_temp.booking(booking_id uuid) returns public.bookings
language sql stable as $$
  select * from public.bookings where id = booking_id;
$$;

/** The code of a hold's newest queued code row (the mail's snapshot holds it until the row is sent). */
create function pg_temp.code_of(booking_id uuid) returns text
language sql stable as $$
  select n.snapshot ->> 'code' from public.booking_notifications n
  where n.booking_id = code_of.booking_id and n.kind = 'code' and n.state = 'queued' order by n.nth desc limit 1;
$$;

create function pg_temp.rows_of(booking_id uuid) returns integer
language sql stable as $$
  select count(*)::int from public.booking_notifications n where n.booking_id = rows_of.booking_id;
$$;

-- The settable clock (ADR §5 step 2): the real one unless `test.clock` is set. The migration's own body is kept first
-- (EG22's check reads it).
create temporary table original_clock as select p.prosrc from pg_proc p where p.oid = 'public.booking_clock()'::regprocedure;
create or replace function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('test.clock', true), '')::timestamptz, pg_catalog.clock_timestamp());
$$;

-- References come from this queue first (EG20's forced collision), then from the random source. Each draw takes the
-- next number of a sequence, which a failed insert does not roll back (a queue table's delete would be undone with it).
create temporary sequence reference_draws;
create temporary table reference_queue (n bigint primary key, ref text not null);
create or replace function public.booking_reference_new() returns text
language plpgsql volatile set search_path = '' as $$
declare
  draw bigint := nextval('pg_temp.reference_draws');
  next_ref text;
begin
  select q.ref into next_ref from pg_temp.reference_queue q where q.n = draw;
  if next_ref is not null then
    return next_ref;
  end if;
  return (select 'LY-' || string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (get_byte(r.b, i) % 32) + 1, 1), '' order by i)
    from (select extensions.gen_random_bytes(6) as b) r cross join generate_series(0, 5) as i);
end;
$$;
/** Queues references for the next draws, in order. */
create function pg_temp.queue_refs(refs text[]) returns void
language sql as $$
  insert into pg_temp.reference_queue (n, ref)
    select (select case when is_called then last_value else 0 end from pg_temp.reference_draws) + r.n, r.ref
    from unnest(refs) with ordinality as r (ref, n);
$$;

-- ── People and pages ────────────────────────────────────────────────────────────────────────
-- Chili offers massages (studio, home visits, video); Mira has bookings of her own (the other customer); Nova's
-- account is two days old (the owner e-mail cap of 5); Vera books nothing (the customer); Luis deletes his account;
-- Pia has projects at the addresses the bookings take.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('chili'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chili@example.com', '{"username":"chili-b2","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('mira'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mira@example.com', '{"username":"mira-b2","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('nova'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nova@example.com', '{"username":"nova-b2","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('vera'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vera@example.com', '{"username":"vera-b2","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('luis'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'luis@example.com', '{"username":"luis-b2","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('pia'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia@example.com', '{"username":"pia-b2","locale":"de"}', '{}', now(), now(), now());

insert into public.sites (profile_id, onboarded, theme, page, legal)
select pg_temp.uid(h), true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', initcap(h) || ' Studio', 'visibility', jsonb_build_object('paused', false)),
    'blocks', jsonb_build_array(jsonb_build_object('id', 'web', 'type', 'link', 'title', 'Web', 'url', 'https://example.com/' || h))),
  jsonb_build_object('name', initcap(h) || ' Muster', 'address', 'Musterstraße 1, 10115 Berlin', 'email', h || '@example.com',
    'phone', '030 1234567')
from unnest(array['chili', 'mira', 'nova', 'vera', 'luis']) as t (h);

-- Chili's page names a tour feed too (public_page_extras returns it exactly as public_event_feeds does).
update public.sites set page = jsonb_set(page, '{blocks}', page -> 'blocks' || jsonb_build_array(jsonb_build_object(
    'id', 'tour', 'type', 'events', 'items', '[]'::jsonb,
    'feed', jsonb_build_object('provider', 'ticketmaster', 'id', 'K1', 'name', 'Artist K1'))))
  where profile_id = pg_temp.uid('chili');
insert into public.event_feeds (profile_id, provider, external_id, name, url, items, items_hash, upstream_total, synced_at,
    attempted_at, next_sync_at, connected_at)
  values (pg_temp.uid('chili'), 'ticketmaster', 'K1', 'Artist K1', 'https://www.ticketmaster.de/artist/K1',
    jsonb_build_array(jsonb_build_object('id', 'k1-a', 'date', to_char(now() + interval '10 days', 'YYYY-MM-DD'))),
    repeat('a', 64), 1, now(), now(), now() + interval '1 day', now());

-- Every write below runs at Monday 1 March 2027, 08:00 in Berlin, unless a block moves the clock.
select pg_temp.clock('2027-03-01 08:00');

-- ── Schema (EW22, EW21, ADR §3) ─────────────────────────────────────────────────────────────
select has_extension('btree_gist', 'btree_gist is installed (for the exclusion constraints)');
select is((select n.nspname::text from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'btree_gist'),
  'extensions', 'in schema extensions');
select tables_are('public', array(
  select t from unnest(array['booking_dpa_versions', 'booking_dpa_acceptances', 'booking_settings', 'booking_places',
    'booking_services', 'booking_service_options', 'booking_hours', 'booking_day_overrides', 'booking_time_off', 'booking_holiday_overrides',
    'bookings', 'booking_events', 'booking_notifications', 'booking_limits', 'booking_heartbeat', 'booking_busy',
    'booking_agreements', 'booking_withdrawals']) t
  union select c.relname::text from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname::text not like 'booking%'),
  'the eighteen booking tables exist beside the others (slice 7: booking_busy; 20270101100000: booking_dpa_acceptances; 20270103100000: booking_agreements and booking_withdrawals)');
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and (c.relname like 'booking%') and not c.relrowsecurity), 0, 'row level security is on for every booking table');
select hasnt_column('public', 'bookings', 'ip_hash', 'bookings hold no IP hash (EW22)');
select hasnt_column('public', 'bookings', 'manage_token_hash', 'nor a manage token hash (derived, never stored)');
select has_column('public', 'bookings', 'token_version', 'raising token_version revokes every link');
select has_column('public', 'bookings', 'hold_code_hash', 'a hold keeps its code as a hash');
select has_column('public', 'bookings', 'reschedules', 'the visitor''s moves are counted');
select has_column('public', 'booking_settings', 'notify_code_hash', 'the notification address has its code');
select has_column('public', 'booking_settings', 'owner_locale', 'owner e-mails have their language');
select has_column('public', 'booking_settings', 'hours_are_opening', 'the hours can be the opening hours');
select has_column('public', 'booking_places', 'approval', 'a place can ask for approval');
select col_default_is('public', 'booking_settings', 'reply_to_visible', 'false', 'replies are not forwarded by default (EW21)');
select is((select array_agg(conname::text order by conname) from pg_constraint
    where conrelid in ('public.bookings'::regclass, 'public.booking_hours'::regclass, 'public.booking_day_overrides'::regclass)
      and contype = 'x'),
  array['booking_day_overrides_no_overlap', 'booking_hours_no_overlap', 'bookings_no_overlap'],
  'bookings, hours and date overrides have their exclusion constraints');
select is((select pg_get_constraintdef(oid) from pg_constraint where conname = 'booking_notifications_once'),
  'UNIQUE (booking_id, kind, recipient, sequence, nth)', 'the outbox key is (booking_id, kind, recipient, sequence, nth)');
select is((select array_agg(v.version order by v.published_at) from public.booking_dpa_versions v), array['2026-12-25', '2027-01-15'],
  'the AVV versions whose text is on the site are there, and no other');
-- The accounts of this file accept 2026-12-25; how one version follows another: bookings_ready.test.sql.
delete from public.booking_dpa_versions where version = '2027-01-15';
select is((select array_agg(u.username::text order by u.username) from public.reserved_usernames u
    where u.username::text in ('appointments', 'booking', 'bookings', 'termin', 'termine')),
  array['appointments', 'booking', 'bookings', 'termin', 'termine'], 'the five booking words are reserved usernames (ADR §1)');
select is(public.username_status('termin'), 'reservedUsername', 'so nobody can own linkyo.app/termin');
select is((select array_agg(j.jobname || ' | ' || j.schedule || ' | ' || j.command order by j.jobname) from cron.job j
    where j.jobname like 'linkyo-booking-%' and j.jobname <> 'linkyo-booking-notify'),
  array['linkyo-booking-calendars | */15 * * * * | select public.worker_call(''booking-calendars'')',
    'linkyo-booking-purge | 57 3 * * * | select public.booking_purge()',
    'linkyo-booking-tick | * * * * * | select public.bookings_tick()'],
  'the calendars are read every 15 minutes, the tick runs every minute, the purge daily at 03:57');
select has_trigger('public', 'profiles', 'bookings_cancel_on_account_delete', 'a profile''s deletion cancels its bookings first');

-- ── Grants: who may call what, and the hidden columns ──────────────────────────────────────
select is(
  (select array_agg(f order by f) from unnest(array[
    'booking_availability(text,date,date,uuid)', 'booking_slot_allowed(text,uuid,timestamp with time zone,uuid)',
    'booking_create(jsonb)', 'booking_status(text,uuid)', 'booking_code(uuid,text,text)', 'booking_id_by_reference(text)',
    'booking_token_version(uuid)', 'booking_for_manage(uuid,smallint)', 'booking_visitor_cancel(uuid,smallint,text,uuid)',
    'booking_visitor_reschedule(uuid,smallint,timestamp with time zone,uuid,uuid,text)', 'booking_visitor_forget(uuid,smallint)',
    'booking_email_correct(uuid,smallint,text,text,text)', 'booking_link_resend(text,text,text)',
    'booking_limit_take(text,text,uuid,integer,integer)', 'booking_notifications_claim(integer,integer,boolean)',
    'booking_notifications_claim_ids(uuid[],integer)', 'booking_cancel_all_future(uuid,text)',
    'booking_holidays(text,date,date)', 'booking_zone_offsets(text,timestamp with time zone,integer)',
    'booking_owner_add(uuid,jsonb)', 'booking_owner_move(uuid,uuid,timestamp with time zone,uuid,uuid,boolean,text)',
    'booking_owner_cancel(uuid,uuid,text)', 'booking_owner_decide(uuid,uuid,boolean,text)', 'booking_owner_resend(uuid,uuid)',
    'booking_notify_email_start(uuid,text,text)', 'booking_calendars_claim(integer,integer,integer,text,uuid,uuid)',
    'booking_calendar_store(uuid,uuid,jsonb,text,text,timestamp with time zone,text)',
    'booking_calendar_not_modified(uuid,uuid)', 'booking_calendar_failed(uuid,uuid,text,boolean)', 'booking_feed(text)',
    'booking_withdraw(jsonb)']) f
    where has_function_privilege('service_role', 'public.' || f, 'execute')
      and not has_function_privilege('anon', 'public.' || f, 'execute')
      and not has_function_privilege('authenticated', 'public.' || f, 'execute')),
  (select array_agg(f order by f) from unnest(array[
    'booking_availability(text,date,date,uuid)', 'booking_slot_allowed(text,uuid,timestamp with time zone,uuid)',
    'booking_create(jsonb)', 'booking_status(text,uuid)', 'booking_code(uuid,text,text)', 'booking_id_by_reference(text)',
    'booking_token_version(uuid)', 'booking_for_manage(uuid,smallint)', 'booking_visitor_cancel(uuid,smallint,text,uuid)',
    'booking_visitor_reschedule(uuid,smallint,timestamp with time zone,uuid,uuid,text)', 'booking_visitor_forget(uuid,smallint)',
    'booking_email_correct(uuid,smallint,text,text,text)', 'booking_link_resend(text,text,text)',
    'booking_limit_take(text,text,uuid,integer,integer)', 'booking_notifications_claim(integer,integer,boolean)',
    'booking_notifications_claim_ids(uuid[],integer)', 'booking_cancel_all_future(uuid,text)',
    'booking_holidays(text,date,date)', 'booking_zone_offsets(text,timestamp with time zone,integer)',
    'booking_owner_add(uuid,jsonb)', 'booking_owner_move(uuid,uuid,timestamp with time zone,uuid,uuid,boolean,text)',
    'booking_owner_cancel(uuid,uuid,text)', 'booking_owner_decide(uuid,uuid,boolean,text)', 'booking_owner_resend(uuid,uuid)',
    'booking_notify_email_start(uuid,text,text)', 'booking_calendars_claim(integer,integer,integer,text,uuid,uuid)',
    'booking_calendar_store(uuid,uuid,jsonb,text,text,timestamp with time zone,text)',
    'booking_calendar_not_modified(uuid,uuid)', 'booking_calendar_failed(uuid,uuid,text,boolean)', 'booking_feed(text)',
    'booking_withdraw(jsonb)']) f),
  'the server''s functions run for the service role only, the owner''s writes that mail someone too (review 1), the calendar job''s and the feed''s too (slice 7), and the withdrawal');
select is((select count(*)::int from unnest(array['booking_owner_add(jsonb)',
    'booking_owner_move(uuid,timestamp with time zone,uuid,uuid,boolean,text)', 'booking_owner_cancel(uuid,text)',
    'booking_owner_decide(uuid,boolean,text)', 'booking_owner_resend(uuid)', 'booking_notify_email_start(text)']) f
    where to_regprocedure('public.' || f) is not null), 0,
  'their signatures without the account are gone: no signed-in account mails anyone with an HMAC of its choosing');
select is(
  (select count(*)::int from unnest(array['booking_settings_save(jsonb,integer)', 'booking_places_save(jsonb,integer)',
    'booking_services_save(jsonb,integer)', 'booking_hours_save(jsonb,integer)', 'booking_overrides_save(date,jsonb,integer)',
    'booking_time_off_save(jsonb,integer)', 'booking_time_off_delete(uuid,integer)',
    'booking_holiday_override_save(date,boolean,integer)', 'booking_dpa_accept(text)', 'booking_health_answer(text)',
    'booking_notify_email_confirm(text)', 'booking_feed_rotate()', 'booking_owner_no_show(uuid)',
    'booking_owner_forget(uuid,boolean)', 'my_bookings_state()', 'my_bookings(text,text,timestamp with time zone,timestamp with time zone,text)',
    'my_booking(uuid)', 'my_booking_notifications(uuid)', 'my_booking_stats(date,date)', 'my_booking_export()',
    'booking_calendar_add(text,text)', 'booking_calendar_remove(uuid)', 'my_booking_calendars()',
    'my_booking_busy(timestamp with time zone,timestamp with time zone)', 'booking_feed_stop()', 'my_booking_withdrawals()',
    'my_booking_agreements(uuid)', 'booking_withdrawal_done(uuid,boolean)']) f
    where has_function_privilege('authenticated', 'public.' || f, 'execute')
      and not has_function_privilege('anon', 'public.' || f, 'execute')),
  28, 'the owner''s 28 functions run for signed-in people only (slice 7 adds the calendars'' and the feed''s 5, the withdrawals 3)');
select ok(has_function_privilege('anon', 'public.public_page_extras(text,integer)', 'execute')
    and has_function_privilege('anon', 'public.booking_offer(text)', 'execute'),
  'visitors read the page extras and the offer');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('booking_clock', 'booking_limit', 'booking_offer_for', 'booking_hours_for', 'booking_slot_problems',
      'booking_time_problems', 'booking_notify', 'booking_snapshot', 'booking_forget', 'booking_settings_lock',
      'booking_expire_due', 'bookings_tick', 'booking_purge', 'booking_profile_deleted', 'booking_rename_project_slugs',
      'booking_owner_of', 'booking_mail_take', 'booking_owner_contact', 'booking_calendar_secret_clear',
      'booking_calendars_outdated', 'booking_service_reads_further', 'booking_opening_days', 'booking_dpa_until',
      'booking_dpa_name', 'booking_keep_days', 'legal_has_phone', 'booking_withdraw_until', 'booking_agreement_follows',
      'booking_numbers', 'booking_numbered', 'booking_creators_named', 'booking_handle_in', 'booking_withdrawal_mail',
      'booking_cutoff_minutes')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  0, 'the internal functions and the jobs run for nobody from outside');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname <> 'booking_settings_lock'
      and (p.prosrc ~ 'booking_settings_lock\(' or p.prosrc ~ 'booking_settings x where x\.profile_id = \w+ for update')
      and not coalesce('lock_timeout=3s' = any (p.proconfig), false)),
  null, 'every function that locks booking_settings declares lock_timeout = 3s');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.prosrc ~ 'booking_settings_lock\(' or p.prosrc ~ 'booking_settings x where x\.profile_id = \w+ for update')
    and 'lock_timeout=3s' = any (p.proconfig)), 35,
  'the 35 of them: 15 for the server (its 8, booking_link_resend since booking_ready, booking_withdraw, and the owner''s 6 that mail someone), 15 for the owner''s settings (slice 7: adding and removing a calendar, stopping the feed), 2 for the owner''s other writes and 3 for the team (B8: resend, cancel, cancel the future ones)');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prosrc ~ 'public\.booking_settings x where x\.profile_id = account for update'
      and not (strpos(p.prosrc, 'from public.profiles p where p.id = account for key share') between 1
        and strpos(p.prosrc, 'public.booking_settings x where x.profile_id = account for update'))),
  null, 'every writer takes the profile in key share before the settings row, the order of an account''s deletion (review 4)');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.prosrc ~ 'public\.booking_settings x where x\.profile_id = account for update'), 10,
  'the 10 of them: booking_settings_lock, booking_create, booking_code, the visitor''s 4 writes, the link sent again, the withdrawal and the team''s cancellation');
select ok((select strpos(p.prosrc, 'pg_timezone_names') between 1
      and strpos(p.prosrc, 'public.booking_settings x where x.profile_id = account for update')
    from pg_proc p where p.oid = 'public.booking_create(jsonb)'::regprocedure),
  'booking_create looks the visitor''s zone up before the lock (pg_timezone_names takes 10 to 17 ms, review 5)');
select has_index('public', 'bookings', 'bookings_visitor_created', array['profile_id', 'created_at'],
  'the visitor bookings of an account''s day are counted through an index (review 5)');

set local role authenticated;
select pg_temp.act_as('chili');
select throws_ok($$ select hold_code_hash from public.bookings $$, '42501', null,
  'a signed-in owner cannot select bookings.hold_code_hash');
select throws_ok($$ select notify_code_hash from public.booking_settings $$, '42501', null,
  'nor booking_settings.notify_code_hash');
select throws_ok($$ select feed_token_hash from public.booking_settings $$, '42501', null, 'nor the feed token''s hash');
select throws_ok($$ select * from public.booking_notifications $$, '42501', null, 'nor the outbox (only my_booking_notifications)');
select throws_ok($$ select request_hash from public.bookings $$, '42501', null,
  'nor a booking''s request hash (a visitor''s is SHA-256 over their details, review 3)');
select throws_ok($$ select idempotency_key from public.bookings $$, '42501', null, 'nor its idempotency key');
select throws_ok($$ select email_global_hmac from public.bookings $$, '42501', null, 'nor the address''s global HMAC (review 1)');
select throws_ok(format($$ select public.booking_owner_add(%L, '{}'::jsonb) $$, pg_temp.uid('chili')), '42501', null,
  'nor can a signed-in account enter a booking itself, with an HMAC of its choosing (review 1)');
select throws_ok(format($$ select public.booking_notify_email_start(%L, 'someone@example.org', %L) $$, pg_temp.uid('chili'),
  repeat('c', 64)), '42501', null, 'or send an address code');
reset role;

-- ── Configuration as the owner: revisions, merges, the visit place's approval ──────────────
set local role authenticated;
select pg_temp.act_as('chili');
select is((public.booking_settings_save('{"enabled": true, "holiday_region": "DE-BE", "payment_note": "Bar oder mit Karte"}', 0) ->> 'revision')::int, 1,
  'the first save creates the settings and bumps the revision');
select throws_ok($$ select public.booking_settings_save('{"enabled": false}', 0) $$, 'P0001', 'linkyo:conflict',
  'a save on an old revision is refused');
select is(pg_temp.error_of($$ select public.booking_settings_save('{"colour": "red"}', 1) $$),
  'P0001 linkyo:invalid colour', 'an unknown setting is named');
select is(pg_temp.error_of($$ select public.booking_settings_save('{"time_zone": "Mars/Olympus"}', 1) $$),
  'P0001 linkyo:invalid time_zone', 'a zone Postgres does not know is refused');
select is(pg_temp.error_of($$ select public.booking_settings_save('{"reminder_minutes": [10]}', 1) $$),
  'P0001 linkyo:invalid settings', 'a reminder under 30 minutes is refused');
select is((public.booking_places_save(jsonb_build_array(
    jsonb_build_object('kind', 'studio', 'label', 'Studio', 'detail', 'Musterstraße 1, 10115 Berlin'),
    jsonb_build_object('kind', 'visit', 'label', 'Hausbesuch', 'detail', 'Berlin Mitte', 'travel_before', 30, 'travel_after', 30),
    jsonb_build_object('kind', 'video', 'label', 'Video', 'detail', 'https://meet.example.com/chili')), 1) ->> 'revision')::int,
  2, 'three places are saved');
select is((select approval from public.booking_places where label = 'Hausbesuch'), 'manual',
  'a home visit asks for approval by default');
select is((select approval from public.booking_places where label = 'Studio'), null, 'a studio takes the service''s');
select is(pg_temp.error_of($$ select public.booking_places_save(jsonb_build_array(
    jsonb_build_object('kind', 'phone', 'label', 'a'), jsonb_build_object('kind', 'phone', 'label', 'b'),
    jsonb_build_object('kind', 'phone', 'label', 'c'), jsonb_build_object('kind', 'phone', 'label', 'd'),
    jsonb_build_object('kind', 'phone', 'label', 'e'), jsonb_build_object('kind', 'phone', 'label', 'f'),
    jsonb_build_object('kind', 'phone', 'label', 'g')), 2) $$),
  'P0001 linkyo:invalid places', 'a seventh place is refused');
reset role;
select set_config('test.services', jsonb_build_array(
    jsonb_build_object('title', 'Massage', 'options', jsonb_build_array(
      jsonb_build_object('minutes', 60, 'place_id', pg_temp.place('chili', 'Studio'), 'price_mode', 'fixed', 'price_cents', 6000),
      jsonb_build_object('minutes', 90, 'place_id', pg_temp.place('chili', 'Hausbesuch'), 'price_mode', 'fixed', 'price_cents', 12000),
      jsonb_build_object('minutes', 120, 'place_id', pg_temp.place('chili', 'Studio'), 'price_mode', 'fixed', 'price_cents', 11000))),
    jsonb_build_object('title', 'Beratung', 'options', jsonb_build_array(
      jsonb_build_object('minutes', 30, 'place_id', pg_temp.place('chili', 'Video'), 'price_mode', 'free'))),
    jsonb_build_object('title', 'Sportmassage', 'buffer_before', 15, 'buffer_after', 15, 'options', jsonb_build_array(
      jsonb_build_object('minutes', 45, 'place_id', pg_temp.place('chili', 'Studio'), 'price_mode', 'fixed', 'price_cents', 5000))))::text,
  true);
set local role authenticated;
select pg_temp.act_as('chili');
select is((public.booking_services_save(current_setting('test.services')::jsonb, 2) ->> 'revision')::int, 3,
  'three services with their options are saved');
-- Monday to Saturday 9–13 and 14–20; Monday's ranges are sent overlapping and touching and come back merged.
select is((public.booking_hours_save((
    select jsonb_agg(r) from (
      select jsonb_build_object('weekday', d, 'start', 540, 'end', 780) as r from generate_series(1, 6) d
      union all select jsonb_build_object('weekday', d, 'start', 840, 'end', 1200) from generate_series(1, 6) d
      union all select jsonb_build_object('weekday', 1, 'start', 600, 'end', 700)
      union all select jsonb_build_object('weekday', 1, 'start', 780, 'end', 800)) x), 3) ->> 'revision')::int,
  4, 'the week is saved');
reset role;
select is((select array_agg(int4range(start_minute, end_minute) order by start_minute)::text from public.booking_hours
    where profile_id = pg_temp.uid('chili') and weekday = 1),
  '{"[540,800)","[840,1200)"}', 'overlapping and touching ranges are merged');
set local role authenticated;
select pg_temp.act_as('chili');
select is(pg_temp.error_of($$ select public.booking_hours_save('[{"weekday": 8, "start": 0, "end": 60}]', 4) $$),
  'P0001 linkyo:invalid week', 'a weekday 8 is refused');
select is((public.booking_hours_save((
    select jsonb_agg(r) from (
      select jsonb_build_object('weekday', d, 'start', 540, 'end', 780) as r from generate_series(1, 6) d
      union all select jsonb_build_object('weekday', d, 'start', 840, 'end', 1200) from generate_series(1, 6) d) x), 4)
    ->> 'revision')::int, 5, 'and saved again without the extra Monday ranges');
select throws_ok($$ select public.booking_dpa_accept('2026-01-01') $$, 'P0001', 'linkyo:invalid', 'only the newest AVV can be accepted');
select is((public.booking_dpa_accept('2026-12-25') ->> 'revision')::int, 6, 'the AVV is accepted');
reset role;

-- ── The offer and the page extras (EW4, EW24, EG18d) ───────────────────────────────────────
select is(public.booking_offer('chili-b2') ->> 'offer', null, 'without the health answer there is no offer');
set local role authenticated;
select pg_temp.act_as('chili');
select is((public.booking_health_answer('no') ->> 'revision')::int, 7, 'Chili answers the health question "no"');
reset role;
select isnt(public.booking_offer('chili-b2') -> 'offer', null, 'now Chili''s offer is open');
select is(jsonb_array_length(public.booking_offer('chili-b2') #> '{offer,services}'), 3, 'with three services');
select is((select p ->> 'detail' from jsonb_array_elements(public.booking_offer('chili-b2') #> '{offer,places}') p where p ->> 'kind' = 'video'),
  null, 'the video link is never in the offer');
select is((select o ->> 'approval' from jsonb_array_elements(public.booking_offer('chili-b2') #> '{offer,services}') s,
    jsonb_array_elements(s -> 'options') o where (o ->> 'minutes')::int = 90), 'manual',
  'the visit option asks for approval (place, then service, then settings)');
select is(public.booking_offer('chili-b2') #> '{hours,days,0,ranges}', '[[540, 780], [840, 1200]]'::jsonb,
  'the hours come beside the offer');
select is(public.public_page_extras('chili-b2') -> 'feeds', public.public_event_feeds('chili-b2'),
  'public_page_extras returns the tour dates exactly as public_event_feeds does');
select is(public.public_page_extras('chili-b2') -> 'offer', public.booking_offer('chili-b2') -> 'offer',
  'and the same offer as booking_offer');
select is(public.public_page_extras('nobody-b2'), '{"feeds": null, "offer": null, "hours": null, "withdraw": false}'::jsonb,
  'an unknown handle gets nulls');
set local role anon;
select isnt(public.public_page_extras('chili-b2') -> 'offer', null, 'a visitor reads it without an account');
reset role;

-- Every reason the offer is null; `hours` stays when the reason is the account's own (EW4, EW24).
update auth.users set email_confirmed_at = null where id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2'), null, 'an unconfirmed account has no offer (public_page() is null) though enabled is true');
select is(public.public_page_extras('chili-b2'), '{"feeds": null, "offer": null, "hours": null, "withdraw": false}'::jsonb, 'and no extras at all');
update auth.users set email_confirmed_at = now() where id = pg_temp.uid('chili');
update public.sites set onboarded = false where profile_id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2'), null, 'an un-onboarded page has none');
update public.sites set onboarded = true where profile_id = pg_temp.uid('chili');
update public.profiles set status = 'suspended' where id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2'), null, 'a suspended account has none');
update public.profiles set status = 'active' where id = pg_temp.uid('chili');
insert into public.moderation_decisions (profile_id, username, action, ground, reason)
  values (pg_temp.uid('chili'), 'chili-b2', 'unpublish', 'terms', 'Fixture: the team unpublished this page.');
select is(public.booking_offer('chili-b2'), null, 'a page the team unpublished has none');
update public.moderation_decisions set lifted_at = now() where profile_id = pg_temp.uid('chili') and action = 'unpublish';
update public.sites set page = jsonb_set(page, '{profile,visibility,paused}', 'true') where profile_id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2') -> 'offer', 'null'::jsonb, 'a paused page has none');
update public.sites set page = jsonb_set(page, '{profile,visibility,paused}', 'false') where profile_id = pg_temp.uid('chili');
insert into public.moderation_decisions (profile_id, username, action, block_id, ground, reason)
  values (pg_temp.uid('chili'), 'chili-b2', 'hide_block', 'profile.bookings', 'terms', 'Fixture: the team hid the bookings.');
select is(public.booking_offer('chili-b2'), '{"offer": null, "hours": null}'::jsonb,
  'a hidden profile.bookings target has neither offer nor hours');
update public.moderation_decisions set lifted_at = now() where profile_id = pg_temp.uid('chili') and block_id = 'profile.bookings';
update public.booking_settings set health_answer = 'yes' where profile_id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2') -> 'offer', 'null'::jsonb, 'a health answer "yes" closes it');
select isnt(public.booking_offer('chili-b2') -> 'hours', 'null'::jsonb, 'and the hours stay');
select isnt(public.public_page_extras('chili-b2') -> 'hours', 'null'::jsonb, 'on the page as well');
update public.booking_settings set health_answer = 'no', enabled = false where profile_id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2') -> 'offer', 'null'::jsonb, 'switched off, there is none');
update public.booking_settings set enabled = true where profile_id = pg_temp.uid('chili');
update public.sites set legal = legal - 'address' where profile_id = pg_temp.uid('chili');
select is(public.booking_offer('chili-b2') -> 'offer', 'null'::jsonb, 'an incomplete legal notice closes it');
update public.sites set legal = legal || '{"address": "Musterstraße 1, 10115 Berlin"}' where profile_id = pg_temp.uid('chili');
select isnt(public.booking_offer('chili-b2') -> 'offer', 'null'::jsonb, 'and everything back in place opens it again');

-- Opening hours for the page (programme D4 item 3): only after the owner's yes, with a studio, in a block that shows
-- them, and on real days.
-- The dates below are used by no other test, and every row is taken back.
create function pg_temp.blocks(handle text, list jsonb) returns void
language sql as $$
  update public.sites set page = jsonb_set(page, '{blocks}', list) where profile_id = pg_temp.uid(handle);
$$;
select set_config('test.blocks', (select page -> 'blocks' from public.sites where profile_id = pg_temp.uid('chili'))::text, true);
select pg_temp.blocks('chili', '[{"id": "book", "type": "booking", "visible": true, "highlight": false, "title": "Termine", "hours": true}]');
select ok(not (public.booking_offer('chili-b2') -> 'hours' ? 'opening'), 'without the owner''s yes the hours are not called opening hours');
update public.booking_settings set hours_are_opening = true where profile_id = pg_temp.uid('chili');
select is(jsonb_array_length(public.booking_offer('chili-b2') -> 'hours' -> 'opening'), 14, 'with it the answer has the next 14 days');
select is(public.booking_offer('chili-b2') -> 'hours' -> 'opening' -> 0 ->> 'day', (now() at time zone 'Europe/Berlin')::date::text,
  'the first is today in the studio''s zone');
select is(public.public_page_extras('chili-b2') -> 'hours', public.booking_offer('chili-b2') -> 'hours', 'the page gets the same');
update public.booking_places set kind = 'visit' where id = pg_temp.place('chili', 'Studio');
select ok(not (public.booking_offer('chili-b2') -> 'hours' ? 'opening'), 'without a studio there are no opening hours');
update public.booking_places set kind = 'studio' where id = pg_temp.place('chili', 'Studio');
update public.booking_settings set health_answer = 'yes' where profile_id = pg_temp.uid('chili');
select ok(public.booking_offer('chili-b2') -> 'hours' ? 'opening', 'they stay while nobody can book');
update public.booking_settings set health_answer = 'no' where profile_id = pg_temp.uid('chili');
-- The real days leave out every hour off to the minute: they go out only where the page draws them.
select pg_temp.blocks('chili', '[]');
select ok(not (public.public_page_extras('chili-b2') -> 'hours' ? 'opening'), 'a page without a booking block hands out no opening hours');
select pg_temp.blocks('chili', '[{"id": "book", "type": "booking", "visible": true, "highlight": false, "title": "Termine"}]');
select ok(not (public.public_page_extras('chili-b2') -> 'hours' ? 'opening'), 'nor does one whose block shows no hours');
select pg_temp.blocks('chili', '[{"id": "book", "type": "booking", "visible": false, "highlight": false, "title": "Termine", "hours": true}]');
select ok(not (public.public_page_extras('chili-b2') -> 'hours' ? 'opening'), 'nor one whose block is hidden');
select is(public.public_page_extras('chili-b2') #> '{hours,days,0,ranges}', '[[540, 780], [840, 1200]]'::jsonb, 'the week stays as it was');
select pg_temp.blocks('chili', current_setting('test.blocks')::jsonb);
update public.booking_settings set hours_are_opening = false where profile_id = pg_temp.uid('chili');

select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-07', 7) -> 0,
  '{"day": "2027-06-07", "ranges": [[540, 780], [840, 1200]]}'::jsonb, 'a Monday has the weekday''s hours');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-07', 7) -> 6,
  '{"day": "2027-06-13", "ranges": []}'::jsonb, 'a Sunday without hours has none');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-05-17', 1) -> 0 -> 'ranges', '[]'::jsonb, 'a statewide holiday is closed');
insert into public.booking_holiday_overrides (profile_id, day, open) values (pg_temp.uid('chili'), '2027-05-17', true);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-05-17', 1) -> 0 -> 'ranges', '[[540, 780], [840, 1200]]'::jsonb, 'unless the owner opens it');
delete from public.booking_holiday_overrides where profile_id = pg_temp.uid('chili') and day = '2027-05-17';
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-06-08', 600, 720);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-08', 1) -> 0 -> 'ranges', '[[600, 720]]'::jsonb, 'a day with other hours has only those');
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-06-08';
insert into public.booking_time_off (profile_id, days) values (pg_temp.uid('chili'), '[2027-06-14,2027-06-15)');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-14', 1) -> 0 -> 'ranges', '[]'::jsonb, 'a day off is closed');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-21', 1) -> 0 -> 'ranges', '[[540, 780], [840, 1200]]'::jsonb, 'and the Monday after it is not');
insert into public.booking_time_off (profile_id, span) values (pg_temp.uid('chili'), '[2027-06-07 12:00+02,2027-06-07 15:00+02)');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-06-07', 1) -> 0 -> 'ranges', '[[540, 720], [900, 1200]]'::jsonb, 'a few hours off are cut out');
delete from public.booking_time_off where profile_id = pg_temp.uid('chili')
  and (days = '[2027-06-14,2027-06-15)' or span = '[2027-06-07 12:00+02,2027-06-07 15:00+02)');
-- A holiday in parts of the state only (Assumption in Bavaria) is open unless the owner closes it.
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-08-15', 600, 720);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-08-15', 1) -> 0 -> 'ranges', '[[600, 720]]'::jsonb, 'a day that is no holiday in the studio''s state is open');
update public.booking_settings set holiday_region = 'DE-BY' where profile_id = pg_temp.uid('chili');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-08-15', 1) -> 0 -> 'ranges', '[[600, 720]]'::jsonb, 'a holiday in parts of the state only is open');
insert into public.booking_holiday_overrides (profile_id, day, open) values (pg_temp.uid('chili'), '2027-08-15', false);
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-08-15', 1) -> 0 -> 'ranges', '[]'::jsonb, 'unless the owner closes it');
delete from public.booking_holiday_overrides where profile_id = pg_temp.uid('chili') and day = '2027-08-15';
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-08-15';
-- Today is the studio's day, not the server's. At any moment one of these two zones has another date than UTC.
update public.booking_settings set hours_are_opening = true, holiday_region = null,
    time_zone = case when extract(hour from now() at time zone 'UTC') < 11 then 'Pacific/Pago_Pago' else 'Pacific/Kiritimati' end
  where profile_id = pg_temp.uid('chili');
select pg_temp.blocks('chili', '[{"id": "book", "type": "booking", "visible": true, "highlight": false, "title": "Termine", "hours": true}]');
select is(public.booking_offer('chili-b2') -> 'hours' -> 'opening' -> 0 ->> 'day',
  ((now() at time zone 'UTC')::date + case when extract(hour from now() at time zone 'UTC') < 11 then -1 else 1 end)::text,
  'the first day is the studio''s today where UTC has another date');
select pg_temp.blocks('chili', current_setting('test.blocks')::jsonb);
update public.booking_settings set hours_are_opening = false, holiday_region = 'DE-BE', time_zone = 'Europe/Berlin' where profile_id = pg_temp.uid('chili');
-- A change of clocks: every minute reads as booking_time_problems() reads it. On 2027-03-28 Berlin goes from 02:00 to 03:00.
create function pg_temp.differs(handle text, on_day date) returns integer
language sql stable as $$
  select count(*)::int
  from public.booking_settings s
  cross join lateral generate_series(on_day::timestamp at time zone s.time_zone, ((on_day + 1)::timestamp at time zone s.time_zone) - interval '1 minute', interval '1 minute') as m (at)
  cross join lateral (select extract(hour from m.at at time zone s.time_zone)::int * 60 + extract(minute from m.at at time zone s.time_zone)::int as minute) l
  where s.profile_id = pg_temp.uid(handle)
    and exists (select 1 from jsonb_array_elements(public.booking_opening_days(s.profile_id, on_day, 1) -> 0 -> 'ranges') r
      where (r ->> 0)::int <= l.minute and l.minute < (r ->> 1)::int)
    is distinct from (cardinality(public.booking_time_problems(s.profile_id, m.at, m.at + interval '1 minute')) = 0);
$$;
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute)
  values (pg_temp.uid('chili'), '2027-03-28', 90, 150), (pg_temp.uid('chili'), '2027-03-28', 165, 270);
select is(pg_temp.differs('chili', '2027-03-28'), 0, 'where the clocks go forward the page is open exactly when a time can be booked');
insert into public.booking_time_off (profile_id, span) values (pg_temp.uid('chili'), '[2027-03-28 01:45+01,2027-03-28 03:15+02)');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-03-28', 1) -> 0 -> 'ranges', '[[90, 105], [195, 270]]'::jsonb, 'with hours off across the change as well');
select is(pg_temp.differs('chili', '2027-03-28'), 0, 'minute by minute');
delete from public.booking_time_off where profile_id = pg_temp.uid('chili') and span = '[2027-03-28 01:45+01,2027-03-28 03:15+02)';
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-03-28';
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-10-31', 60, 240);
select is(pg_temp.differs('chili', '2027-10-31'), 0, 'where they go back the repeated hour counts both times');
insert into public.booking_time_off (profile_id, span) values (pg_temp.uid('chili'), '[2027-10-31 02:30+02,2027-10-31 02:15+01)');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-10-31', 1) -> 0 -> 'ranges', '[[60, 90], [195, 240]]'::jsonb,
  'hours off inside the repeated hour close it both times, never an error');
delete from public.booking_time_off where profile_id = pg_temp.uid('chili') and span = '[2027-10-31 02:30+02,2027-10-31 02:15+01)';
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-10-31';
-- On 2027-10-31 the Azores go from 01:00 back to midnight: the day has two, and hours off after the first one count.
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-10-31', 0, 120);
insert into public.booking_time_off (profile_id, span) values (pg_temp.uid('chili'), '[2027-10-31 00:00+00,2027-10-31 00:30+00)');
update public.booking_settings set time_zone = 'Atlantic/Azores' where profile_id = pg_temp.uid('chili');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-10-31', 1) -> 0 -> 'ranges', '[[30, 120]]'::jsonb,
  'hours off after the first of two midnights close the page');
update public.booking_settings set time_zone = 'Europe/Berlin' where profile_id = pg_temp.uid('chili');
delete from public.booking_time_off where profile_id = pg_temp.uid('chili') and span = '[2027-10-31 00:00+00,2027-10-31 00:30+00)';
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-10-31';
-- Santiago's clocks go from midnight to 01:00 on 2027-09-05: a first half hour never comes.
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-09-05', 0, 30);
update public.booking_settings set time_zone = 'America/Santiago' where profile_id = pg_temp.uid('chili');
select is(pg_temp.differs('chili', '2027-09-05'), 0, 'a half hour the clocks skip at midnight is never shown as open later');
update public.booking_settings set time_zone = 'Europe/Berlin' where profile_id = pg_temp.uid('chili');
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-09-05';
insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (pg_temp.uid('chili'), '2027-04-29', 1080, 1440);
update public.booking_settings set time_zone = 'Africa/Cairo' where profile_id = pg_temp.uid('chili');
select is(public.booking_opening_days(pg_temp.uid('chili'), '2027-04-29', 1) -> 0 -> 'ranges', '[[1080, 1440]]'::jsonb,
  'an evening until midnight ends at 24:00 where the clocks go forward at midnight');
update public.booking_settings set time_zone = 'Europe/Berlin' where profile_id = pg_temp.uid('chili');
delete from public.booking_day_overrides where profile_id = pg_temp.uid('chili') and day = '2027-04-29';

-- The AVV grace (EG18d): a newer version published 29 d 23 h ago keeps the previous acceptance; 30 d 1 min drops it.
insert into public.booking_dpa_versions (version, published_at) values ('2027-02-01', '2027-02-01 00:00:00+00');
select ok(public.booking_offer_for(pg_temp.uid('chili'), public.public_page('chili-b2'),
    '2027-02-01 00:00:00+00'::timestamptz + interval '29 days 23 hours') is not null,
  'the previous AVV still opens the offer 29 days and 23 hours after a new one');
select ok(public.booking_offer_for(pg_temp.uid('chili'), public.public_page('chili-b2'),
    '2027-02-01 00:00:00+00'::timestamptz + interval '30 days 1 minute') is null,
  'and no longer 30 days and 1 minute after');
select ok(not public.booking_dpa_ok('2026-01-01', '2027-02-02 00:00:00+00'), 'an unknown version never counts (each earlier one: bookings_ready.test.sql)');
delete from public.booking_dpa_versions where version = '2027-02-01';

-- ── Mira's and Nova's offers (written directly) ─────────────────────────────────────────────
insert into public.booking_settings (profile_id, enabled, holiday_region, dpa_version, dpa_accepted_at, health_answer, min_notice_minutes)
  values (pg_temp.uid('mira'), true, 'DE-BY', '2026-12-25', now(), 'no', 0),
    (pg_temp.uid('nova'), true, null, '2026-12-25', now(), 'no', 0),
    (pg_temp.uid('luis'), true, null, '2026-12-25', now(), 'no', 0);
insert into public.booking_places (profile_id, kind, label, detail)
  select pg_temp.uid(h), 'studio', 'Studio', 'Hauptstraße 2, 80331 München' from unnest(array['mira', 'nova', 'luis']) h;
insert into public.booking_services (profile_id, title) select pg_temp.uid(h), 'Termin' from unnest(array['mira', 'nova', 'luis']) h;
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode)
  select v.id, v.profile_id, 60, p.id, 'free' from public.booking_services v join public.booking_places p on p.profile_id = v.profile_id
  where v.profile_id in (pg_temp.uid('mira'), pg_temp.uid('nova'), pg_temp.uid('luis'));
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select pg_temp.uid(h), d, 0, 1440 from unnest(array['mira', 'nova', 'luis']) h, generate_series(1, 7) d;
select isnt(public.booking_offer('mira-b2') -> 'offer', 'null'::jsonb, 'Mira''s offer is open too');

-- ── The integer hours rule under three session zones (EW5) and the fall-back day (ADR §6) ──
create function pg_temp.mira_hours(day_of_week integer, from_minute integer, to_minute integer) returns void
language sql as $$
  delete from public.booking_hours where profile_id = pg_temp.uid('mira');
  insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
    values (pg_temp.uid('mira'), day_of_week, from_minute, to_minute);
$$;
/** The calendar's reasons for a span of Mira's starting at an instant. */
create function pg_temp.mira_problems(from_at timestamptz, minutes integer) returns text[]
language sql stable as $$
  select public.booking_time_problems(pg_temp.uid('mira'), from_at, from_at + make_interval(mins => minutes));
$$;
select set_config('test.zone', current_setting('timezone'), true);
select pg_temp.mira_hours(2, 0, 1440);
select is(pg_temp.mira_problems(pg_temp.berlin('2027-03-02 23:30'), 60), '{hours}',
  'session zone ' || current_setting('timezone') || ': a 23:30 start of 60 minutes fails against hours ending at 24:00');
select is(pg_temp.mira_problems(pg_temp.berlin('2027-03-02 23:00'), 60), '{}',
  'a slot ending exactly at 24:00 passes');
set local timezone = 'UTC';
select is(pg_temp.mira_problems(pg_temp.berlin('2027-03-02 23:30'), 60), '{hours}', 'session zone UTC: 23:30 + 60 fails');
select is(pg_temp.mira_problems(pg_temp.berlin('2027-03-02 23:00'), 60), '{}', 'session zone UTC: 23:00 + 60 passes');
set local timezone = 'America/Los_Angeles';
select is(pg_temp.mira_problems(pg_temp.berlin('2027-03-02 23:30'), 60), '{hours}', 'session zone America/Los_Angeles: 23:30 + 60 fails');
select is(pg_temp.mira_problems(pg_temp.berlin('2027-03-02 23:00'), 60), '{}', 'session zone America/Los_Angeles: 23:00 + 60 passes');
-- Sunday 31 October 2027, Europe/Berlin: 03:00 CEST becomes 02:00 CET. 02:00 CEST is 00:00 UTC, 02:30 CEST 00:30 UTC.
select pg_temp.mira_hours(7, 0, 1440);
select is(pg_temp.mira_problems('2027-10-31 00:00:00+00', 60), '{}', 'fall-back day: 02:00 CEST + 60 (120 to 180) is allowed against 0–24');
select is(pg_temp.mira_problems('2027-10-31 00:30:00+00', 60), '{}', '02:30 CEST + 60 (150 to 210) is allowed against 0–24');
select pg_temp.mira_hours(7, 120, 180);
select is(pg_temp.mira_problems('2027-10-31 00:00:00+00', 60), '{}', '02:00 CEST + 60 is allowed against 2–3');
select is(pg_temp.mira_problems('2027-10-31 00:30:00+00', 60), '{hours}', '02:30 CEST + 60 is refused against 2–3');
set local timezone = 'UTC';
select is(pg_temp.mira_problems('2027-10-31 00:30:00+00', 60), '{hours}', 'the same under session zone UTC');
select is(pg_temp.mira_problems('2027-10-31 00:00:00+00', 60), '{}', 'and its partner');
select set_config('timezone', current_setting('test.zone'), true);
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select pg_temp.uid('mira'), d, 0, 1440 from generate_series(1, 6) d;
update public.booking_hours set start_minute = 0, end_minute = 1440 where profile_id = pg_temp.uid('mira') and weekday = 7;

-- ── Holidays, computed (EW16) ───────────────────────────────────────────────────────────────
select is((select array_agg(day::text || ' ' || name order by day) from public.booking_holidays('DE-BE', '2027-01-01', '2027-12-31')),
  array['2027-01-01 neujahr', '2027-03-08 frauentag', '2027-03-26 karfreitag', '2027-03-29 ostermontag',
    '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag',
    '2027-10-03 tag_der_deutschen_einheit', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag'],
  'Berlin''s ten holidays of 2027 come from the computus and the fixed dates, with no row inserted');
select is((select count(*)::int from public.booking_holidays('DE-BY', '2027-01-01', '2027-12-31') where partial), 2,
  'Bavaria has two partial ones (the Augsburg peace festival and the Assumption)');
select is((select count(*)::int from public.booking_holidays('XX', '2027-01-01', '2027-12-31')), 0, 'other regions have none');
select ok('holiday' = any (public.booking_time_problems(pg_temp.uid('chili'), pg_temp.berlin('2027-01-01 10:00'), pg_temp.berlin('2027-01-01 11:00'))),
  'next year''s Neujahr is closed (a Friday inside the hours)');
select ok('holiday' = any (public.booking_time_problems(pg_temp.uid('chili'), pg_temp.berlin('2027-12-25 10:00'), pg_temp.berlin('2027-12-25 11:00'))),
  'and Christmas (a Saturday inside the hours)');
set local role authenticated;
select pg_temp.act_as('chili');
select is((public.booking_holiday_override_save('2027-12-25', true, 7) ->> 'revision')::int, 8, 'Chili opens Christmas Day');
reset role;
select is(public.booking_time_problems(pg_temp.uid('chili'), pg_temp.berlin('2027-12-25 10:00'), pg_temp.berlin('2027-12-25 11:00')),
  '{}', 'an opened holiday is bookable');
select is(pg_temp.mira_problems(pg_temp.berlin('2027-08-15 10:00'), 60), '{}', 'a partial holiday is open by default (Assumption in Bavaria)');
insert into public.booking_holiday_overrides (profile_id, day, open) values (pg_temp.uid('mira'), '2027-08-15', false);
select is(pg_temp.mira_problems(pg_temp.berlin('2027-08-15 10:00'), 60), '{holiday}', 'and closed once the creator closes it');
select is(pg_temp.mira_problems(pg_temp.berlin('2027-11-01 10:00'), 60), '{holiday}', 'a statewide one is closed (All Saints in Bavaria)');

-- ── The slot engine's fixtures (ADR 0110 §6, plan B3 slice 2) ──────────────────────────────
-- <bookings-fixtures>
-- Generated by apps/web/scripts/bookings-fixtures.mjs from apps/web/src/features/bookings/__fixtures__/zones.json
-- and holidays.json; do not edit by hand. vitest checks the same rows in TypeScript (slots.test.ts, zones.test.ts,
-- holidays.test.ts), so the engine and SQL agree on every fixture (ADR 0110 §6, plan B3).

/** Luis's calendar reasons for a start of `minutes`, with his zone set to `zone` and hours only on one weekday. */
create function pg_temp.fixture_slot(zone text, start_at timestamptz, minutes integer, day_of_week integer,
  ranges int4range[]) returns text[]
language plpgsql as $$
begin
  update public.booking_settings set time_zone = zone where profile_id = pg_temp.uid('luis');
  delete from public.booking_hours where profile_id = pg_temp.uid('luis');
  insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
    select pg_temp.uid('luis'), day_of_week, lower(r), upper(r) from unnest(ranges) r;
  return public.booking_time_problems(pg_temp.uid('luis'), start_at, start_at + make_interval(mins => minutes));
end;
$$;
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-10-31T00:00:00Z', 60, 7, array[int4range(0, 1440)]),
  '{}'::text[], 'zones.json: Berlin fall-back day: 02:00 CEST + 60 against 0–24 (2027-10-31, 120 to 180)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-10-31T00:00:00Z', 60, 7, array[int4range(120, 180)]),
  '{}'::text[], 'zones.json: Berlin fall-back day: 02:00 CEST + 60 against 2–3 (2027-10-31, 120 to 180)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-10-31T00:30:00Z', 60, 7, array[int4range(0, 1440)]),
  '{}'::text[], 'zones.json: Berlin fall-back day: 02:30 CEST + 60 against 0–24 (2027-10-31, 150 to 210)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-10-31T00:30:00Z', 60, 7, array[int4range(120, 180)]),
  '{hours}'::text[], 'zones.json: Berlin fall-back day: 02:30 CEST + 60 against 2–3 (2027-10-31, 150 to 210)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-10-31T01:30:00Z', 60, 7, array[int4range(150, 210)]),
  '{}'::text[], 'zones.json: Berlin fall-back day: the second 02:30 (CET) + 60 against 2:30–3:30 (2027-10-31, 150 to 210)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-03-28T00:30:00Z', 60, 7, array[int4range(90, 150)]),
  '{}'::text[], 'zones.json: Berlin spring-forward day: 01:30 CET + 60 ends at 03:30 CEST, counted 90 to 150 (2027-03-28, 90 to 150)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-03-28T00:30:00Z', 60, 7, array[int4range(60, 135)]),
  '{hours}'::text[], 'zones.json: Berlin spring-forward day: the same against 1–2:15 is refused (2027-03-28, 90 to 150)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-03-28T01:00:00Z', 60, 7, array[int4range(180, 240)]),
  '{}'::text[], 'zones.json: Berlin spring-forward day: 03:00 CEST + 60 (2027-03-28, 180 to 240)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-03-02T22:00:00Z', 60, 2, array[int4range(0, 1440)]),
  '{}'::text[], 'zones.json: a slot ending at 24:00 passes (2027-03-02, 1380 to 1440)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-03-02T22:30:00Z', 60, 2, array[int4range(0, 1440)]),
  '{hours}'::text[], 'zones.json: a slot crossing midnight fails against hours ending at 24:00 (2027-03-02, 1410 to 1470)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2028-02-29T09:00:00Z', 60, 2, array[int4range(600, 660)]),
  '{}'::text[], 'zones.json: 29 February 2028 (2028-02-29, 600 to 660)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-12-31T22:00:00Z', 60, 5, array[int4range(1380, 1440)]),
  '{}'::text[], 'zones.json: the year''s last hour (2027-12-31, 1380 to 1440)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-12-31T23:00:00Z', 30, 6, array[int4range(0, 30)]),
  '{}'::text[], 'zones.json: the new year''s first half hour (2028-01-01, 0 to 30)');
select is(pg_temp.fixture_slot('Africa/Cairo', '2027-04-29T22:00:00Z', 60, 5, array[int4range(60, 120)]),
  '{}'::text[], 'zones.json: Cairo: the day summer time starts begins at 01:00 (2027-04-30, 60 to 120)');
select is(pg_temp.fixture_slot('Africa/Cairo', '2027-04-29T21:30:00Z', 60, 4, array[int4range(0, 1440)]),
  '{hours}'::text[], 'zones.json: Cairo: 23:30 the evening before + 60 crosses the skipped midnight (2027-04-29, 1410 to 1470)');
select is(pg_temp.fixture_slot('Africa/Cairo', '2027-10-28T20:15:00Z', 30, 4, array[int4range(1380, 1440)]),
  '{}'::text[], 'zones.json: Cairo: the first 23:15 of the day summer time ends (2027-10-28, 1395 to 1425)');
select is(pg_temp.fixture_slot('Africa/Cairo', '2027-10-28T21:15:00Z', 30, 4, array[int4range(1380, 1440)]),
  '{}'::text[], 'zones.json: Cairo: the second 23:15 of the same day (2027-10-28, 1395 to 1425)');
select is(pg_temp.fixture_slot('Asia/Kolkata', '2027-03-02T03:30:00Z', 60, 2, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Kolkata (+05:30) (2027-03-02, 540 to 600)');
select is(pg_temp.fixture_slot('Asia/Calcutta', '2027-03-02T03:30:00Z', 60, 2, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Kolkata under its legacy name (2027-03-02, 540 to 600)');
select is(pg_temp.fixture_slot('Australia/Lord_Howe', '2027-10-02T15:15:00Z', 60, 7, array[int4range(105, 165)]),
  '{}'::text[], 'zones.json: Lord Howe: the 30-minute gap, 01:45 + 60 ends at 03:15 (2027-10-03, 105 to 165)');
select is(pg_temp.fixture_slot('Australia/Lord_Howe', '2027-04-03T14:45:00Z', 30, 7, array[int4range(105, 135)]),
  '{}'::text[], 'zones.json: Lord Howe: the first 01:45 of the day summer time ends (2027-04-04, 105 to 135)');
select is(pg_temp.fixture_slot('Australia/Lord_Howe', '2027-04-03T15:15:00Z', 30, 7, array[int4range(105, 135)]),
  '{}'::text[], 'zones.json: Lord Howe: the second 01:45 of that day (2027-04-04, 105 to 135)');
select is(pg_temp.fixture_slot('America/Sao_Paulo', '2027-11-15T12:00:00Z', 60, 1, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: São Paulo keeps −03:00 in November (no summer time since 2019) (2027-11-15, 540 to 600)');
select is(pg_temp.fixture_slot('America/Nuuk', '2027-01-15T11:00:00Z', 60, 5, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Nuuk in winter (−02:00 since 2023) (2027-01-15, 540 to 600)');
select is(pg_temp.fixture_slot('America/Nuuk', '2027-03-28T00:30:00Z', 60, 6, array[int4range(0, 1440)]),
  '{}'::text[], 'zones.json: Nuuk: 22:30 + 60 on the day whose last hour is skipped counts 1350 to 1410 (2027-03-27, 1350 to 1410)');
select is(pg_temp.fixture_slot('America/Godthab', '2027-01-15T11:00:00Z', 60, 5, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Nuuk under its legacy name (2027-01-15, 540 to 600)');
select is(pg_temp.fixture_slot('Asia/Almaty', '2027-03-02T04:00:00Z', 60, 2, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Almaty (+05:00 since 2024) (2027-03-02, 540 to 600)');
select is(pg_temp.fixture_slot('Europe/Kyiv', '2027-03-02T07:00:00Z', 60, 2, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Kyiv (2027-03-02, 540 to 600)');
select is(pg_temp.fixture_slot('Europe/Kiev', '2027-03-02T07:00:00Z', 60, 2, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Kyiv under its legacy name (2027-03-02, 540 to 600)');
select is(pg_temp.fixture_slot('Europe/Kyiv', '2027-07-15T06:00:00Z', 60, 4, array[int4range(540, 600)]),
  '{}'::text[], 'zones.json: Kyiv in summer (2027-07-15, 540 to 600)');
select is(pg_temp.fixture_slot('Europe/Berlin', '2027-03-02T08:30:00Z', 60, 2, array[int4range(540, 600), int4range(600, 660)]),
  '{hours}'::text[], 'zones.json: two touching ranges do not join: 9:30–10:30 against 9–10 and 10–11 (2027-03-02, 570 to 630)');
-- Luis as he was: Berlin, open around the clock.
update public.booking_settings set time_zone = 'Europe/Berlin' where profile_id = pg_temp.uid('luis');
delete from public.booking_hours where profile_id = pg_temp.uid('luis');
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select pg_temp.uid('luis'), d, 0, 1440 from generate_series(1, 7) d;
select is(public.booking_zone_offset('Europe/Berlin', '2027-03-28T00:59:00Z'), 60, 'zones.json: Europe/Berlin at 2027-03-28T00:59:00Z is 60 minutes ahead of UTC');
select is(public.booking_zone_offset('Europe/Berlin', '2027-03-28T01:00:00Z'), 120, 'zones.json: Europe/Berlin at 2027-03-28T01:00:00Z is 120 minutes ahead of UTC');
select is(public.booking_zone_offset('Europe/Berlin', '2027-10-31T00:59:00Z'), 120, 'zones.json: Europe/Berlin at 2027-10-31T00:59:00Z is 120 minutes ahead of UTC');
select is(public.booking_zone_offset('Europe/Berlin', '2027-10-31T01:00:00Z'), 60, 'zones.json: Europe/Berlin at 2027-10-31T01:00:00Z is 60 minutes ahead of UTC');
select is(public.booking_zone_offset('Africa/Cairo', '2027-04-29T21:59:00Z'), 120, 'zones.json: Africa/Cairo at 2027-04-29T21:59:00Z is 120 minutes ahead of UTC');
select is(public.booking_zone_offset('Africa/Cairo', '2027-04-29T22:00:00Z'), 180, 'zones.json: Africa/Cairo at 2027-04-29T22:00:00Z is 180 minutes ahead of UTC');
select is(public.booking_zone_offset('Africa/Cairo', '2027-10-28T20:59:00Z'), 180, 'zones.json: Africa/Cairo at 2027-10-28T20:59:00Z is 180 minutes ahead of UTC');
select is(public.booking_zone_offset('Africa/Cairo', '2027-10-28T21:00:00Z'), 120, 'zones.json: Africa/Cairo at 2027-10-28T21:00:00Z is 120 minutes ahead of UTC');
select is(public.booking_zone_offset('Asia/Kolkata', '2027-03-02T03:30:00Z'), 330, 'zones.json: Asia/Kolkata at 2027-03-02T03:30:00Z is 330 minutes ahead of UTC');
select is(public.booking_zone_offset('Asia/Calcutta', '2027-03-02T03:30:00Z'), 330, 'zones.json: Asia/Calcutta at 2027-03-02T03:30:00Z is 330 minutes ahead of UTC');
select is(public.booking_zone_offset('Australia/Lord_Howe', '2027-04-03T14:59:00Z'), 660, 'zones.json: Australia/Lord_Howe at 2027-04-03T14:59:00Z is 660 minutes ahead of UTC');
select is(public.booking_zone_offset('Australia/Lord_Howe', '2027-04-03T15:00:00Z'), 630, 'zones.json: Australia/Lord_Howe at 2027-04-03T15:00:00Z is 630 minutes ahead of UTC');
select is(public.booking_zone_offset('Australia/Lord_Howe', '2027-10-02T15:29:00Z'), 630, 'zones.json: Australia/Lord_Howe at 2027-10-02T15:29:00Z is 630 minutes ahead of UTC');
select is(public.booking_zone_offset('Australia/Lord_Howe', '2027-10-02T15:30:00Z'), 660, 'zones.json: Australia/Lord_Howe at 2027-10-02T15:30:00Z is 660 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Sao_Paulo', '2027-01-15T12:00:00Z'), -180, 'zones.json: America/Sao_Paulo at 2027-01-15T12:00:00Z is -180 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Sao_Paulo', '2027-11-15T12:00:00Z'), -180, 'zones.json: America/Sao_Paulo at 2027-11-15T12:00:00Z is -180 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Nuuk', '2027-03-28T00:59:00Z'), -120, 'zones.json: America/Nuuk at 2027-03-28T00:59:00Z is -120 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Nuuk', '2027-03-28T01:00:00Z'), -60, 'zones.json: America/Nuuk at 2027-03-28T01:00:00Z is -60 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Godthab', '2027-03-28T01:00:00Z'), -60, 'zones.json: America/Godthab at 2027-03-28T01:00:00Z is -60 minutes ahead of UTC');
select is(public.booking_zone_offset('Asia/Almaty', '2027-01-15T12:00:00Z'), 300, 'zones.json: Asia/Almaty at 2027-01-15T12:00:00Z is 300 minutes ahead of UTC');
select is(public.booking_zone_offset('Asia/Almaty', '2027-07-15T12:00:00Z'), 300, 'zones.json: Asia/Almaty at 2027-07-15T12:00:00Z is 300 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Asuncion', '2027-01-15T12:00:00Z'), -180, 'zones.json: America/Asuncion at 2027-01-15T12:00:00Z is -180 minutes ahead of UTC');
select is(public.booking_zone_offset('America/Asuncion', '2027-07-15T12:00:00Z'), -180, 'zones.json: America/Asuncion at 2027-07-15T12:00:00Z is -180 minutes ahead of UTC');
select is(public.booking_zone_offset('Europe/Kyiv', '2027-01-15T12:00:00Z'), 120, 'zones.json: Europe/Kyiv at 2027-01-15T12:00:00Z is 120 minutes ahead of UTC');
select is(public.booking_zone_offset('Europe/Kiev', '2027-07-15T12:00:00Z'), 180, 'zones.json: Europe/Kiev at 2027-07-15T12:00:00Z is 180 minutes ahead of UTC');
select is(public.booking_zone_offset('Europe/Kyiv', '2027-07-15T12:00:00Z'), 180, 'zones.json: Europe/Kyiv at 2027-07-15T12:00:00Z is 180 minutes ahead of UTC');
select is(public.booking_zone_offset('America/New_York', '2027-03-14T06:59:00Z'), -300, 'zones.json: America/New_York at 2027-03-14T06:59:00Z is -300 minutes ahead of UTC');
select is(public.booking_zone_offset('America/New_York', '2027-03-14T07:00:00Z'), -240, 'zones.json: America/New_York at 2027-03-14T07:00:00Z is -240 minutes ahead of UTC');
select is(public.booking_zone_offset('America/New_York', '2027-11-07T05:59:00Z'), -240, 'zones.json: America/New_York at 2027-11-07T05:59:00Z is -240 minutes ahead of UTC');
select is(public.booking_zone_offset('America/New_York', '2027-11-07T06:00:00Z'), -300, 'zones.json: America/New_York at 2027-11-07T06:00:00Z is -300 minutes ahead of UTC');
select is(public.booking_zone_offset('Asia/Dubai', '2027-07-15T12:00:00Z'), 240, 'zones.json: Asia/Dubai at 2027-07-15T12:00:00Z is 240 minutes ahead of UTC');
select is(public.booking_zone_offset('Pacific/Kanton', '2027-07-15T12:00:00Z'), 780, 'zones.json: Pacific/Kanton at 2027-07-15T12:00:00Z is 780 minutes ahead of UTC');
select ok(exists (select 1 from pg_catalog.pg_timezone_names z where z.name = 'Europe/Kyiv'), 'zones.json: Postgres knows the primary name Europe/Kyiv');
select is((select array_agg(public.booking_zone_offset('Europe/Kiev', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  (select array_agg(public.booking_zone_offset('Europe/Kyiv', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  'zones.json: Europe/Kiev and Europe/Kyiv keep the same clock all of 2027');
select ok(exists (select 1 from pg_catalog.pg_timezone_names z where z.name = 'Asia/Kolkata'), 'zones.json: Postgres knows the primary name Asia/Kolkata');
select is((select array_agg(public.booking_zone_offset('Asia/Calcutta', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  (select array_agg(public.booking_zone_offset('Asia/Kolkata', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  'zones.json: Asia/Calcutta and Asia/Kolkata keep the same clock all of 2027');
select ok(exists (select 1 from pg_catalog.pg_timezone_names z where z.name = 'America/Nuuk'), 'zones.json: Postgres knows the primary name America/Nuuk');
select is((select array_agg(public.booking_zone_offset('America/Godthab', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  (select array_agg(public.booking_zone_offset('America/Nuuk', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  'zones.json: America/Godthab and America/Nuuk keep the same clock all of 2027');
select ok(exists (select 1 from pg_catalog.pg_timezone_names z where z.name = 'Pacific/Kanton'), 'zones.json: Postgres knows the primary name Pacific/Kanton');
select is((select array_agg(public.booking_zone_offset('Pacific/Enderbury', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  (select array_agg(public.booking_zone_offset('Pacific/Kanton', t) order by t) from generate_series('2027-01-01 00:00+00'::timestamptz, '2028-01-01 00:00+00', interval '1 day') t),
  'zones.json: Pacific/Enderbury and Pacific/Kanton keep the same clock all of 2027');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-BW', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-01-06 heilige_drei_koenige', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam', '2026-10-03 tag_der_deutschen_einheit', '2026-11-01 allerheiligen', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-01-06 heilige_drei_koenige', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam', '2027-10-03 tag_der_deutschen_einheit', '2027-11-01 allerheiligen', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-01-06 heilige_drei_koenige', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam', '2028-10-03 tag_der_deutschen_einheit', '2028-11-01 allerheiligen', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-01-06 heilige_drei_koenige', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam', '2029-10-03 tag_der_deutschen_einheit', '2029-11-01 allerheiligen', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-01-06 heilige_drei_koenige', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam', '2030-10-03 tag_der_deutschen_einheit', '2030-11-01 allerheiligen', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-01-06 heilige_drei_koenige', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam', '2031-10-03 tag_der_deutschen_einheit', '2031-11-01 allerheiligen', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-01-06 heilige_drei_koenige', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam', '2032-10-03 tag_der_deutschen_einheit', '2032-11-01 allerheiligen', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-01-06 heilige_drei_koenige', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam', '2033-10-03 tag_der_deutschen_einheit', '2033-11-01 allerheiligen', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-01-06 heilige_drei_koenige', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam', '2034-10-03 tag_der_deutschen_einheit', '2034-11-01 allerheiligen', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-01-06 heilige_drei_koenige', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam', '2035-10-03 tag_der_deutschen_einheit', '2035-11-01 allerheiligen', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-BW, 2026–2035 (120 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-BY', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-01-06 heilige_drei_koenige', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam', '2026-08-08 augsburger_friedensfest partial', '2026-08-15 mariae_himmelfahrt partial', '2026-10-03 tag_der_deutschen_einheit', '2026-11-01 allerheiligen', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-01-06 heilige_drei_koenige', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam', '2027-08-08 augsburger_friedensfest partial', '2027-08-15 mariae_himmelfahrt partial', '2027-10-03 tag_der_deutschen_einheit', '2027-11-01 allerheiligen', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-01-06 heilige_drei_koenige', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam', '2028-08-08 augsburger_friedensfest partial', '2028-08-15 mariae_himmelfahrt partial', '2028-10-03 tag_der_deutschen_einheit', '2028-11-01 allerheiligen', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-01-06 heilige_drei_koenige', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam', '2029-08-08 augsburger_friedensfest partial', '2029-08-15 mariae_himmelfahrt partial', '2029-10-03 tag_der_deutschen_einheit', '2029-11-01 allerheiligen', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-01-06 heilige_drei_koenige', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam', '2030-08-08 augsburger_friedensfest partial', '2030-08-15 mariae_himmelfahrt partial', '2030-10-03 tag_der_deutschen_einheit', '2030-11-01 allerheiligen', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-01-06 heilige_drei_koenige', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam', '2031-08-08 augsburger_friedensfest partial', '2031-08-15 mariae_himmelfahrt partial', '2031-10-03 tag_der_deutschen_einheit', '2031-11-01 allerheiligen', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-01-06 heilige_drei_koenige', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam', '2032-08-08 augsburger_friedensfest partial', '2032-08-15 mariae_himmelfahrt partial', '2032-10-03 tag_der_deutschen_einheit', '2032-11-01 allerheiligen', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-01-06 heilige_drei_koenige', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam', '2033-08-08 augsburger_friedensfest partial', '2033-08-15 mariae_himmelfahrt partial', '2033-10-03 tag_der_deutschen_einheit', '2033-11-01 allerheiligen', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-01-06 heilige_drei_koenige', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam', '2034-08-08 augsburger_friedensfest partial', '2034-08-15 mariae_himmelfahrt partial', '2034-10-03 tag_der_deutschen_einheit', '2034-11-01 allerheiligen', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-01-06 heilige_drei_koenige', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam', '2035-08-08 augsburger_friedensfest partial', '2035-08-15 mariae_himmelfahrt partial', '2035-10-03 tag_der_deutschen_einheit', '2035-11-01 allerheiligen', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-BY, 2026–2035 (140 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-BE', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-03-08 frauentag', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-08 frauentag', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-03-08 frauentag', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-08 frauentag', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-03-08 frauentag', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-03-08 frauentag', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-08 frauentag', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-03-08 frauentag', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-03-08 frauentag', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-08 frauentag', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-BE, 2026–2035 (100 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-BB', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-05 ostersonntag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-24 pfingstsonntag', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-28 ostersonntag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-16 pfingstsonntag', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-16 ostersonntag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-04 pfingstsonntag', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-01 ostersonntag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-20 pfingstsonntag', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-21 ostersonntag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-09 pfingstsonntag', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-13 ostersonntag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-01 pfingstsonntag', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-28 ostersonntag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-16 pfingstsonntag', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-17 ostersonntag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-05 pfingstsonntag', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-09 ostersonntag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-28 pfingstsonntag', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-25 ostersonntag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-13 pfingstsonntag', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-BB, 2026–2035 (120 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-HB', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-HB, 2026–2035 (100 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-HH', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-HH, 2026–2035 (100 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-HE', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam', '2026-10-03 tag_der_deutschen_einheit', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam', '2027-10-03 tag_der_deutschen_einheit', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam', '2028-10-03 tag_der_deutschen_einheit', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam', '2029-10-03 tag_der_deutschen_einheit', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam', '2030-10-03 tag_der_deutschen_einheit', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam', '2031-10-03 tag_der_deutschen_einheit', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam', '2032-10-03 tag_der_deutschen_einheit', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam', '2033-10-03 tag_der_deutschen_einheit', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam', '2034-10-03 tag_der_deutschen_einheit', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam', '2035-10-03 tag_der_deutschen_einheit', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-HE, 2026–2035 (100 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-MV', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-03-08 frauentag', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-08 frauentag', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-03-08 frauentag', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-08 frauentag', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-03-08 frauentag', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-03-08 frauentag', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-08 frauentag', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-03-08 frauentag', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-03-08 frauentag', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-08 frauentag', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-MV, 2026–2035 (110 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-NI', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-NI, 2026–2035 (100 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-NW', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam', '2026-10-03 tag_der_deutschen_einheit', '2026-11-01 allerheiligen', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam', '2027-10-03 tag_der_deutschen_einheit', '2027-11-01 allerheiligen', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam', '2028-10-03 tag_der_deutschen_einheit', '2028-11-01 allerheiligen', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam', '2029-10-03 tag_der_deutschen_einheit', '2029-11-01 allerheiligen', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam', '2030-10-03 tag_der_deutschen_einheit', '2030-11-01 allerheiligen', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam', '2031-10-03 tag_der_deutschen_einheit', '2031-11-01 allerheiligen', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam', '2032-10-03 tag_der_deutschen_einheit', '2032-11-01 allerheiligen', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam', '2033-10-03 tag_der_deutschen_einheit', '2033-11-01 allerheiligen', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam', '2034-10-03 tag_der_deutschen_einheit', '2034-11-01 allerheiligen', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam', '2035-10-03 tag_der_deutschen_einheit', '2035-11-01 allerheiligen', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-NW, 2026–2035 (110 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-RP', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam', '2026-10-03 tag_der_deutschen_einheit', '2026-11-01 allerheiligen', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam', '2027-10-03 tag_der_deutschen_einheit', '2027-11-01 allerheiligen', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam', '2028-10-03 tag_der_deutschen_einheit', '2028-11-01 allerheiligen', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam', '2029-10-03 tag_der_deutschen_einheit', '2029-11-01 allerheiligen', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam', '2030-10-03 tag_der_deutschen_einheit', '2030-11-01 allerheiligen', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam', '2031-10-03 tag_der_deutschen_einheit', '2031-11-01 allerheiligen', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam', '2032-10-03 tag_der_deutschen_einheit', '2032-11-01 allerheiligen', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam', '2033-10-03 tag_der_deutschen_einheit', '2033-11-01 allerheiligen', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam', '2034-10-03 tag_der_deutschen_einheit', '2034-11-01 allerheiligen', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam', '2035-10-03 tag_der_deutschen_einheit', '2035-11-01 allerheiligen', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-RP, 2026–2035 (110 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-SL', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam', '2026-08-15 mariae_himmelfahrt', '2026-10-03 tag_der_deutschen_einheit', '2026-11-01 allerheiligen', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam', '2027-08-15 mariae_himmelfahrt', '2027-10-03 tag_der_deutschen_einheit', '2027-11-01 allerheiligen', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam', '2028-08-15 mariae_himmelfahrt', '2028-10-03 tag_der_deutschen_einheit', '2028-11-01 allerheiligen', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam', '2029-08-15 mariae_himmelfahrt', '2029-10-03 tag_der_deutschen_einheit', '2029-11-01 allerheiligen', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam', '2030-08-15 mariae_himmelfahrt', '2030-10-03 tag_der_deutschen_einheit', '2030-11-01 allerheiligen', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam', '2031-08-15 mariae_himmelfahrt', '2031-10-03 tag_der_deutschen_einheit', '2031-11-01 allerheiligen', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam', '2032-08-15 mariae_himmelfahrt', '2032-10-03 tag_der_deutschen_einheit', '2032-11-01 allerheiligen', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam', '2033-08-15 mariae_himmelfahrt', '2033-10-03 tag_der_deutschen_einheit', '2033-11-01 allerheiligen', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam', '2034-08-15 mariae_himmelfahrt', '2034-10-03 tag_der_deutschen_einheit', '2034-11-01 allerheiligen', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam', '2035-08-15 mariae_himmelfahrt', '2035-10-03 tag_der_deutschen_einheit', '2035-11-01 allerheiligen', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-SL, 2026–2035 (120 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-SN', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam partial', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-11-18 buss_und_bettag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam partial', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-11-17 buss_und_bettag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam partial', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-11-22 buss_und_bettag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam partial', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-11-21 buss_und_bettag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam partial', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-11-20 buss_und_bettag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam partial', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-11-19 buss_und_bettag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam partial', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-11-17 buss_und_bettag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam partial', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-11-16 buss_und_bettag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam partial', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-11-22 buss_und_bettag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam partial', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-11-21 buss_und_bettag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-SN, 2026–2035 (120 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-ST', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-01-06 heilige_drei_koenige', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-01-06 heilige_drei_koenige', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-01-06 heilige_drei_koenige', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-01-06 heilige_drei_koenige', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-01-06 heilige_drei_koenige', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-01-06 heilige_drei_koenige', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-01-06 heilige_drei_koenige', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-01-06 heilige_drei_koenige', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-01-06 heilige_drei_koenige', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-01-06 heilige_drei_koenige', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-ST, 2026–2035 (110 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-SH', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-SH, 2026–2035 (100 holidays, as holidays.ts computes them)');
select is(array(select hd.day::text || ' ' || hd.name || case when hd.partial then ' partial' else '' end
    from public.booking_holidays('DE-TH', '2026-01-01', '2035-12-31') hd order by hd.day, hd.name collate "C"),
  array['2026-01-01 neujahr', '2026-04-03 karfreitag', '2026-04-06 ostermontag', '2026-05-01 tag_der_arbeit', '2026-05-14 christi_himmelfahrt', '2026-05-25 pfingstmontag', '2026-06-04 fronleichnam partial', '2026-09-20 weltkindertag', '2026-10-03 tag_der_deutschen_einheit', '2026-10-31 reformationstag', '2026-12-25 erster_weihnachtstag', '2026-12-26 zweiter_weihnachtstag', '2027-01-01 neujahr', '2027-03-26 karfreitag', '2027-03-29 ostermontag', '2027-05-01 tag_der_arbeit', '2027-05-06 christi_himmelfahrt', '2027-05-17 pfingstmontag', '2027-05-27 fronleichnam partial', '2027-09-20 weltkindertag', '2027-10-03 tag_der_deutschen_einheit', '2027-10-31 reformationstag', '2027-12-25 erster_weihnachtstag', '2027-12-26 zweiter_weihnachtstag', '2028-01-01 neujahr', '2028-04-14 karfreitag', '2028-04-17 ostermontag', '2028-05-01 tag_der_arbeit', '2028-05-25 christi_himmelfahrt', '2028-06-05 pfingstmontag', '2028-06-15 fronleichnam partial', '2028-09-20 weltkindertag', '2028-10-03 tag_der_deutschen_einheit', '2028-10-31 reformationstag', '2028-12-25 erster_weihnachtstag', '2028-12-26 zweiter_weihnachtstag', '2029-01-01 neujahr', '2029-03-30 karfreitag', '2029-04-02 ostermontag', '2029-05-01 tag_der_arbeit', '2029-05-10 christi_himmelfahrt', '2029-05-21 pfingstmontag', '2029-05-31 fronleichnam partial', '2029-09-20 weltkindertag', '2029-10-03 tag_der_deutschen_einheit', '2029-10-31 reformationstag', '2029-12-25 erster_weihnachtstag', '2029-12-26 zweiter_weihnachtstag', '2030-01-01 neujahr', '2030-04-19 karfreitag', '2030-04-22 ostermontag', '2030-05-01 tag_der_arbeit', '2030-05-30 christi_himmelfahrt', '2030-06-10 pfingstmontag', '2030-06-20 fronleichnam partial', '2030-09-20 weltkindertag', '2030-10-03 tag_der_deutschen_einheit', '2030-10-31 reformationstag', '2030-12-25 erster_weihnachtstag', '2030-12-26 zweiter_weihnachtstag', '2031-01-01 neujahr', '2031-04-11 karfreitag', '2031-04-14 ostermontag', '2031-05-01 tag_der_arbeit', '2031-05-22 christi_himmelfahrt', '2031-06-02 pfingstmontag', '2031-06-12 fronleichnam partial', '2031-09-20 weltkindertag', '2031-10-03 tag_der_deutschen_einheit', '2031-10-31 reformationstag', '2031-12-25 erster_weihnachtstag', '2031-12-26 zweiter_weihnachtstag', '2032-01-01 neujahr', '2032-03-26 karfreitag', '2032-03-29 ostermontag', '2032-05-01 tag_der_arbeit', '2032-05-06 christi_himmelfahrt', '2032-05-17 pfingstmontag', '2032-05-27 fronleichnam partial', '2032-09-20 weltkindertag', '2032-10-03 tag_der_deutschen_einheit', '2032-10-31 reformationstag', '2032-12-25 erster_weihnachtstag', '2032-12-26 zweiter_weihnachtstag', '2033-01-01 neujahr', '2033-04-15 karfreitag', '2033-04-18 ostermontag', '2033-05-01 tag_der_arbeit', '2033-05-26 christi_himmelfahrt', '2033-06-06 pfingstmontag', '2033-06-16 fronleichnam partial', '2033-09-20 weltkindertag', '2033-10-03 tag_der_deutschen_einheit', '2033-10-31 reformationstag', '2033-12-25 erster_weihnachtstag', '2033-12-26 zweiter_weihnachtstag', '2034-01-01 neujahr', '2034-04-07 karfreitag', '2034-04-10 ostermontag', '2034-05-01 tag_der_arbeit', '2034-05-18 christi_himmelfahrt', '2034-05-29 pfingstmontag', '2034-06-08 fronleichnam partial', '2034-09-20 weltkindertag', '2034-10-03 tag_der_deutschen_einheit', '2034-10-31 reformationstag', '2034-12-25 erster_weihnachtstag', '2034-12-26 zweiter_weihnachtstag', '2035-01-01 neujahr', '2035-03-23 karfreitag', '2035-03-26 ostermontag', '2035-05-01 tag_der_arbeit', '2035-05-03 christi_himmelfahrt', '2035-05-14 pfingstmontag', '2035-05-24 fronleichnam partial', '2035-09-20 weltkindertag', '2035-10-03 tag_der_deutschen_einheit', '2035-10-31 reformationstag', '2035-12-25 erster_weihnachtstag', '2035-12-26 zweiter_weihnachtstag'],
  'holidays.json: DE-TH, 2026–2035 (120 holidays, as holidays.ts computes them)');
-- </bookings-fixtures>

-- ── The engine's read: booking_availability lists the options with their buffers, notice and window (B3) ──
update public.booking_services set buffer_before = 10, buffer_after = 20, min_notice_minutes = 45 where profile_id = pg_temp.uid('mira');
select is((select jsonb_agg(o - 'id' - 'serviceId') from jsonb_array_elements(public.booking_availability('mira-b2', '2027-03-01', '2027-03-07') -> 'options') o),
  '[{"minutes": 60, "before": 10, "after": 20, "minNoticeMinutes": 45, "maxDaysAhead": 60, "approval": "auto"}]'::jsonb,
  'booking_availability lists Mira''s option: its minutes, buffer plus travel before and after, the service''s notice, the settings'' window and the approval');
select is((public.booking_availability('mira-b2', '2027-03-01', '2027-03-07') #>> '{options,0,id}')::uuid,
  (select so.id from public.booking_service_options so where so.profile_id = pg_temp.uid('mira')), 'by its id');
update public.booking_services set active = false where profile_id = pg_temp.uid('mira');
select is(public.booking_availability('mira-b2', '2027-03-01', '2027-03-07'), null, 'no active service: no offer, no availability');
update public.booking_services set active = true, buffer_before = 0, buffer_after = 0, min_notice_minutes = null where profile_id = pg_temp.uid('mira');
select is(jsonb_array_length(public.booking_availability('mira-b2', '2027-03-01', '2027-03-07') -> 'options'), 1, 'and back');

-- Other hours on a date and time off, through the owner's functions.
set local role authenticated;
select pg_temp.act_as('chili');
select is((public.booking_overrides_save('2027-03-13', '[{"start": 600, "end": 660}, {"start": 660, "end": 720}]', 8) ->> 'revision')::int, 9,
  'Chili works 10–12 on Saturday 13 March');
select is((public.booking_time_off_save('{"from_day": "2027-03-12", "to_day": "2027-03-12", "label": "Fortbildung"}', 9) ->> 'revision')::int, 10,
  'and takes Friday 12 March off');
reset role;
select is((select array_agg(int4range(start_minute, end_minute))::text from public.booking_day_overrides where profile_id = pg_temp.uid('chili')),
  '{"[600,720)"}', 'the date''s touching ranges are merged');
select is(public.booking_time_problems(pg_temp.uid('chili'), pg_temp.berlin('2027-03-13 09:00'), pg_temp.berlin('2027-03-13 10:00')),
  '{hours}', 'the date''s ranges replace the weekday''s');
select is(public.booking_time_problems(pg_temp.uid('chili'), pg_temp.berlin('2027-03-13 10:00'), pg_temp.berlin('2027-03-13 11:00')),
  '{}', 'inside them it is open');
select is(public.booking_time_problems(pg_temp.uid('chili'), pg_temp.berlin('2027-03-12 10:00'), pg_temp.berlin('2027-03-12 11:00')),
  '{time_off}', 'time off closes the whole local date');

select is((select jsonb_object_agg(o ->> 'minutes', o ->> 'approval')
    from jsonb_array_elements(public.booking_availability('chili-b2', '2027-03-01', '2027-03-07') -> 'options') o
    where (o ->> 'serviceId')::uuid = (select v.id from public.booking_services v where v.profile_id = pg_temp.uid('chili') and v.title = 'Massage')),
  '{"60": "auto", "90": "manual", "120": "auto"}'::jsonb,
  'each option carries its approval: the home visit asks for it, so the engine keeps its request margin (review 8)');

-- The notice and the window at their edges (review 12), Monday 1 March 08:00: 120 minutes and 60 × 24 hours.
select is(public.booking_slot_problems(pg_temp.uid('chili'), pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-01 09:59'),
    pg_temp.berlin('2027-03-01 08:00'), null), '{notice}', 'a start one minute inside the notice is refused with notice');
select is(public.booking_slot_problems(pg_temp.uid('chili'), pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-01 10:00'),
    pg_temp.berlin('2027-03-01 08:00'), null), '{}', 'exactly 120 minutes ahead is bookable');
select is(public.booking_slot_problems(pg_temp.uid('chili'), pg_temp.opt('chili', 'Massage', 60),
    pg_temp.berlin('2027-03-01 08:00') + make_interval(hours => 24 * 60), pg_temp.berlin('2027-03-01 08:00'), null), '{}',
  'exactly 60 × 24 hours ahead (Friday 30 April, 09:00 in summer time) is bookable');
select is(public.booking_slot_problems(pg_temp.uid('chili'), pg_temp.opt('chili', 'Massage', 60),
    pg_temp.berlin('2027-03-01 08:00') + make_interval(hours => 24 * 60, mins => 1), pg_temp.berlin('2027-03-01 08:00'), null),
  '{window}', 'one minute later is beyond the window');

-- ── A visitor books (ADR §5) ────────────────────────────────────────────────────────────────
create temporary table answers (name text primary key, answer jsonb);
grant select, insert, update on pg_temp.answers to authenticated, service_role;
create function pg_temp.keep(answer_name text, answer jsonb) returns void
language sql as $$
  insert into pg_temp.answers (name, answer) values (answer_name, answer)
    on conflict (name) do update set answer = excluded.answer;
$$;
create function pg_temp.id(answer_name text) returns uuid
language sql stable as $$
  select (a.answer ->> 'id')::uuid from pg_temp.answers a where a.name = answer_name;
$$;
create function pg_temp.answer(answer_name text) returns jsonb
language sql stable as $$
  select a.answer from pg_temp.answers a where a.name = answer_name;
$$;

select pg_temp.keep('anna', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 10:00'),
  'anna@example.org', 'ip-anna'));
select is(pg_temp.answer('anna') ->> 'status', 'confirmed', 'an automatic booking is confirmed at once');
select matches(pg_temp.answer('anna') ->> 'reference', '^LY-[0-9A-HJKMNP-TV-Z]{6}$', 'it has a reference');
select is((select array_agg(n.kind order by n.kind) from public.booking_notifications n where n.booking_id = pg_temp.id('anna') and n.kind <> 'reminder'),
  array['confirmation', 'owner_new'], 'its first sends are the confirmation and the owner''s mail');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('anna') and n.kind <> 'reminder'
    and n.claim = (pg_temp.answer('anna') ->> 'claim')::uuid and n.claimed_until = pg_temp.berlin('2027-03-01 08:02')),
  2, 'both already claimed by the visitor''s request for two minutes (EW2)');
select is(jsonb_array_length(pg_temp.answer('anna') -> 'notifications'), 2, 'and returned with the answer');
select is((select n.due_at from public.booking_notifications n where n.booking_id = pg_temp.id('anna') and n.kind = 'reminder'),
  pg_temp.berlin('2027-03-01 10:00'), 'a reminder is due 24 hours before');
select is((select n.claim from public.booking_notifications n where n.booking_id = pg_temp.id('anna') and n.kind = 'reminder'),
  null, 'unclaimed, for the job');
select is((select array_agg(l.scope order by l.scope) from public.booking_limits l where l.booking_id = pg_temp.id('anna')),
  array['booking_email', 'booking_ip'], 'the limits count the IP key and the address');
select is((select count(*)::int from public.booking_events e where e.booking_id = pg_temp.id('anna') and e.action = 'created' and e.actor = 'visitor'),
  1, 'the history starts with "created"');

-- An overlapping booking inserted directly, around every function (EW6).
create function pg_temp.raw_booking(handle text, starts timestamptz, minutes integer, raw_status text default 'confirmed',
  ref text default null) returns uuid
language sql as $$
  insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label,
      starts_at, ends_at, status, source, visitor_name, visitor_email, idempotency_key, request_hash)
    values (coalesce(ref, 'LY-' || upper(substr(md5(random()::text), 1, 6))), pg_temp.uid(handle), 'Direkt', minutes, 'free',
      'EUR', 'studio', 'Studio', starts, starts + make_interval(mins => minutes), raw_status, 'owner', 'Direkt Eintrag',
      'direkt@example.org', gen_random_uuid(), repeat('0', 64))
  returning id;
$$;
select throws_ok($$ select pg_temp.raw_booking('chili', pg_temp.berlin('2027-03-02 10:30'), 30, 'confirmed', 'LY-00000A') $$, '23P01', null,
  'an overlapping booking inserted directly raises 23P01: Postgres itself refuses a double booking (EW6)');
select throws_ok($$ select pg_temp.raw_booking('chili', pg_temp.berlin('2027-03-02 10:59'), 30, 'pending_code', 'LY-00000B') $$, '23P01', null,
  'a hold overlaps as well');
select lives_ok($$ select pg_temp.raw_booking('chili', pg_temp.berlin('2027-03-02 10:30'), 30, 'cancelled_owner', 'LY-00000C') $$,
  'a cancelled one does not hold the time');
select lives_ok($$ select pg_temp.raw_booking('mira', pg_temp.berlin('2027-03-02 10:30'), 30, 'confirmed', 'LY-00000D') $$,
  'nor does another account''s');

-- Idempotency (EG4).
select set_config('test.key', gen_random_uuid()::text, true);
select pg_temp.keep('ida', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 15:00'),
  'ida@example.org', 'ip-ida', jsonb_build_object('idempotency_key', current_setting('test.key'), 'request_hash', pg_temp.hex('ida-1'))));
select pg_temp.keep('ida-again', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 15:00'),
  'ida@example.org', 'ip-ida', jsonb_build_object('idempotency_key', current_setting('test.key'), 'request_hash', pg_temp.hex('ida-1'))));
select is(pg_temp.answer('ida-again') - 'claim' - 'notifications', pg_temp.answer('ida') - 'claim' - 'notifications',
  'the same key and hash give the same answer');
select is((select count(*)::int from public.bookings where idempotency_key = current_setting('test.key')::uuid), 1, 'and one row');
select is(pg_temp.rows_of(pg_temp.id('ida')), 3, 'and no second set of e-mails');
select is(pg_temp.error_of(format($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 16:00'),
    'ida@example.org', 'ip-ida', jsonb_build_object('idempotency_key', %L, 'request_hash', pg_temp.hex('ida-2'))) $$, current_setting('test.key'))),
  'P0001 linkyo:key_reuse', 'the same key with another payload is key_reuse');

-- A forced reference collision is retried (EG20).
select pg_temp.queue_refs(array['LY-AAAAAA']);
select pg_temp.keep('ref-1', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 17:00'), 'ref1@example.org', 'ip-ref'));
select pg_temp.queue_refs(array['LY-AAAAAA', 'LY-BBBBBB']);
select pg_temp.keep('ref-2', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 18:00'), 'ref2@example.org', 'ip-ref'));
select is(pg_temp.answer('ref-1') ->> 'reference', 'LY-AAAAAA', 'the first booking takes LY-AAAAAA');
select is(pg_temp.answer('ref-2') ->> 'reference', 'LY-BBBBBB', 'the second collides on it and is retried with the next reference');
select is((select last_value from pg_temp.reference_draws), (select max(n) from pg_temp.reference_queue),
  'both queued references were drawn, the colliding one and the retry');

-- Every answer of ADR §5's map.
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-01 09:00')) $$),
  'P0001 linkyo:notice', 'an hour ahead is too soon (notice 120 minutes)');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-05-03 10:00')) $$),
  'P0001 linkyo:window', 'beyond 60 days is outside the window');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-08 10:00')) $$),
  'P0001 linkyo:closed', 'Women''s Day in Berlin is closed');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-07 10:00')) $$),
  'P0001 linkyo:closed', 'a Sunday without hours is closed');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 10:30')) $$),
  'P0001 linkyo:taken', 'an overlap is taken');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Sportmassage', 45), pg_temp.berlin('2027-03-02 11:00')) $$),
  'P0001 linkyo:taken', 'a 15-minute buffer before keeps 11:00 free after a booking ending at 11:00');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', gen_random_uuid(), pg_temp.berlin('2027-03-02 12:00')) $$),
  'P0001 linkyo:option', 'an unknown option is gone');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00'),
    extra => jsonb_build_object('service_id', gen_random_uuid())) $$),
  'P0001 linkyo:service', 'an option under another service names the service');
select is(pg_temp.error_of($$ select pg_temp.book('nobody-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00')) $$),
  'P0001 linkyo:notPublic', 'an unknown page is not public');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00'),
    extra => '{"name": ""}') $$), 'P0001 linkyo:invalid name', 'a name is required');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00'),
    extra => '{"email": "not-an-address"}') $$), 'P0001 linkyo:invalid email', 'an e-mail address is required');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00'),
    extra => '{"email_hmac": null}') $$), 'P0001 linkyo:invalid hmac', 'both HMACs are required');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-03 10:00')) $$),
  'P0001 linkyo:invalid address', 'a home visit needs the address');
update public.booking_settings set daily_cap = 1 where profile_id = pg_temp.uid('chili');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00')) $$),
  'P0001 linkyo:cap', 'a full day is capped');
update public.booking_settings set daily_cap = null, enabled = false where profile_id = pg_temp.uid('chili');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 12:00')) $$),
  'P0001 linkyo:unavailable', 'switched off, the page is up but bookings are not possible');
update public.booking_settings set enabled = true where profile_id = pg_temp.uid('chili');

-- Requests (EW11): approval from the place; expiry least(t + 24 h, starts_at − 30 min); under 15 minutes refused.
select pg_temp.keep('vic', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-03 14:30'),
  'vic@example.org', 'ip-vic', '{"address": "Torstraße 5, 10119 Berlin"}'));
select is(pg_temp.answer('vic') ->> 'status', 'requested', 'a home visit is a request (the place asks for approval)');
select is((pg_temp.answer('vic') ->> 'expires_at')::timestamptz, pg_temp.berlin('2027-03-02 08:00'), 'two days ahead it expires after 24 hours');
select is((select array_agg(n.kind order by n.kind) from public.booking_notifications n where n.booking_id = pg_temp.id('vic')),
  array['owner_request', 'request_received'], 'with the request mails and no reminder (EW12)');
select pg_temp.keep('ute', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-01 14:00'),
  'ute@example.org', 'ip-ute', '{"address": "Torstraße 6, 10119 Berlin"}'));
select is((pg_temp.answer('ute') ->> 'expires_at')::timestamptz, pg_temp.berlin('2027-03-01 13:30'),
  'six hours ahead it expires 30 minutes before the start');
update public.booking_settings set min_notice_minutes = 0 where profile_id = pg_temp.uid('chili');
select pg_temp.clock('2027-03-01 09:00');
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-01 09:40'),
    'wim@example.org', 'ip-wim', '{"address": "Torstraße 7, 10119 Berlin"}') $$),
  'P0001 linkyo:notice', 'a request that would expire in under 15 minutes is refused with notice, even without a notice rule');
select is(public.booking_slot_allowed('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-01 09:40')), false,
  'booking_slot_allowed refuses that start too (review 8)');
select is(public.booking_slot_allowed('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-01 09:45')), true,
  'and allows the first one 45 minutes away');
select pg_temp.keep('wim', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-01 09:45'),
  'wim@example.org', 'ip-wim', '{"address": "Torstraße 7, 10119 Berlin"}'));
select is((pg_temp.answer('wim') ->> 'expires_at')::timestamptz, pg_temp.berlin('2027-03-01 09:15'), 'exactly 15 minutes is enough');
update public.booking_settings set min_notice_minutes = 120 where profile_id = pg_temp.uid('chili');
select pg_temp.clock('2027-03-01 08:00');
-- Travel times count like buffers: the visit on Wednesday 14:30–16:00 has 30 minutes after it.
select is(pg_temp.error_of($$ select pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-03 16:00')) $$),
  'P0001 linkyo:taken', 'the travel time after a home visit keeps the next half hour free');
select pg_temp.keep('tom', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-03 16:30'), 'tom@example.org', 'ip-tom'));
select is(pg_temp.answer('tom') ->> 'status', 'confirmed', 'after it the studio is bookable');

-- ── The tick against the owner's decision, in both orders (EG7; the race itself is @real) ──
-- Tick first: at 13:31 Wim's request (lapsed 09:15) and Ute's (lapsed 13:30) are past their expiry.
select pg_temp.clock('2027-03-01 13:31');
select is(public.bookings_tick(), '{"lapsed": 2, "completed": 0}'::jsonb, 'the tick ends the two lapsed requests');
select is((pg_temp.booking(pg_temp.id('ute'))).status, 'declined', 'a lapsed request is declined');
set local role service_role;
select pg_temp.keep('ute-late', public.booking_owner_decide(pg_temp.uid('chili'), pg_temp.id('ute'), true));
reset role;
select is(pg_temp.answer('ute-late') ->> 'decided', 'false', 'deciding after the tick changes 0 rows');
select is(pg_temp.answer('ute-late') ->> 'expired', 'true', 'and tells the owner the request has expired');
select is((pg_temp.booking(pg_temp.id('ute'))).status, 'declined', 'the request stays declined');
select is((select array_agg(e.actor || ':' || e.action order by e.id) from public.booking_events e where e.booking_id = pg_temp.id('ute')),
  array['visitor:created', 'system:declined'], 'one status change in the history');
select is((select array_agg(n.kind || ':' || (n.snapshot ->> 'reason')) from public.booking_notifications n
    where n.booking_id = pg_temp.id('ute') and n.kind in ('confirmation', 'declined')),
  array['declined:lapsed'], 'and one e-mail for the visitor: the decline');
-- Decide first: Vic's request (expiring Tuesday 08:00) is accepted; the tick after its old expiry skips it.
select pg_temp.clock('2027-03-01 13:32');
set local role service_role;
select pg_temp.keep('vic-yes', public.booking_owner_decide(pg_temp.uid('chili'), pg_temp.id('vic'), true, 'Bis Mittwoch!'));
reset role;
select is(pg_temp.answer('vic-yes') ->> 'decided', 'true', 'deciding first accepts the request');
select is(pg_temp.answer('vic-yes') ->> 'status', 'confirmed', 'it is confirmed');
select is(pg_temp.answer('vic-yes') ->> 'claim', null, 'the owner''s rows are written unclaimed, for the route to claim by id (EW2)');
select pg_temp.clock('2027-03-02 08:01');
select is(public.bookings_tick(), '{"lapsed": 0, "completed": 0}'::jsonb, 'the tick after the decision finds nothing to end');
select is((pg_temp.booking(pg_temp.id('vic'))).status, 'confirmed', 'the booking stays confirmed');
select is((select array_agg(e.actor || ':' || e.action order by e.id) from public.booking_events e where e.booking_id = pg_temp.id('vic')),
  array['visitor:created', 'owner:accepted'], 'one status change in the history');
select is((select array_agg(n.kind || ':' || coalesce(n.snapshot ->> 'message', '')) from public.booking_notifications n
    where n.booking_id = pg_temp.id('vic') and n.kind in ('confirmation', 'declined')),
  array['confirmation:Bis Mittwoch!'], 'and one e-mail for the visitor: the confirmation with the owner''s words');
select is((select array_agg(n.kind || ':' || n.state order by n.kind) from public.booking_notifications n
    where n.booking_id = pg_temp.id('vic') and n.kind in ('request_received', 'owner_request')),
  array['owner_request:superseded', 'request_received:superseded'], 'the request mails still queued are superseded');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('vic') and n.kind = 'reminder'),
  1, 'an accepted request gets its reminder (EW12)');
-- Declining writes the decline with the owner's words.
select pg_temp.clock('2027-03-01 08:00');
select pg_temp.keep('rex', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-05 10:00'),
  'rex@example.org', 'ip-rex', '{"address": "Torstraße 8, 10119 Berlin"}'));
set local role service_role;
select pg_temp.keep('rex-no', public.booking_owner_decide(pg_temp.uid('chili'), pg_temp.id('rex'), false, 'Leider ausgebucht.'));
reset role;
select is(pg_temp.answer('rex-no') ->> 'status', 'declined', 'a declined request');
select is((select n.snapshot ->> 'reason' || ':' || (n.snapshot ->> 'message') from public.booking_notifications n
    where n.booking_id = pg_temp.id('rex') and n.kind = 'declined'), 'owner:Leider ausgebucht.', 'gets the decline with the owner''s words');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('rex') and n.kind = 'reminder'),
  0, 'and no reminder');

-- EG22: every check after the lock reads clock_timestamp() through booking_clock(), never the transaction's now().
select ok((select prosrc ~ 'clock_timestamp\(\)' and prosrc !~ 'now\(\)' from pg_temp.original_clock),
  'booking_clock() is clock_timestamp(), not now()');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and 'lock_timeout=3s' = any (p.proconfig) and p.proname <> 'booking_withdraw'
      and strpos(p.prosrc, 'booking_clock()') > 0
      and strpos(p.prosrc, 'booking_clock()') < coalesce(nullif(strpos(p.prosrc, 'booking_settings_lock('), 0),
        nullif(strpos(p.prosrc, 'public.booking_settings x where x.profile_id = account for update'), 0))),
  null, 'every function that takes the account''s lock reads the clock only after it (booking_withdraw apart: a declaration has arrived before it waits, § 356a (4) BGB)');
select is(
  (select count(*)::int from pg_proc p
    where p.pronamespace = 'public'::regnamespace and 'lock_timeout=3s' = any (p.proconfig)
      and strpos(p.prosrc, 'booking_clock()') > 0),
  30, 'the 30 of them that judge by the time (booking_notification_start of the B5 review is the 23rd; slice 7 adds booking_calendar_add, booking_calendar_remove and booking_feed_rotate, B8 admin_booking_resend and admin_booking_cancel, booking_ready booking_link_resend, and booking_withdraw)');

-- ── A hold and its code (EG8, ADR §8) ───────────────────────────────────────────────────────
/** A code that is surely not the hold's. */
create function pg_temp.wrong_code(booking_id uuid) returns text
language sql stable as $$
  select case when pg_temp.code_of(booking_id) = '000000' then '000001' else '000000' end;
$$;
select pg_temp.keep('hal', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-04 15:00'),
  'hal@example.org', 'ip-hal', '{"escalate": true}'));
select is(pg_temp.answer('hal') ->> 'status', 'pending_code', 'an escalated booking is a hold that waits for its code');
select is((pg_temp.answer('hal') ->> 'expires_at')::timestamptz, pg_temp.berlin('2027-03-01 08:10'), 'for 10 minutes');
select is((select array_agg(n.kind || ':' || n.nth || ':' || (n.claim = (pg_temp.answer('hal') ->> 'claim')::uuid)) from public.booking_notifications n
    where n.booking_id = pg_temp.id('hal')), array['code:0:true'], 'its first send is the code, already claimed');
select matches(pg_temp.code_of(pg_temp.id('hal')), '^[0-9]{6}$', 'six digits, carried only by the code row''s snapshot');
select is((pg_temp.booking(pg_temp.id('hal'))).hold_code_hash, public.booking_code_hash(pg_temp.id('hal'), pg_temp.code_of(pg_temp.id('hal'))),
  'the booking keeps only its hash');
select is(public.booking_code(pg_temp.id('hal'), 'confirm', pg_temp.wrong_code(pg_temp.id('hal'))) ->> 'tries_left', '4',
  'a wrong code leaves four tries');
select is(public.booking_code(pg_temp.id('hal'), 'resend') ->> 'ok', 'true', 'a new code is sent');
select is(public.booking_code(pg_temp.id('hal'), 'confirm', pg_temp.wrong_code(pg_temp.id('hal'))) ->> 'tries_left', '3',
  'the tries are kept across sends');
select is(public.booking_code(pg_temp.id('hal'), 'resend') ->> 'ok', 'true', 'a second resend');
select is(public.booking_code(pg_temp.id('hal'), 'resend') ->> 'ok', 'true', 'a third resend');
select is(pg_temp.error_of(format($$ select public.booking_code(%L, 'resend') $$, pg_temp.id('hal'))),
  'P0001 linkyo:limit code_sends', 'a fourth resend is refused');
select is((select array_agg(n.nth::text || ':' || n.state order by n.nth) from public.booking_notifications n
    where n.booking_id = pg_temp.id('hal') and n.kind = 'code'),
  array['0:superseded', '1:superseded', '2:superseded', '3:queued'], 'four code rows, one per send: no duplicate key (EW1)');
select is(public.booking_code(pg_temp.id('hal'), 'extend') ->> 'expires_at', to_jsonb(pg_temp.berlin('2027-03-01 08:20')) #>> '{}',
  '"Mehr Zeit" adds 10 minutes');
select is((select n.expires_at from public.booking_notifications n where n.booking_id = pg_temp.id('hal') and n.kind = 'code' and n.state = 'queued'),
  pg_temp.berlin('2027-03-01 08:20'), 'and the code row lives as long');
select is(pg_temp.error_of(format($$ select public.booking_code(%L, 'extend') $$, pg_temp.id('hal'))),
  'P0001 linkyo:limit extend', 'once');
select pg_temp.keep('hal-ok', public.booking_code(pg_temp.id('hal'), 'confirm', pg_temp.code_of(pg_temp.id('hal'))));
select is(pg_temp.answer('hal-ok') ->> 'status', 'confirmed', 'the right code confirms the hold under automatic approval');
select is((select array_agg(x ->> 'kind' order by x ->> 'kind') from jsonb_array_elements(pg_temp.answer('hal-ok') -> 'notifications') x),
  array['confirmation', 'owner_new'], 'with the confirmation and the owner''s mail, claimed');
select is((pg_temp.booking(pg_temp.id('hal'))).hold_code_hash, null, 'the code''s hash is gone');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('hal') and n.kind = 'reminder'),
  1, 'and the reminder is written');
select is((select count(*)::int from public.booking_events e where e.booking_id = pg_temp.id('hal') and e.action = 'code_confirmed'),
  1, 'the history says the code was confirmed');
select is(public.booking_code(pg_temp.id('hal'), 'confirm', '123456') ->> 'ok', 'true', 'a confirmed booking answers its state to any code');
-- Under manual approval the code makes a request, its expiry computed then.
select pg_temp.keep('hmr', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-04 17:00'),
  'hmr@example.org', 'ip-hmr', '{"escalate": true, "address": "Torstraße 9, 10119 Berlin"}'));
select pg_temp.clock('2027-03-01 08:05');
select pg_temp.keep('hmr-ok', public.booking_code(pg_temp.id('hmr'), 'confirm', pg_temp.code_of(pg_temp.id('hmr'))));
select is(pg_temp.answer('hmr-ok') ->> 'status', 'requested', 'under manual approval the code makes a request');
select is((pg_temp.answer('hmr-ok') ->> 'expires_at')::timestamptz, pg_temp.berlin('2027-03-02 08:05'), 'expiring 24 hours after the code');
select is((select array_agg(x ->> 'kind' order by x ->> 'kind') from jsonb_array_elements(pg_temp.answer('hmr-ok') -> 'notifications') x),
  array['owner_request', 'request_received'], 'with the request mails');
-- "Andere E-Mail-Adresse": the visitor releases the hold.
select pg_temp.clock('2027-03-01 08:00');
select pg_temp.keep('rel', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-04 11:00'),
  'twin@example.org', 'ip-rel', '{"escalate": true}'));
select is(public.booking_code(pg_temp.id('rel'), 'release') ->> 'status', 'expired', 'a released hold ends at once');
select is((select n.state from public.booking_notifications n where n.booking_id = pg_temp.id('rel')), 'superseded', 'with its code row');
-- Under 15 minutes before the start the request cannot be made: the hold expires with the answer notice.
update public.booking_settings set min_notice_minutes = 0 where profile_id = pg_temp.uid('chili');
select pg_temp.clock('2027-03-01 15:50');
select pg_temp.keep('hnt', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 90), pg_temp.berlin('2027-03-01 16:30'),
  'twin@example.org', 'ip-hnt', '{"escalate": true, "address": "Torstraße 10, 10119 Berlin"}'));
select pg_temp.keep('hnt-ok', public.booking_code(pg_temp.id('hnt'), 'confirm', pg_temp.code_of(pg_temp.id('hnt'))));
select is(pg_temp.answer('hnt-ok') ->> 'status', 'expired', 'a manual hold confirmed 40 minutes before a visit expires');
select is(pg_temp.answer('hnt-ok') ->> 'answer', 'notice', 'with the answer notice');
update public.booking_settings set min_notice_minutes = 120 where profile_id = pg_temp.uid('chili');
select pg_temp.clock('2027-03-01 08:00');

-- ── Limits (EG11, EW10, ADR §10) ────────────────────────────────────────────────────────────
-- Per IP key and account: five bookings a day, then a code. The route keys an IPv6 address by its /64
-- (features/bookings/server/keys.ts), so five addresses of one /64 arrive here as one key.
select set_config('test.net_a', pg_temp.hex('2001:db8:0:1::/64'), true);
select pg_temp.keep('flood-' || h, pg_temp.book('mira-b2', pg_temp.opt('mira', 'Termin', 60),
    pg_temp.berlin('2027-03-03 ' || lpad(h::text, 2, '0') || ':00'), 'flood' || h || '@example.org', current_setting('test.net_a')))
  from generate_series(8, 12) h;
select is((select array_agg(distinct a.answer ->> 'status') from pg_temp.answers a where a.name like 'flood-%'),
  array['confirmed'], 'five bookings from one network in a day are confirmed');
select pg_temp.keep('flood-13', pg_temp.book('mira-b2', pg_temp.opt('mira', 'Termin', 60), pg_temp.berlin('2027-03-03 13:00'),
  'flood13@example.org', current_setting('test.net_a')));
select is(pg_temp.answer('flood-13') ->> 'status', 'pending_code', 'the sixth from the same /64 needs a code (EW10)');
select pg_temp.keep('net-b', pg_temp.book('mira-b2', pg_temp.opt('mira', 'Termin', 60), pg_temp.berlin('2027-03-03 14:00'),
  'netb@example.org', pg_temp.hex('2001:db8:0:2::/64')));
select is(pg_temp.answer('net-b') ->> 'status', 'confirmed', 'the next /64 is another key');
-- Per IP key across accounts: 15 a day.
insert into public.booking_limits (key, profile_id, scope, at)
  select 'ip-global', pg_temp.uid('luis'), 'booking_ip', public.booking_clock() from generate_series(1, 15);
select pg_temp.keep('global-ip', pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-04 07:00'),
  'globalip@example.org', 'ip-global'));
select is(pg_temp.answer('global-ip') ->> 'status', 'pending_code', 'a network with 15 bookings elsewhere today needs a code');
-- Per address and account: three upcoming, then a code.
select pg_temp.keep('ema-' || h, pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60),
    pg_temp.berlin('2027-03-04 ' || lpad(h::text, 2, '0') || ':00'), 'ema@example.org', 'ip-ema-' || h))
  from generate_series(8, 10) h;
select pg_temp.keep('ema-11', pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-04 11:00'),
  'ema@example.org', 'ip-ema-11'));
select is(pg_temp.answer('ema-11') ->> 'status', 'pending_code', 'a fourth upcoming booking of one address needs a code');
-- Per account: 100 bookings a day, then a code for everyone.
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label,
    starts_at, ends_at, status, source, idempotency_key, request_hash, created_at, cancelled_at)
  select 'LY-1' || lpad(i::text, 5, '0'), pg_temp.uid('luis'), 'Termin', 60, 'free', 'EUR', 'studio', 'Studio',
    pg_temp.berlin('2027-03-10 10:00'), pg_temp.berlin('2027-03-10 11:00'), 'cancelled_visitor', 'visitor', gen_random_uuid(),
    repeat('1', 64), public.booking_clock(), public.booking_clock()
  from generate_series(1, 100) i;
select pg_temp.keep('busy-day', pg_temp.book('luis-b2', pg_temp.opt('luis', 'Termin', 60), pg_temp.berlin('2027-03-04 10:00'),
  'busyday@example.org', 'ip-busy'));
select is(pg_temp.answer('busy-day') ->> 'status', 'pending_code', 'after 100 bookings in a day an account asks every visitor for a code');
-- Open holds: three per IP key and account, five per account; an unescalated booking is still confirmed.
select pg_temp.keep('hold-' || h, pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60),
    pg_temp.berlin('2027-03-05 ' || lpad(h::text, 2, '0') || ':00'), 'hold' || h || '@example.org', 'ip-holds', '{"escalate": true}'))
  from generate_series(8, 10) h;
select is((select count(*)::int from public.bookings b where b.profile_id = pg_temp.uid('nova') and b.status = 'pending_code'),
  5, 'Nova has five open holds');
select is(pg_temp.error_of($$ select pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-05 11:00'),
    'hold11@example.org', 'ip-holds', '{"escalate": true}') $$),
  'P0001 linkyo:limit ip_holds', 'a fourth open hold from one network is refused');
select is(pg_temp.error_of($$ select pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-05 12:00'),
    'hold12@example.org', 'ip-six', '{"escalate": true}') $$),
  'P0001 linkyo:limit account_holds', 'a sixth open hold of the account is refused (429)');
select pg_temp.keep('calm', pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-05 13:00'),
  'calm@example.org', 'ip-calm'));
select is(pg_temp.answer('calm') ->> 'status', 'confirmed', 'an unescalated booking is still confirmed');
-- The global cap per address: 10 bookings a day across all accounts, then refused.
insert into public.booking_limits (key, profile_id, scope, at)
  select pg_temp.hex('global:capped@example.org'), pg_temp.uid('luis'), 'booking_email', public.booking_clock() from generate_series(1, 10);
select is(pg_temp.error_of($$ select pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-05 14:00'),
    'capped@example.org', 'ip-capped') $$),
  'P0001 linkyo:limit email', 'the eleventh booking of one address in a day is refused');

-- ── The owner's entries: e-mail caps (EG9), warnings and override (ADR §5) ──────────────────
/** The owner's "Buchung eintragen" (the route, for the option's account), with a fresh key. */
create function pg_temp.owner_add(option_id uuid, starts timestamptz, email text default null, extra jsonb default '{}'::jsonb)
returns jsonb
language sql as $$
  select public.booking_owner_add((select so.profile_id from public.booking_service_options so where so.id = option_id),
    jsonb_build_object('option_id', option_id, 'starts_at', starts, 'name', 'Telefon Kundin',
    'idempotency_key', gen_random_uuid(), 'locale', 'de')
    || case when email is null then '{}'::jsonb else jsonb_build_object('email', email,
      'email_hmac', pg_temp.hex('account:' || email), 'global_hmac', pg_temp.hex('global:' || email)) end
    || extra);
$$;
-- The account is made at the real now(): without a date of its own it would count as new, with 5 e-mails a day, once that
-- comes within 7 days of the fixed clock.
update public.profiles set created_at = public.booking_clock() - interval '30 days' where id = pg_temp.uid('chili');
insert into public.booking_limits (key, profile_id, scope, at)
  select pg_temp.uid('chili')::text, pg_temp.uid('chili'), 'owner_email', public.booking_clock() from generate_series(1, 19);
set local role service_role;
select pg_temp.keep('own-20', pg_temp.owner_add(pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-06 10:00'), 'own20@example.org'));
select pg_temp.keep('own-21', pg_temp.owner_add(pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-06 11:00'), 'own21@example.org'));
reset role;
select is(pg_temp.answer('own-20') ->> 'mailed', 'true', 'the 20th owner-added e-mail of the day goes out');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('own-20') and n.kind = 'confirmation' and n.claim is null),
  1, 'as an unclaimed confirmation (EW2)');
select is(pg_temp.answer('own-21') ->> 'saved', 'true', 'the 21st entry is saved');
select is(pg_temp.answer('own-21') ->> 'mailed', 'false', 'without an e-mail (EG9)');
select is(pg_temp.rows_of(pg_temp.id('own-21')), 0, 'no row at all, not even a reminder');
update public.profiles set created_at = public.booking_clock() - interval '2 days' where id = pg_temp.uid('nova');
insert into public.booking_limits (key, profile_id, scope, at)
  select pg_temp.uid('nova')::text, pg_temp.uid('nova'), 'owner_email', public.booking_clock() from generate_series(1, 4);
set local role service_role;
select pg_temp.keep('new-5', pg_temp.owner_add(pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-06 10:00'), 'new5@example.org'));
select pg_temp.keep('new-6', pg_temp.owner_add(pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-06 11:00'), 'new6@example.org'));
reset role;
select is(pg_temp.answer('new-5') ->> 'mailed', 'true', 'an account two days old mails its fifth entry of the day');
select is(pg_temp.answer('new-6') ->> 'mailed', 'false', 'but not the sixth (5 for accounts younger than 7 days)');
-- 30 minutes ahead and before the hours: warnings first, then saved with override and flagged; overlap stays hard.
set local role service_role;
select set_config('test.walk_in', gen_random_uuid()::text, true);
select pg_temp.keep('walk-in', public.booking_owner_add(pg_temp.uid('chili'), jsonb_build_object('option_id', pg_temp.opt('chili', 'Massage', 60),
  'starts_at', pg_temp.berlin('2027-03-01 08:30'), 'name', 'Laufkundschaft', 'idempotency_key', current_setting('test.walk_in'))));
select pg_temp.keep('walk-in-ok', public.booking_owner_add(pg_temp.uid('chili'), jsonb_build_object('option_id', pg_temp.opt('chili', 'Massage', 60),
  'starts_at', pg_temp.berlin('2027-03-01 08:30'), 'name', 'Laufkundschaft', 'idempotency_key', current_setting('test.walk_in'),
  'override', true)));
select is(pg_temp.error_of($$ select pg_temp.owner_add(pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-02 10:30')) $$),
  'P0001 linkyo:taken', 'an owner entry over another booking is taken');
select is(pg_temp.error_of($$ select pg_temp.owner_add(pg_temp.opt('chili', 'Sportmassage', 45), pg_temp.berlin('2027-03-02 11:00'),
    null, '{"override": true}') $$),
  'P0001 linkyo:taken', 'and the buffers stay hard, override or not');
reset role;
select is(pg_temp.answer('walk-in'), '{"saved": false, "warnings": ["notice", "hours"]}'::jsonb,
  'an entry 30 minutes ahead before the hours answers its warnings and writes nothing');
select is((select count(*)::int from public.bookings where idempotency_key = current_setting('test.walk_in')::uuid
    and (pg_temp.answer('walk-in-ok') ->> 'saved')::boolean), 1, 'sent again with override it is saved');
select is((pg_temp.booking(pg_temp.id('walk-in-ok'))).flagged, true, 'flagged as outside the hours');
select is((pg_temp.booking(pg_temp.id('walk-in-ok'))).source || ':' || (pg_temp.booking(pg_temp.id('walk-in-ok'))).status,
  'owner:confirmed', 'an owner entry, confirmed');

-- ── Moves (EG2, EG3; ADR §5 "Moves") ───────────────────────────────────────────────────────
select pg_temp.keep('mo', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-04 09:00'),
  'mo@example.org', 'ip-mo'));
set local role service_role;
select pg_temp.keep('mo-owner-' || n, public.booking_owner_move(pg_temp.uid('chili'), pg_temp.id('mo'), pg_temp.berlin('2027-03-04 ' || t), null, gen_random_uuid()))
  from (values (1, '10:00'), (2, '12:00'), (3, '09:00')) as m (n, t);
select pg_temp.keep('mo-late', public.booking_owner_move(pg_temp.uid('chili'), pg_temp.id('mo'), pg_temp.berlin('2027-03-04 21:00'), null, gen_random_uuid()));
select is(pg_temp.error_of(format($$ select public.booking_owner_move(%L, %L, pg_temp.berlin('2027-03-04 15:00'), null, gen_random_uuid(), true) $$,
    pg_temp.uid('chili'), pg_temp.id('mo'))), 'P0001 linkyo:taken', 'the owner cannot move it onto another booking, even with override');
reset role;
select is((pg_temp.booking(pg_temp.id('mo'))).sequence, 3, 'three owner moves raise the sequence three times');
select is((pg_temp.booking(pg_temp.id('mo'))).reschedules::int, 0, 'and leave the visitor''s moves untouched');
select is((public.booking_for_manage(pg_temp.id('mo'), 1::smallint) ->> 'reschedule_max')::int
    - (public.booking_for_manage(pg_temp.id('mo'), 1::smallint) ->> 'reschedules')::int, 3, 'the visitor still has all three');
select is(pg_temp.answer('mo-late'), '{"saved": false, "warnings": ["hours"]}'::jsonb, 'an owner move after the hours answers a warning');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('mo') and n.kind = 'updated' and n.claim is null),
  3, 'each owner move writes the visitor''s update unclaimed');
-- The visitor moves 15 minutes onto the booking's own time; a retry with the same key moves once.
select set_config('test.move_key', gen_random_uuid()::text, true);
select pg_temp.keep('mo-v1', public.booking_visitor_reschedule(pg_temp.id('mo'), 1::smallint, pg_temp.berlin('2027-03-04 09:15'), null,
  current_setting('test.move_key')::uuid, pg_temp.hex('move-1')));
select is((pg_temp.booking(pg_temp.id('mo'))).starts_at, pg_temp.berlin('2027-03-04 09:15'),
  'a 15-minute move onto its own time is allowed (EG3)');
select pg_temp.keep('mo-v1-again', public.booking_visitor_reschedule(pg_temp.id('mo'), 1::smallint, pg_temp.berlin('2027-03-04 09:15'), null,
  current_setting('test.move_key')::uuid, pg_temp.hex('move-1')));
select is(pg_temp.answer('mo-v1-again') - 'claim' - 'notifications', pg_temp.answer('mo-v1') - 'claim' - 'notifications',
  'a retry with the same key answers the first result (EG2)');
select is((pg_temp.booking(pg_temp.id('mo'))).reschedules::int, 1, 'and moved once');
select is((select count(*)::int from public.booking_events e where e.booking_id = pg_temp.id('mo') and e.actor = 'visitor' and e.action = 'moved'),
  1, 'one move in the history');
select is(pg_temp.error_of(format($$ select public.booking_visitor_reschedule(%L, 1::smallint, pg_temp.berlin('2027-03-04 10:00'), null, %L, pg_temp.hex('move-2')) $$,
    pg_temp.id('mo'), current_setting('test.move_key'))), 'P0001 linkyo:key_reuse', 'the same key with another time is key_reuse');
select set_config('test.rows_before', pg_temp.rows_of(pg_temp.id('mo'))::text, true);
select pg_temp.keep('mo-same', public.booking_visitor_reschedule(pg_temp.id('mo'), 1::smallint, pg_temp.berlin('2027-03-04 09:15'), null,
  gen_random_uuid(), pg_temp.hex('move-same')));
select is(((pg_temp.booking(pg_temp.id('mo'))).sequence, (pg_temp.booking(pg_temp.id('mo'))).reschedules::int, pg_temp.rows_of(pg_temp.id('mo'))),
  (4, 1, current_setting('test.rows_before')::int), 'a move to the same time is a no-op: no sequence, no count, no e-mail');
-- reschedule_max 2: the visitor's third move is refused.
update public.booking_settings set reschedule_max = 2 where profile_id = pg_temp.uid('chili');
select pg_temp.keep('mo-v2', public.booking_visitor_reschedule(pg_temp.id('mo'), 1::smallint, pg_temp.berlin('2027-03-04 09:30'), null,
  gen_random_uuid(), pg_temp.hex('move-3')));
select is((pg_temp.booking(pg_temp.id('mo'))).reschedules::int, 2, 'a second visitor move');
select is(pg_temp.error_of(format($$ select public.booking_visitor_reschedule(%L, 1::smallint, pg_temp.berlin('2027-03-04 09:45'), null,
    gen_random_uuid(), pg_temp.hex('move-4')) $$, pg_temp.id('mo'))), 'P0001 linkyo:moves', 'the visitor''s third move is refused');
update public.booking_settings set reschedule_max = 3 where profile_id = pg_temp.uid('chili');
-- The visitor keeps the option, and a move meets the gate as a new booking does (review 2).
select is(pg_temp.error_of(format($$ select public.booking_visitor_reschedule(%L, 1::smallint, pg_temp.berlin('2027-03-04 11:00'), %L,
    gen_random_uuid(), pg_temp.hex('move-other')) $$, pg_temp.id('mo'), pg_temp.opt('chili', 'Massage', 120))),
  'P0001 linkyo:option', 'a visitor''s move onto another option of the service is refused');
select is(pg_temp.error_of(format($$ select public.booking_visitor_reschedule(%L, 1::smallint, pg_temp.berlin('2027-03-04 11:00'), %L,
    gen_random_uuid(), pg_temp.hex('move-visit')) $$, pg_temp.id('mo'), pg_temp.opt('chili', 'Massage', 90))),
  'P0001 linkyo:option', 'so a confirmed booking never slips onto an option that asks for approval');
update public.booking_settings set enabled = false where profile_id = pg_temp.uid('chili');
select is(pg_temp.error_of(format($$ select public.booking_visitor_reschedule(%L, 1::smallint, pg_temp.berlin('2027-03-04 11:00'), null,
    gen_random_uuid(), pg_temp.hex('move-off')) $$, pg_temp.id('mo'))),
  'P0001 linkyo:unavailable', 'no visitor move while bookings are switched off');
update public.booking_settings set enabled = true where profile_id = pg_temp.uid('chili');
update public.sites set page = jsonb_set(page, '{profile,visibility,paused}', 'true') where profile_id = pg_temp.uid('chili');
select is(pg_temp.error_of(format($$ select public.booking_visitor_reschedule(%L, 1::smallint, pg_temp.berlin('2027-03-04 11:00'), null,
    gen_random_uuid(), pg_temp.hex('move-paused')) $$, pg_temp.id('mo'))),
  'P0001 linkyo:unavailable', 'nor while the page is paused');
update public.sites set page = jsonb_set(page, '{profile,visibility,paused}', 'false') where profile_id = pg_temp.uid('chili');
select is(((pg_temp.booking(pg_temp.id('mo'))).starts_at, (pg_temp.booking(pg_temp.id('mo'))).reschedules::int),
  (pg_temp.berlin('2027-03-04 09:30'), 2), 'the refused moves changed nothing');
select is((select array_agg(n.kind || ':' || n.sequence order by n.sequence, n.kind) from public.booking_notifications n
    where n.booking_id = pg_temp.id('mo') and n.state = 'queued' and n.kind <> 'reminder'),
  array['owner_changed:5', 'updated:5'], 'only the newest move''s mails are still queued');
select is((select array_agg(n.sequence || ':' || n.nth || ':' || n.due_at order by n.nth) from public.booking_notifications n
    where n.booking_id = pg_temp.id('mo') and n.state = 'queued' and n.kind = 'reminder'),
  array['5:0:' || pg_temp.berlin('2027-03-03 09:30')], 'and one reminder for the new time');

-- ── The outbox (EW1, EW12, EW2; ADR §12) ────────────────────────────────────────────────────
-- Two reminders, a day and an hour ahead: nth 0 and 1 under the key (booking_id, kind, recipient, sequence, nth).
select set_config('test.revision', (select s.revision::text from public.booking_settings s where s.profile_id = pg_temp.uid('chili')), true);
set local role authenticated;
select pg_temp.act_as('chili');
select lives_ok(format($$ select public.booking_settings_save('{"reminder_minutes": [1440, 60]}', %s) $$, current_setting('test.revision')),
  'two reminders can be set');
reset role;
select pg_temp.keep('two', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-05 11:00')));
select is((select array_agg(n.nth || ':' || n.due_at order by n.nth) from public.booking_notifications n
    where n.booking_id = pg_temp.id('two') and n.kind = 'reminder'),
  array['0:' || pg_temp.berlin('2027-03-04 11:00'), '1:' || pg_temp.berlin('2027-03-05 10:00')],
  'a booking gets both reminders: nth 0 a day ahead, nth 1 an hour ahead');
select public.booking_reminders(pg_temp.booking(pg_temp.id('two')), public.booking_clock()) from generate_series(1, 2);
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('two') and n.kind = 'reminder'),
  2, 'written twice more, they are reset in place: no duplicate (EW1)');
-- "Falsche Adresse? Korrigieren": the first send is reset and claimed again, never a second row.
select pg_temp.keep('cor', pg_temp.book('chili-b2', pg_temp.opt('chili', 'Massage', 60), pg_temp.berlin('2027-03-05 15:00'),
  'typo@example.og', 'ip-cor'));
select set_config('test.cor_row', (select n.id::text from public.booking_notifications n
  where n.booking_id = pg_temp.id('cor') and n.kind = 'confirmation'), true);
select pg_temp.keep('cor-fix', public.booking_email_correct(pg_temp.id('cor'), 1::smallint, 'Right@Example.org',
  pg_temp.hex('account:right@example.org'), pg_temp.hex('global:right@example.org')));
select is((select array_agg(n.id::text) from public.booking_notifications n where n.booking_id = pg_temp.id('cor') and n.kind = 'confirmation'),
  array[current_setting('test.cor_row')], 'a correction resets the confirmation row: one row, no 23505 (EW1)');
select is((select (n.snapshot #>> '{visitor,email}') || ' ' || (n.claim = (pg_temp.answer('cor-fix') ->> 'claim')::uuid)
    from public.booking_notifications n where n.id = current_setting('test.cor_row')::uuid),
  'right@example.org true', 'with the new address, claimed again for the route');
select is((pg_temp.booking(pg_temp.id('cor'))).token_version::int, 2, 'the token version rises');
select is(public.booking_for_manage(pg_temp.id('cor'), 1::smallint), null, 'so the old link is dead');
select is(pg_temp.error_of(format($$ select public.booking_email_correct(%L, 2::smallint, 'third@example.org',
    pg_temp.hex('account:third@example.org'), pg_temp.hex('global:third@example.org')) $$, pg_temp.id('cor'))),
  'P0001 linkyo:once', 'a second correction is refused');
select is((select array_agg(distinct n.snapshot #>> '{visitor,email}') from public.booking_notifications n
    where n.booking_id = pg_temp.id('cor') and n.kind = 'reminder' and n.state = 'queued'),
  array['right@example.org'], 'the queued reminders follow the new address');
select pg_temp.clock('2027-03-01 08:16');
select is(pg_temp.error_of(format($$ select public.booking_email_correct(%L, 1::smallint, 'late@example.org',
    pg_temp.hex('account:late@example.org'), pg_temp.hex('global:late@example.org')) $$, pg_temp.id('two'))),
  'P0001 linkyo:too_late', 'after 15 minutes the address cannot be corrected');
select pg_temp.clock('2027-03-01 08:00');
-- "Link erneut senden": three a day per address and account, each a row without a booking; two calls that count the
-- same admission (a race, played here by taking the newest counter row away) share its dedupe_key.
select is(public.booking_link_resend('chili-b2', pg_temp.hex('account:typo@example.og')), '{"sent": false}'::jsonb,
  'the corrected-away address lists nothing');
select pg_temp.keep('resend-' || i, public.booking_link_resend('chili-b2', pg_temp.hex('account:right@example.org')))
  from generate_series(1, 3) i;
select is((select array_agg(a.answer ->> 'sent' order by a.name) from pg_temp.answers a where a.name like 'resend-%'),
  array['true', 'true', 'true'], 'three link e-mails of a day go out');
select is(public.booking_link_resend('chili-b2', pg_temp.hex('account:right@example.org')), '{"sent": false}'::jsonb,
  'the fourth does not');
select is((select array_agg(n.nth order by n.nth) from public.booking_notifications n
    where n.kind = 'link_resend' and n.booking_id is null and n.profile_id = pg_temp.uid('chili')),
  array[1, 2, 3]::smallint[], 'three rows without a booking (EW12)');
delete from public.booking_limits l where l.id = (select max(x.id) from public.booking_limits x
  where x.scope = 'link_resend' and x.key = pg_temp.hex('account:right@example.org'));
select is(public.booking_link_resend('chili-b2', pg_temp.hex('account:right@example.org')), '{"sent": false}'::jsonb,
  'the same admission again sends nothing');
select is((select count(*)::int from public.booking_notifications n where n.kind = 'link_resend' and n.profile_id = pg_temp.uid('chili')),
  3, 'its dedupe_key is taken: no row');
insert into public.booking_limits (key, profile_id, scope, at)
  select 'ip-resend', pg_temp.uid('chili'), 'link_resend_ip', public.booking_clock() from generate_series(1, 10);
select is(public.booking_link_resend('chili-b2', pg_temp.hex('account:anna@example.org'), 'ip-resend'), '{"sent": false}'::jsonb,
  'ten requests from one IP key in an hour, then none');
select is(public.booking_link_resend('chili-b2', pg_temp.hex('account:anna@example.org'), 'ip-other') ->> 'sent', 'true',
  'another IP key still gets one');
select is((select count(*)::int from public.booking_notifications n join public.bookings b on b.id = n.booking_id
    where n.kind = 'reminder' and n.state = 'queued' and b.status <> 'confirmed'), 0,
  'queued reminders exist only for confirmed bookings (EW12)');
select is((select count(*)::int from public.booking_notifications n join public.bookings b on b.id = n.booking_id
    where n.state = 'queued' and n.expires_at <> case
      when n.kind = 'code' then b.expires_at
      when n.kind = 'reminder' then b.starts_at - interval '15 minutes'
      when n.kind in ('cancelled', 'declined', 'owner_cancelled') then b.ends_at
      else b.starts_at end), 0,
  'each queued row expires by its kind: a code with its hold, a reminder 15 minutes before, a decline at the end, the rest at the start');
-- First sends (EW2): a visitor's rows come claimed, so nobody else takes them while the lease runs; an owner's come
-- unclaimed, for the route's claim by id; an owner's call that never reached the route is the job's.
select pg_temp.clock('2027-03-01 08:01');
select is((select count(*)::int from public.booking_notifications_claim_ids(array(
    select n.id from public.booking_notifications n where n.booking_id = pg_temp.id('anna') and n.kind = 'confirmation'), 60)),
  0, 'a visitor''s first send is leased: claiming it by id takes nothing');
select is((select count(*)::int from public.booking_notifications_claim_ids(array(
    select n.id from public.booking_notifications n where n.booking_id = pg_temp.id('own-20') and n.kind = 'confirmation'), 60)),
  1, 'an owner entry''s confirmation is claimed by id');
select is((select count(*)::int from public.booking_notifications_claim_ids(array(
    select n.id from public.booking_notifications n where n.booking_id = pg_temp.id('own-20') and n.kind = 'confirmation'), 60)),
  0, 'once');
set local role service_role;
select pg_temp.keep('ida-off', public.booking_owner_cancel(pg_temp.uid('chili'), pg_temp.id('ida'), 'Ich bin leider krank.'));
reset role;
select is((pg_temp.answer('ida-off') ->> 'mailed') || ' ' || coalesce(pg_temp.answer('ida-off') ->> 'claim', 'unclaimed'),
  'true unclaimed', 'the owner cancels: the visitor''s cancellation is written unclaimed');
create temporary table claimed as select * from public.booking_notifications_claim(100, 60, true);
select is((select array_agg(c.kind || ':' || (c.snapshot ->> 'message')) from pg_temp.claimed c where c.booking_id = pg_temp.id('ida')),
  array['cancelled:Ich bin leider krank.'], 'the job picks it up when the route never claimed it');
select is((select count(*)::int from pg_temp.claimed c where c.booking_id in (pg_temp.id('anna'), pg_temp.id('own-20'))), 0,
  'and leaves leased rows alone');
-- Reminders off (the job passes LINKYO_BOOKING_REMINDERS): due reminders are superseded, the rest claimed (EW12).
select pg_temp.clock('2027-03-02 09:00');
create temporary table claimed_off as select * from public.booking_notifications_claim(100, 60, false);
select is((select n.state || ':' || n.last_error from public.booking_notifications n
    where n.booking_id = pg_temp.id('anna') and n.kind = 'reminder'),
  'superseded:reminders_off', 'with reminders off a due reminder is superseded');
select is((select count(*)::int from pg_temp.claimed_off c where c.kind = 'reminder'), 0, 'none is claimed');
select is((select array_agg(c.kind order by c.kind) from pg_temp.claimed_off c where c.booking_id = pg_temp.id('two')),
  array['confirmation', 'owner_new'], 'the rest are');
-- EW19 (B5 test review F7): the flow's status poll reads "queued" ("wird gesendet") while the first send is claimed and
-- "accepted" ("gesendet") only once the transport took it; a bounce reads "failed".
create function pg_temp.mail_of_two() returns text
language sql stable as $$
  select public.booking_status('chili-b2', (pg_temp.booking(pg_temp.id('two'))).idempotency_key) ->> 'mail';
$$;
select is(pg_temp.mail_of_two(), 'queued', 'a claimed first send reads queued');
select is((select public.booking_notification_done(c.id, c.claim, 'sent', 'rv-two') from pg_temp.claimed_off c
    where c.booking_id = pg_temp.id('two') and c.kind = 'confirmation'), 'sent', '(the transport takes it)');
select is(pg_temp.mail_of_two(), 'accepted', 'then accepted');
select public.booking_notification_delivery('rv-two', 'delivered');
select is(pg_temp.mail_of_two(), 'accepted', 'delivered still reads accepted');
update public.booking_notifications set delivery = 'undeliverable' where provider_id = 'rv-two';
select is(pg_temp.mail_of_two(), 'failed', 'a bounce reads failed');
-- B5-R3: right before a reminder goes, booking_notification_start reads the booking again.
create temporary table two_reminder as select * from public.booking_notifications_claim_ids(array(
  select n.id from public.booking_notifications n where n.booking_id = pg_temp.id('two') and n.kind = 'reminder' and n.nth = 1), 60);
select ok(public.booking_notification_start((select r.id from pg_temp.two_reminder r), (select r.claim from pg_temp.two_reminder r),
  'Erinnerung', 15), 'a confirmed booking''s reminder may go');
update public.bookings set sequence = sequence + 1 where id = pg_temp.id('two');
select ok(not public.booking_notification_start((select r.id from pg_temp.two_reminder r), (select r.claim from pg_temp.two_reminder r),
  'Erinnerung', 15), 'not once the booking moved on between the claim and the send');
update public.bookings set sequence = sequence - 1 where id = pg_temp.id('two');
select public.booking_notification_done(r.id, r.claim, 'released') from pg_temp.two_reminder r;
-- B5 (20261221110000_booking_scheduler.sql): the code row was written claimed, an attempt no sender closed here, so at
-- its expiry nobody can say it did not go: 'unknown', not 'expired' (MAIL-1b).
select is((select n.state from public.booking_notifications n where n.booking_id = pg_temp.id('flood-13') and n.kind = 'code'),
  'unknown', 'a hold''s code ends with its hold (unknown: its first send was claimed and never closed)');
select is((select count(*)::int from public.booking_notifications n where n.state = 'queued' and n.expires_at <= public.booking_clock()
    and (n.claimed_until is null or n.claimed_until < public.booking_clock())), 0, 'no row past its expiry stays queued');
select pg_temp.clock('2027-03-01 08:00');

-- ── The notification address (EW21): unused until its code is confirmed ─────────────────────
/** The code in the account's newest address mail (its snapshot holds it until it is sent). */
create function pg_temp.notify_code(handle text) returns text
language sql stable as $$
  select n.snapshot ->> 'code' from public.booking_notifications n
  where n.profile_id = pg_temp.uid(handle) and n.kind = 'notify_email_code' and n.state = 'queued' order by n.nth desc limit 1;
$$;
/** The owner part of a fresh snapshot of Chili's booking 'two'. */
create function pg_temp.owner_of_two() returns jsonb
language sql stable as $$
  select public.booking_snapshot(pg_temp.booking(pg_temp.id('two')), 'owner_new', 'owner') -> 'owner';
$$;
set local role service_role;
select pg_temp.keep('notify-1', public.booking_notify_email_start(pg_temp.uid('chili'), ' Termine@Chili.example ',
  pg_temp.hex('global:termine@chili.example')));
set local role authenticated;
select pg_temp.act_as('chili');
select lives_ok(format($$ select public.booking_settings_save('{"reply_to_visible": true}', %s) $$,
  pg_temp.answer('notify-1') ->> 'revision'), 'the reply-to can be switched on');
select is((select s.notify_email::text || ' ' || (s.notify_email_verified_at is null) from public.booking_settings s),
  'termine@chili.example true', 'the address is kept, trimmed and lower-cased, unverified');
reset role;
select is(pg_temp.owner_of_two() ->> 'email', 'chili@example.com',
  'until it is confirmed the owner''s mails go to the account''s own address (EW21)');
select is(pg_temp.owner_of_two() ->> 'replyTo', null, 'and visitors see no reply-to, though it is switched on');
select set_config('test.notify_code', pg_temp.notify_code('chili'), true);
set local role authenticated;
select pg_temp.act_as('chili');
select pg_temp.keep('notify-wrong-' || i, public.booking_notify_email_confirm(
    case when current_setting('test.notify_code') = '000000' then '000001' else '000000' end))
  from generate_series(1, 5) i;
select is((select array_agg((a.answer ->> 'tries_left')::int order by a.name) from pg_temp.answers a where a.name like 'notify-wrong-%'),
  array[4, 3, 2, 1, 0], 'five wrong codes count down');
select is(public.booking_notify_email_confirm(current_setting('test.notify_code')), '{"ok": false, "reason": "tries"}'::jsonb,
  'after them even the right code is refused');
reset role;
set local role service_role;
select lives_ok($$ select public.booking_notify_email_start(pg_temp.uid('chili'), 'termine@chili.example',
  pg_temp.hex('global:termine@chili.example')) $$, 'a second code is sent');
reset role;
select set_config('test.notify_code', pg_temp.notify_code('chili'), true);
set local role authenticated;
select pg_temp.act_as('chili');
select is(public.booking_notify_email_confirm(' ' || current_setting('test.notify_code') || ' ') ->> 'ok', 'true',
  'its code proves the address');
reset role;
select is(pg_temp.owner_of_two() ->> 'email', 'termine@chili.example', 'from then on the owner''s mails go there');
select is(pg_temp.owner_of_two() ->> 'replyTo', 'termine@chili.example', 'and visitors can answer it');
set local role service_role;
select lives_ok($$ select public.booking_notify_email_start(pg_temp.uid('chili'), 'neu@chili.example',
  pg_temp.hex('global:neu@chili.example')) $$, 'a third address mail of the day');
reset role;
select is(pg_temp.owner_of_two() ->> 'email', 'chili@example.com', 'a new address is unverified again');
select set_config('test.notify_code', pg_temp.notify_code('chili'), true);
select pg_temp.clock('2027-03-01 08:11');
set local role authenticated;
select pg_temp.act_as('chili');
select is(public.booking_notify_email_confirm(current_setting('test.notify_code')), '{"ok": false, "reason": "expired"}'::jsonb,
  'a code is good for 10 minutes');
reset role;
set local role service_role;
select is(pg_temp.error_of($$ select public.booking_notify_email_start(pg_temp.uid('chili'), 'neu@chili.example',
    pg_temp.hex('global:neu@chili.example')) $$),
  'P0001 linkyo:limit notify_code', 'and three are sent a day');
reset role;
select is((select array_agg(n.nth order by n.nth) from public.booking_notifications n
    where n.profile_id = pg_temp.uid('chili') and n.kind = 'notify_email_code' and n.booking_id is null),
  array[1, 2, 3]::smallint[], 'each a row of its own without a booking');
select pg_temp.clock('2027-03-01 08:00');

-- ── The visitor cancels and forgets (ADR §9) ────────────────────────────────────────────────
/** The personal fields of a booking that are still set ({} once all are cleared). */
create function pg_temp.personal(booking_id uuid) returns jsonb
language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object('name', b.visitor_name, 'email', b.visitor_email::text, 'phone', b.visitor_phone,
    'address', b.visitor_address, 'note', b.visitor_note, 'reason', b.cancel_reason, 'hmac', b.email_hmac,
    'global', b.email_global_hmac, 'zone', b.visitor_time_zone, 'request', nullif(b.request_hash, repeat('0', 64))))
  from public.bookings b where b.id = booking_id;
$$;
select set_config('test.cancel_key', gen_random_uuid()::text, true);
select pg_temp.keep('ref-1-off', public.booking_visitor_cancel(pg_temp.id('ref-1'), 1::smallint, '  Krank  ',
  current_setting('test.cancel_key')::uuid));
select is((pg_temp.answer('ref-1-off') ->> 'status') || ':' || (pg_temp.answer('ref-1-off') ->> 'sequence'), 'cancelled_visitor:1',
  'the visitor cancels: cancelled_visitor with sequence + 1');
select is((pg_temp.booking(pg_temp.id('ref-1'))).cancel_reason, 'Krank', 'the reason is kept, trimmed');
select is((select n.snapshot ->> 'visitorReason' from public.booking_notifications n
    where n.booking_id = pg_temp.id('ref-1') and n.kind = 'owner_cancelled' and n.state = 'queued'), 'Krank',
  'the creator''s copy carries the visitor''s reason (B5 review F3: the manage page says the creator sees it)');
select is((select n.snapshot ? 'visitorReason' from public.booking_notifications n
    where n.booking_id = pg_temp.id('ref-1') and n.kind = 'cancelled' and n.state = 'queued'), false,
  'the visitor''s own copy does not');
select is((select array_agg(n.kind || ':' || (n.claim = (pg_temp.answer('ref-1-off') ->> 'claim')::uuid) order by n.kind)
    from public.booking_notifications n where n.booking_id = pg_temp.id('ref-1') and n.state = 'queued'),
  array['cancelled:true', 'owner_cancelled:true'], 'both cancellations are written claimed; reminders and the rest superseded');
select pg_temp.keep('ref-1-again', public.booking_visitor_cancel(pg_temp.id('ref-1'), 1::smallint, 'Krank',
  current_setting('test.cancel_key')::uuid));
select is(pg_temp.answer('ref-1-again') - 'claim' - 'notifications', pg_temp.answer('ref-1-off') - 'claim' - 'notifications',
  'a retry with the same key answers the state');
select is(pg_temp.error_of(format($$ select public.booking_visitor_cancel(%L, 1::smallint, null, gen_random_uuid()) $$,
    pg_temp.id('ref-1'))), 'P0001 linkyo:state', 'a new key on a cancelled booking is refused');
select pg_temp.clock('2027-03-01 18:01');
select is(pg_temp.error_of(format($$ select public.booking_visitor_cancel(%L, 1::smallint, null, gen_random_uuid()) $$,
    pg_temp.id('ref-2'))), 'P0001 linkyo:cutoff', 'within cancel_until_minutes (24 hours) of the start the visitor cannot cancel');
select pg_temp.clock('2027-03-01 08:00');
select is(public.booking_visitor_forget(pg_temp.id('ref-1'), 1::smallint), '{"forgotten": true}'::jsonb,
  '"Meine Angaben löschen" on a cancelled booking');
select is(pg_temp.personal(pg_temp.id('ref-1')), '{}'::jsonb,
  'clears name, e-mail, phone, address, note, reason, both HMACs and zone, and zeroes the request hash (review 3)');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('ref-1')), 0,
  'and deletes every e-mail of it, snapshot and proof (20270101100000)');
select is((pg_temp.booking(pg_temp.id('ref-1'))).token_version::int, 2, 'and ends the old links');
select is(pg_temp.error_of(format($$ select public.booking_visitor_forget(%L, 1::smallint) $$, pg_temp.id('ref-1'))),
  'P0001 linkyo:notFound', 'so the old link cannot ask again');
select is(pg_temp.error_of(format($$ select public.booking_visitor_forget(%L, 1::smallint) $$, pg_temp.id('ref-2'))),
  'P0001 linkyo:state', 'a live booking ahead cannot be forgotten');

-- ── The owner forgets a visitor (EG18a, Art. 17) ────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('chili');
select is(public.booking_owner_forget(pg_temp.id('ute')), '{"forgotten": 1}'::jsonb, 'the owner forgets a declined request''s visitor');
select is(pg_temp.error_of(format($$ select public.booking_owner_forget(%L) $$, pg_temp.id('anna'))), 'P0001 linkyo:state',
  'not while the booking is still ahead (cancel it first)');
select is(public.booking_owner_forget(pg_temp.id('rel'), true), '{"forgotten": 2}'::jsonb,
  'with all_of_visitor, every closed booking of the same address');
reset role;
select is(pg_temp.personal(pg_temp.id('ute')), '{}'::jsonb, 'the same fields are cleared');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('ute')), 0, 'and the e-mails deleted');
select is((select array_agg(e.actor || ':' || e.action order by e.id) from public.booking_events e
    where e.booking_id = pg_temp.id('ute') and e.action = 'forgotten'), array['owner:forgotten'], 'the history says who forgot');
select is((select array_agg(distinct pg_temp.personal(b.id)) from public.bookings b where b.id in (pg_temp.id('rel'), pg_temp.id('hnt'))),
  array['{}'::jsonb], 'both bookings of twin@example.org are cleared');

-- ── The purge on a fixed clock (EG18c, EW23; ADR §17) ───────────────────────────────────────
-- Mira's booking of last November carries every personal field the purge knows (the cancellation reason too: set
-- directly, as a visitor's cancelled booking would leave whole after 30 days), and a sent mail that kept its snapshot.
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label,
    place_detail, starts_at, ends_at, status, source, visitor_name, visitor_email, visitor_phone, visitor_address,
    visitor_note, visitor_locale, visitor_time_zone, email_hmac, email_global_hmac, cancel_reason, idempotency_key, request_hash,
    created_at, confirmed_at)
  values
    ('LY-01D000', pg_temp.uid('mira'), 'Termin', 60, 'free', 'EUR', 'visit', 'Hausbesuch', 'Berlin',
      pg_temp.berlin('2026-11-01 10:00'), pg_temp.berlin('2026-11-01 11:00'), 'completed', 'visitor', 'Olga Alt',
      'olga@example.org', '+49 30 1234567', 'Altstraße 1, 10115 Berlin', 'Bitte klingeln', 'de', 'Europe/Berlin',
      pg_temp.hex('account:olga@example.org'), pg_temp.hex('global:olga@example.org'), 'Verlegt', gen_random_uuid(), repeat('2', 64),
      pg_temp.berlin('2026-10-20 09:00'), pg_temp.berlin('2026-10-20 09:00')),
    ('LY-01D001', pg_temp.uid('mira'), 'Termin', 60, 'free', 'EUR', 'studio', 'Studio', null,
      pg_temp.berlin('2027-01-15 10:00'), pg_temp.berlin('2027-01-15 11:00'), 'completed', 'visitor', 'Jana Jung',
      'jana@example.org', null, null, null, 'en', 'Europe/London', pg_temp.hex('account:jana@example.org'),
      pg_temp.hex('global:jana@example.org'), null, gen_random_uuid(), repeat('3', 64), pg_temp.berlin('2027-01-10 09:00'), pg_temp.berlin('2027-01-10 09:00'));
select pg_temp.keep('old', jsonb_build_object('id', (select b.id from public.bookings b where b.reference = 'LY-01D000')));
select pg_temp.keep('recent', jsonb_build_object('id', (select b.id from public.bookings b where b.reference = 'LY-01D001')));
insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at, state,
    snapshot, sent_at, finished_at, created_at)
  select b.id, b.profile_id, 'confirmation', 'visitor', 0, 0, b.created_at, b.starts_at, 'sent',
    public.booking_snapshot(b, 'confirmation', 'visitor'), b.created_at, b.created_at, b.created_at
  from public.bookings b where b.id = pg_temp.id('old');
-- A sent mail of a live booking whose sender left its snapshot behind; two sent link mails, 8 and 6 days old; a counter
-- row 23 hours 59 minutes old when the purge runs.
update public.booking_notifications n set state = 'sent', sent_at = public.booking_clock(), finished_at = public.booking_clock()
  where n.booking_id = pg_temp.id('anna') and n.kind = 'confirmation';
update public.booking_notifications n set state = 'sent', sent_at = pg_temp.berlin('2027-02-22 08:00'),
    finished_at = pg_temp.berlin('2027-02-22 08:00')
  where n.kind = 'link_resend' and n.profile_id = pg_temp.uid('chili') and n.nth = 1 and n.dedupe_key like '%' || pg_temp.hex('account:right@example.org') || '%';
update public.booking_notifications n set state = 'sent', sent_at = pg_temp.berlin('2027-02-24 08:00'),
    finished_at = pg_temp.berlin('2027-02-24 08:00')
  where n.kind = 'link_resend' and n.profile_id = pg_temp.uid('chili') and n.nth = 2;
insert into public.booking_limits (key, profile_id, scope, at)
  values ('ip-late', pg_temp.uid('chili'), 'booking_ip', pg_temp.berlin('2027-03-01 08:12'));
select pg_temp.clock('2027-03-02 08:09');
select lives_ok($$ select public.booking_purge() $$, 'the purge runs a day later');
select is((select count(*)::int from public.bookings b where b.id = pg_temp.id('rel')), 1,
  'a hold that expired 23 hours 59 minutes ago is kept');
select pg_temp.clock('2027-03-02 08:11');
select pg_temp.keep('purge', public.booking_purge());
select is(pg_temp.personal(pg_temp.id('old')), '{}'::jsonb,
  'past retention (90 days after the end) name, e-mail, phone, address, note, reason, both HMACs, zone and the request hash are cleared');
select is((select count(*)::int from public.booking_notifications n where n.booking_id = pg_temp.id('old')), 0, 'with its sent mail');
select is(((pg_temp.booking(pg_temp.id('old'))).status, (pg_temp.booking(pg_temp.id('old'))).service_title,
    (pg_temp.booking(pg_temp.id('old'))).starts_at), ('completed'::text, 'Termin'::text, pg_temp.berlin('2026-11-01 10:00')),
  'the booking itself stays for the statistics');
select is(pg_temp.personal(pg_temp.id('recent')) ->> 'name', 'Jana Jung', 'a booking within its retention keeps them');
select is((select n.snapshot from public.booking_notifications n where n.booking_id = pg_temp.id('anna') and n.kind = 'confirmation'),
  '{}'::jsonb, 'a sent mail''s snapshot is emptied');
select is((select count(*)::int from public.booking_notifications n where n.state <> 'queued' and n.snapshot <> '{}'::jsonb), 0,
  'no row that left the queue keeps a snapshot');
select is((select count(*)::int from public.bookings b where b.id = pg_temp.id('rel')), 0,
  'a hold that expired unconfirmed more than a day ago is deleted (EW23)');
select is((select count(*)::int from public.bookings b where b.id = pg_temp.id('hnt')), 1,
  'one that had its code confirmed stays (until 30 days after it closed)');
select is((select count(*)::int from public.booking_limits l where l.at < public.booking_clock() - interval '24 hours'), 0,
  'counters older than a day are gone');
select is((select count(*)::int from public.booking_limits l where l.key = 'ip-late'), 1, 'younger ones stay');
select is((select array_agg(n.nth order by n.nth) from public.booking_notifications n
    where n.kind = 'link_resend' and n.profile_id = pg_temp.uid('chili') and n.state = 'sent'),
  array[2]::smallint[], 'a mail without a booking goes 7 days after it was sent');
select is((select count(*)::int from public.booking_notifications n where n.state = 'queued' and n.expires_at <= public.booking_clock()
    and (n.claimed_until is null or n.claimed_until < public.booking_clock())), 0, 'queued rows past their expiry are expired');

-- ── Account deletion (EG19): one cancellation per future booking, sequence + 1 ──────────────
select pg_temp.clock('2027-03-02 06:00');
select pg_temp.keep('lu0', pg_temp.book('luis-b2', pg_temp.opt('luis', 'Termin', 60), pg_temp.berlin('2027-03-02 07:00'),
  'lu0@example.org', 'ip-lu0'));
select pg_temp.clock('2027-03-02 08:11');
select pg_temp.keep('lu1', pg_temp.book('luis-b2', pg_temp.opt('luis', 'Termin', 60), pg_temp.berlin('2027-03-05 10:00'),
  'lu1@example.org', 'ip-lu1'));
update public.booking_settings set approval = 'manual' where profile_id = pg_temp.uid('luis');
select pg_temp.keep('lu2', pg_temp.book('luis-b2', pg_temp.opt('luis', 'Termin', 60), pg_temp.berlin('2027-03-05 12:00'),
  'lu2@example.org', 'ip-lu2'));
select pg_temp.keep('lu3', pg_temp.book('luis-b2', pg_temp.opt('luis', 'Termin', 60), pg_temp.berlin('2027-03-05 14:00'),
  'lu3@example.org', 'ip-lu3', '{"escalate": true}'));
select is((select array_agg(a.answer ->> 'status' order by a.name) from pg_temp.answers a where a.name in ('lu0', 'lu1', 'lu2', 'lu3')),
  array['confirmed', 'confirmed', 'requested', 'pending_code'], 'Luis has a past booking, a confirmed one, a request and a hold');
delete from auth.users where id = pg_temp.uid('luis');
select is((select count(*)::int from public.bookings b where b.profile_id = pg_temp.uid('luis')), 0, 'his bookings went with the account');
select is((select array_agg((n.snapshot #>> '{visitor,email}') || ':' || n.sequence || ':' || (n.snapshot #>> '{booking,sequence}')
      || ':' || (n.snapshot #>> '{booking,status}') || ':' || (n.snapshot ->> 'reason') || ':' || coalesce(n.claim::text, 'unclaimed')
      order by n.snapshot #>> '{visitor,email}')
    from public.booking_notifications n where n.profile_id = pg_temp.uid('luis') and n.kind = 'cancelled' and n.state = 'queued'),
  array['lu1@example.org:1:1:cancelled_owner:account_deleted:unclaimed', 'lu2@example.org:1:1:cancelled_owner:account_deleted:unclaimed'],
  'one cancellation per future confirmed booking or request, with sequence + 1 in the row and its snapshot (EG19)');
select is((select count(*)::int from public.booking_notifications n where n.profile_id = pg_temp.uid('luis') and n.kind = 'cancelled'
    and n.booking_id is null and n.snapshot #>> '{owner,username}' = 'luis-b2'), 2,
  'they outlive the booking rows and carry what the mail needs');
select is((select count(*)::int from public.booking_notifications n where n.profile_id = pg_temp.uid('luis') and n.state = 'queued'
    and n.kind <> 'cancelled'), 0, 'every other queued mail of the account is superseded');
select is((select count(*)::int from public.booking_notifications n where n.profile_id = pg_temp.uid('luis')
    and n.last_error = 'account_deleted'), 8,
  'as account_deleted: the two first sends of lu0, lu1 and lu2, lu1''s reminder and the hold''s code');

-- ── A team decision: every future booking of an account cancelled (ADR §15) ─────────────────
select is(public.booking_cancel_all_future(pg_temp.uid('mira'), 'moderation'), 8,
  'Mira''s eight future bookings and holds are ended');
select is((select array_agg(b.status || ':' || b.sequence order by b.starts_at) from public.bookings b
    where b.profile_id = pg_temp.uid('mira') and b.starts_at > public.booking_clock()),
  array['cancelled_owner:1', 'cancelled_owner:1', 'cancelled_owner:1', 'cancelled_owner:1', 'cancelled_owner:1',
    'cancelled_owner:1', 'expired:0', 'cancelled_owner:1'], 'bookings cancelled with sequence + 1, the hold expired');
select is((select count(*)::int from public.booking_notifications n join public.bookings b on b.id = n.booking_id
    where b.profile_id = pg_temp.uid('mira') and n.kind = 'cancelled' and n.state = 'queued' and n.snapshot ->> 'reason' = 'moderation'
      and n.claim is null), 6, 'each mailed visitor gets one cancellation, for the job (the owner entry without mail gets none)');
select is((select count(*)::int from public.booking_events e where e.profile_id = pg_temp.uid('mira') and e.actor = 'team'), 8,
  'the history says the team did it');
select is(pg_temp.error_of($$ select public.booking_cancel_all_future(pg_temp.uid('nova'), 'Spam!') $$), 'P0001 linkyo:invalid reason',
  'the reason is a code, never free text');

-- ── Row level security as a visitor, a customer, another customer and the owner (ADR §3) ────
create temporary table booking_tables as select unnest(array['booking_dpa_versions', 'booking_dpa_acceptances',
  'booking_settings', 'booking_places', 'booking_services', 'booking_service_options', 'booking_hours', 'booking_day_overrides', 'booking_time_off',
  'booking_holiday_overrides', 'bookings', 'booking_events', 'booking_notifications', 'booking_limits',
  'booking_heartbeat']) as t;
select is((select array_agg(r || ' ' || p || ' ' || t order by t, r, p) from pg_temp.booking_tables
    cross join unnest(array['anon', 'authenticated']) r
    cross join unnest(array['insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
    where has_table_privilege(r, 'public.' || t, p)
      or (p in ('insert', 'update', 'references') and has_any_column_privilege(r, 'public.' || t, p))),
  null, 'no client role may insert, update, delete or truncate any booking table');
select is((select array_agg(r || ' ' || q) from unnest(array['booking_events_id_seq', 'booking_limits_id_seq', 'booking_dpa_acceptances_id_seq']) q
    cross join unnest(array['anon', 'authenticated']) r
    where has_sequence_privilege(r, 'public.' || q, 'usage') or has_sequence_privilege(r, 'public.' || q, 'update')),
  null, 'nor draw from their sequences');
select is((select array_agg(t order by t) from pg_temp.booking_tables where has_any_column_privilege('anon', 'public.' || t, 'select')),
  null, 'a visitor (anon) reads no booking table');
select is((select array_agg(t order by t) from pg_temp.booking_tables where has_any_column_privilege('authenticated', 'public.' || t, 'select')),
  array['booking_day_overrides', 'booking_dpa_acceptances', 'booking_dpa_versions', 'booking_events', 'booking_holiday_overrides',
    'booking_hours', 'booking_places', 'booking_service_options', 'booking_services', 'booking_settings', 'booking_time_off', 'bookings'],
  'signed-in people read the configuration, their acceptances of the contract, the bookings and their history, never the outbox, counters or heartbeat');
set local role anon;
select throws_ok($$ select count(*) from public.bookings $$, '42501', null, 'as a visitor no booking can be read');
select throws_ok($$ select count(*) from public.booking_settings $$, '42501', null, 'nor any settings');
reset role;
set local role authenticated;
select pg_temp.act_as('vera');
select is((select count(*)::int from public.bookings), 0, 'a signed-in customer who booked at Chili''s sees none of his bookings');
select is((select count(*)::int from public.booking_events), 0, 'nor their history');
select is((select count(*)::int from public.booking_settings), 0, 'nor his settings');
select pg_temp.act_as('mira');
select is((select array_agg(distinct b.profile_id) from public.bookings b), array[pg_temp.uid('mira')],
  'another account sees only its own bookings');
select is((select array_agg(distinct s.profile_id) from public.booking_settings s), array[pg_temp.uid('mira')], 'and its own settings');
select pg_temp.act_as('chili');
select is((select array_agg(distinct b.profile_id) from public.bookings b), array[pg_temp.uid('chili')], 'the owner sees his');
select is((select array_agg(distinct e.profile_id) from public.booking_events e), array[pg_temp.uid('chili')], 'with their history');
select throws_ok($$ insert into public.booking_hours (profile_id, weekday, start_minute, end_minute) values (auth.uid(), 0, 0, 60) $$,
  '42501', null, 'and writes nothing directly: no insert');
select throws_ok($$ update public.bookings set status = 'cancelled_owner' $$, '42501', null, 'no update');
select throws_ok($$ delete from public.booking_events $$, '42501', null, 'no delete');
reset role;

-- ── The booking flow's addresses (ADR §1): projects at termin and termine move to <slug>-N ──
insert into public.sites (profile_id, onboarded, theme, page, legal)
  values (pg_temp.uid('pia'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Pia Projekte'),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'p1', 'type', 'project', 'slug', 'termin', 'title', 'Termin',
        'was', jsonb_build_array('alt-1', 'alt-2', 'alt-3')),
      jsonb_build_object('id', 'p2', 'type', 'project', 'slug', 'termine-2', 'title', 'Termine zwei'),
      jsonb_build_object('id', 'p3', 'type', 'project', 'slug', 'other', 'title', 'Andere', 'was', jsonb_build_array('termine-3')),
      jsonb_build_object('id', 'web', 'type', 'link', 'title', 'termin', 'url', 'https://example.com/termin'))), '{}');
insert into public.site_releases (profile_id, page, theme)
  values (pg_temp.uid('pia'), jsonb_build_object('profile', jsonb_build_object('displayName', 'Pia Projekte'),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'p1', 'type', 'project', 'slug', 'termin', 'title', 'Termin', 'was', jsonb_build_array('alt-1')),
      jsonb_build_object('id', 'p4', 'type', 'project', 'slug', 'termine', 'title', 'Termine'))), '{}');
/** slug and was of each project block of a page. */
create function pg_temp.projects(page jsonb) returns jsonb
language sql immutable as $$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('slug', bl ->> 'slug', 'was', bl -> 'was')) order by n)
  from jsonb_array_elements(page -> 'blocks') with ordinality as t(bl, n) where bl ->> 'type' = 'project';
$$;
select is(public.booking_rename_project_slugs(), '{"pages": 1, "renamed": 2}'::jsonb, 'two addresses on one page are renamed');
select is((select pg_temp.projects(s.page) from public.sites s where s.profile_id = pg_temp.uid('pia')),
  '[{"slug": "termin-2", "was": ["termin", "alt-1", "alt-2"]}, {"slug": "termine-2"}, {"slug": "other", "was": ["termine-3"]}]'::jsonb,
  'in the working copy termin becomes termin-2, the old address first in was (three kept)');
select is((select pg_temp.projects(r.page) from public.site_releases r where r.profile_id = pg_temp.uid('pia')),
  '[{"slug": "termin-2", "was": ["termin", "alt-1"]}, {"slug": "termine-4", "was": ["termine"]}]'::jsonb,
  'in the published copy alike; termine takes the first number no project of either copy holds or held');
select is((select s.page #>> '{blocks,3,title}' from public.sites s where s.profile_id = pg_temp.uid('pia')), 'termin',
  'other blocks are left alone');
select is(public.booking_rename_project_slugs(), '{"pages": 0, "renamed": 0}'::jsonb, 'a second run finds nothing');
select is(public.booking_rename_slug_in('[{"type": "project", "slug": "termin", "was": "broken"}]', 'termin', 'termin-2'),
  '[{"type": "project", "slug": "termin-2", "was": ["termin"]}]'::jsonb, 'a was that is not a list is replaced');

-- ── The owner's mails and the address's cap across Linkyo (review 1) ────────────────────────
-- Gina books three times at Nova's (the third a request); each booking keeps the address's global HMAC. Then the
-- resends of one booking stop at three a day, and once the address has had ten mails today the owner's move,
-- cancellation and decision stand without theirs, while a resend and an address code are refused.
select pg_temp.clock('2027-03-03 08:00');
select is(pg_temp.error_of($$ select public.booking_owner_resend(gen_random_uuid(), gen_random_uuid()) $$), 'P0001 linkyo:forbidden',
  'the route''s account must be an active one');
select pg_temp.keep('gina-1', pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-09 10:00'),
  'gina@example.org', 'ip-gina'));
select pg_temp.keep('gina-2', pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-09 12:00'),
  'gina@example.org', 'ip-gina'));
update public.booking_settings set approval = 'manual' where profile_id = pg_temp.uid('nova');
select pg_temp.keep('gina-3', pg_temp.book('nova-b2', pg_temp.opt('nova', 'Termin', 60), pg_temp.berlin('2027-03-10 10:00'),
  'gina@example.org', 'ip-gina'));
update public.booking_settings set approval = 'auto' where profile_id = pg_temp.uid('nova');
select is((select array_agg(b.status || ':' || (b.email_global_hmac = pg_temp.hex('global:gina@example.org')) order by b.starts_at)
    from public.bookings b where b.id in (pg_temp.id('gina-1'), pg_temp.id('gina-2'), pg_temp.id('gina-3'))),
  array['confirmed:true', 'confirmed:true', 'requested:true'], 'each booking keeps the address''s global HMAC');
select pg_temp.clock('2027-03-03 08:05');
set local role service_role;
select pg_temp.keep('gina-resend-' || i, public.booking_owner_resend(pg_temp.uid('nova'), (select n.id from public.booking_notifications n
    where n.booking_id = pg_temp.id('gina-1') and n.kind = 'confirmation')))
  from generate_series(1, 3) i;
select is(pg_temp.error_of(format($$ select public.booking_owner_resend(%L, %L) $$, pg_temp.uid('nova'), (select n.id
    from public.booking_notifications n where n.booking_id = pg_temp.id('gina-1') and n.kind = 'confirmation'))),
  'P0001 linkyo:limit resend', 'a booking''s e-mail is resent three times a day, the fourth is refused');
reset role;
select is((select count(*)::int from public.booking_events e where e.booking_id = pg_temp.id('gina-1') and e.action = 'resent'), 3,
  'three resends in the history');
-- B5 review R7: an e-mail nobody could settle ('unknown') may have gone out, so "Erneut senden" is refused for it in the
-- database too, not only hidden by the dashboard.
select set_config('test.gina2_row', (select n.id::text from public.booking_notifications n
  where n.booking_id = pg_temp.id('gina-2') and n.kind = 'confirmation'), true);
select set_config('test.gina2_state', (select n.state from public.booking_notifications n
  where n.id = current_setting('test.gina2_row')::uuid), true);
update public.booking_notifications set state = 'unknown', last_error = 'list_failed', claim = null, claimed_until = null
  where id = current_setting('test.gina2_row')::uuid;
set local role service_role;
select is(pg_temp.error_of(format($$ select public.booking_owner_resend(%L, %L) $$, pg_temp.uid('nova'),
    current_setting('test.gina2_row'))), 'P0001 linkyo:state unknown', 'an unknown e-mail is never reset to queued');
reset role;
select is((select n.state from public.booking_notifications n where n.id = current_setting('test.gina2_row')::uuid), 'unknown',
  'it stays unknown');
update public.booking_notifications set state = current_setting('test.gina2_state'), last_error = null
  where id = current_setting('test.gina2_row')::uuid;
select is((select count(*)::int from public.booking_limits l where l.scope = 'booking_email'
    and l.key = pg_temp.hex('global:gina@example.org')), 6, 'and each counted against the address''s cap, with the three bookings');
insert into public.booking_limits (key, profile_id, scope, at)
  select pg_temp.hex('global:gina@example.org'), pg_temp.uid('mira'), 'booking_email', public.booking_clock() from generate_series(1, 4);
set local role service_role;
select is(pg_temp.error_of(format($$ select public.booking_owner_resend(%L, %L) $$, pg_temp.uid('nova'), (select n.id
    from public.booking_notifications n where n.booking_id = pg_temp.id('gina-2') and n.kind = 'confirmation'))),
  'P0001 linkyo:limit email', 'with ten mails to the address today, a resend is refused');
select pg_temp.keep('gina-moved', public.booking_owner_move(pg_temp.uid('nova'), pg_temp.id('gina-1'), pg_temp.berlin('2027-03-09 14:00'),
  null, gen_random_uuid()));
select pg_temp.keep('gina-cancelled', public.booking_owner_cancel(pg_temp.uid('nova'), pg_temp.id('gina-2'), 'Krank.'));
select pg_temp.keep('gina-accepted', public.booking_owner_decide(pg_temp.uid('nova'), pg_temp.id('gina-3'), true));
select is(pg_temp.error_of(format($$ select public.booking_notify_email_start(%L, 'Gina@Example.org', %L) $$, pg_temp.uid('nova'),
    pg_temp.hex('global:gina@example.org'))), 'P0001 linkyo:limit email', 'and so is a code to it as an owner''s address');
select is(pg_temp.error_of(format($$ select public.booking_notify_email_start(%L, 'termine@nova.example', 'not-an-hmac') $$,
    pg_temp.uid('nova'))), 'P0001 linkyo:invalid hmac', 'a code needs the address''s HMAC from the route');
reset role;
select is(array[pg_temp.answer('gina-moved') ->> 'saved', pg_temp.answer('gina-moved') ->> 'mailed',
    pg_temp.answer('gina-cancelled') ->> 'status', pg_temp.answer('gina-cancelled') ->> 'mailed',
    pg_temp.answer('gina-accepted') ->> 'status', pg_temp.answer('gina-accepted') ->> 'mailed'],
  array['true', 'false', 'cancelled_owner', 'false', 'confirmed', 'false'],
  'the owner''s move, cancellation and acceptance stand, without their mails');
select is((select count(*)::int from public.booking_notifications n
    where n.booking_id in (pg_temp.id('gina-1'), pg_temp.id('gina-2'), pg_temp.id('gina-3')) and n.recipient = 'visitor'
      and n.kind in ('updated', 'cancelled', 'confirmation', 'declined') and n.created_at >= pg_temp.berlin('2027-03-03 08:05')), 0,
  'no visitor row was written for them');
select is((select count(*)::int from public.booking_limits l where l.scope = 'booking_email'
    and l.key = pg_temp.hex('global:gina@example.org')), 10, 'and the cap stayed at ten');

-- ── The owner's reads (ADR §14): never a code hash, a snapshot or a feed token ──────────────
-- my_bookings() goes by the real now(), so what it is to show as upcoming is dated from there.
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label,
    starts_at, ends_at, status, source, idempotency_key, request_hash, created_at)
  select 'LY-2' || lpad(i::text, 5, '0'), pg_temp.uid('chili'), 'Massage', 60, 'free', 'EUR', 'studio', 'Studio',
    now() + make_interval(days => 400 + i), now() + make_interval(days => 400 + i, hours => 1),
    (array['requested', 'confirmed'])[i], 'visitor', gen_random_uuid(), repeat('1', 64), public.booking_clock()
  from generate_series(1, 2) i;
set local role authenticated;
select pg_temp.act_as('chili');
select is(public.my_bookings_state() -> 'reasons', '[]'::jsonb, 'Chili''s offer has no reason against it');
select is(public.my_bookings_state() -> 'open', 'true'::jsonb, 'it is open');
select is((select array_agg(k) from jsonb_object_keys(public.my_bookings_state() -> 'settings') k
    where k in ('notify_code_hash', 'notify_code_tries', 'notify_code_expires_at', 'feed_token_hash')), null,
  'the state shows the settings without the code and the feed token''s hash');
-- Home's card (plan B6 item 4, 20261221100000_booking_home.sql): the next two live bookings within seven days.
create function pg_temp.clock_now() returns timestamptz language sql as $$
  select coalesce(nullif(current_setting('test.clock', true), ''), now()::text)::timestamptz
$$;
select ok(jsonb_array_length(public.my_bookings_state() -> 'next') between 1 and 2, 'the state names Chili''s next bookings, two at most');
select is((select count(*)::int from jsonb_array_elements(public.my_bookings_state() -> 'next') x
    where x ->> 'status' not in ('requested', 'confirmed') or (x ->> 'ends_at')::timestamptz <= pg_temp.clock_now()
      or (x ->> 'starts_at')::timestamptz >= pg_temp.clock_now() + interval '7 days'), 0,
  'only requested or confirmed ones that have not ended and start within seven days');
select is((select array_agg(x ->> 'id' order by o) from jsonb_array_elements(public.my_bookings_state() -> 'next') with ordinality t(x, o)),
  (select array_agg(id::text order by starts_at, id) from (select b.id, b.starts_at from public.bookings b
    where b.profile_id = pg_temp.uid('chili') and b.status in ('requested', 'confirmed') and b.ends_at > pg_temp.clock_now()
      and b.starts_at < pg_temp.clock_now() + interval '7 days' order by b.starts_at, b.id limit 2) n),
  'the earliest first');
select is((select array_agg(k order by k) from jsonb_object_keys(public.my_bookings_state() -> 'next' -> 0) k),
  array['ends_at', 'id', 'minutes', 'place_kind', 'reference', 'service_title', 'starts_at', 'status', 'visitor_name'],
  'each with the time, service, place and name only (no address, e-mail or phone)');
select is((select array_agg(distinct x ->> 'status') from jsonb_array_elements(public.my_bookings('upcoming') -> 'items') x),
  array['confirmed', 'requested'], 'the list shows the upcoming bookings');
select is((select array_agg(k) from jsonb_object_keys(public.my_booking(pg_temp.id('anna'))) k
    where k in ('hold_code_hash', 'hold_code_tries', 'hold_code_sends', 'idempotency_key', 'request_hash', 'email_global_hmac')), null,
  'one booking without its code or keys');
select is(jsonb_array_length(public.my_booking(pg_temp.id('anna')) -> 'events'), 1, 'with its history');
select is((select count(*)::int from jsonb_array_elements(public.my_booking_notifications(pg_temp.id('anna'))) x
    where x ? 'snapshot' or x ? 'claim'), 0, 'its mails without their snapshot or claim');
select is(jsonb_array_length(public.my_booking_notifications(pg_temp.id('anna'))), 3, 'all three of them');
select is(pg_temp.error_of($$ select public.my_booking_stats('2027-01-01', '2028-01-02') $$), 'P0001 linkyo:range',
  'statistics span at most 366 days');
select is((select (x ->> 'added')::int from jsonb_array_elements(public.my_booking_stats('2027-03-01', '2027-03-31')) x
    where x ->> 'day' = '2027-03-01'), 3, 'they count the owner''s own entries of the day');
select is((select count(*)::int from jsonb_array_elements(public.my_booking_export()) x
    where x ? 'email_hmac' or x ? 'hold_code_hash' or x ? 'idempotency_key'), 0, 'the export leaves out codes, keys and HMACs');
select is(jsonb_array_length(public.my_booking_export()), (select count(*)::int from public.bookings), 'and lists every booking of his');
select pg_temp.act_as('mira');
select is(public.my_booking(pg_temp.id('anna')), null, 'another account reads nothing of Chili''s booking');
select is(public.my_booking_notifications(pg_temp.id('anna')), '[]'::jsonb, 'nor its mails');
reset role;

select * from finish();
rollback;
