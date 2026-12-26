-- The team console's side of the bookings (20261225100000_booking_team.sql, ADR 0110 §15, programme B8 items 1 and 1a).
-- What the visitor's and the creator's side do is in bookings.test.sql; the second factor itself in team_mfa.test.sql.
-- The clock of every booking write is `test.clock` (public.booking_clock() is replaced inside this transaction); the
-- second factor and the activity log go by now(), which stands still. Everything is rolled back.
-- Run: pnpm db:test.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────
create function pg_temp.who(name text) returns uuid language sql immutable as $$
  select (case name
    when 'cara' then 'b8000000-0000-4000-8000-0000000000c1' when 'alma' then 'b8000000-0000-4000-8000-0000000000a1'
    when 'edi' then 'b8000000-0000-4000-8000-0000000000e1' when 'vic' then 'b8000000-0000-4000-8000-0000000000d1'
    when 'mira' then 'b8000000-0000-4000-8000-000000000001' when 'nova' then 'b8000000-0000-4000-8000-000000000002'
    when 'ben' then 'b8000000-0000-4000-8000-000000000003' end)::uuid;
$$;
create function pg_temp.berlin(local text) returns timestamptz language sql immutable as $$
  select local::timestamp at time zone 'Europe/Berlin';
$$;
create function pg_temp.hex(seed text) returns text language sql immutable as $$
  select encode(extensions.digest(seed, 'sha256'), 'hex');
$$;
/** sqlstate, message and detail of a statement's error, or 'ok'. */
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
declare state text; message text; detail text;
begin
  execute statement;
  return 'ok';
exception when others then
  get stacked diagnostics state = returned_sqlstate, message = message_text, detail = pg_exception_detail;
  return state || ' ' || message || coalesce(' ' || nullif(detail, ''), '');
end;
$$;
/** Acts as somebody: the token's claims. `code_age` = minutes since the last authenticator code, null = none. */
create function pg_temp.act(name text, session_ref uuid default null, level text default 'aal1', code_age numeric default null)
returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', pg_temp.who(name), 'role', 'authenticated',
    'session_id', session_ref, 'aal', level, 'amr', case when code_age is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object(
      'method', 'totp', 'timestamp', floor(extract(epoch from now() - make_interval(secs => (code_age * 60)::float8))))) end))::text, true);
$$;
/** Registers a live factor for a member and answers a session raised by it. */
create function pg_temp.enrolled(name text) returns uuid language plpgsql as $$
declare f uuid := gen_random_uuid(); made uuid := gen_random_uuid();
begin
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (f, pg_temp.who(name), f::text, 'totp', 'verified', now(), now(), 'x');
  update public.team_members set mfa_factor_id = f, mfa_since = now() where user_id = pg_temp.who(name);
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, factor_id) values (made, pg_temp.who(name), now(), now(), 'aal2', f);
  return made;
end;
$$;
create temporary table kept (key text primary key, id uuid, answer jsonb);
grant all on kept to authenticated;
create function pg_temp.at(wanted text) returns uuid language sql as $$ select k.id from kept k where k.key = wanted; $$;
create function pg_temp.answer(wanted text) returns jsonb language sql as $$ select k.answer from kept k where k.key = wanted; $$;
create function pg_temp.keep(name text, answer jsonb) returns void language sql as $$
  insert into kept (key, answer) values (name, answer) on conflict (key) do update set answer = excluded.answer;
$$;
/** A visitor books as the create route would; the booking gets the reference the tests name it by. */
create function pg_temp.book(handle text, reference text, starts text, name text, email text, extra jsonb default '{}'::jsonb)
returns void language plpgsql as $$
declare made uuid;
begin
  made := (public.booking_create(jsonb_build_object('handle', 'tt-' || handle, 'option_id', (select o.id
      from public.booking_service_options o where o.profile_id = pg_temp.who(handle)), 'starts_at', pg_temp.berlin(starts),
    'name', name, 'email', email, 'email_hmac', pg_temp.hex('account:' || lower(email)), 'global_hmac',
    pg_temp.hex('global:' || lower(email)), 'ip_key', 'ip-' || reference, 'locale', 'de', 'time_zone', 'Europe/Berlin',
    'idempotency_key', gen_random_uuid(), 'request_hash', pg_temp.hex(reference)) || extra) ->> 'id')::uuid;
  update public.bookings b set reference = book.reference where b.id = made;
  insert into kept (key, id) values (reference, made);
end;
$$;
/** One outbox row of a booking, by its kind (the newest sequence). */
create function pg_temp.mail(reference text, mail_kind text) returns public.booking_notifications language sql as $$
  select * from public.booking_notifications n where n.booking_id = pg_temp.at(mail.reference) and n.kind = mail.mail_kind order by n.sequence desc limit 1;
$$;
create function pg_temp.status_of(reference text) returns text language sql as $$
  select b.status || ':' || b.sequence from public.bookings b where b.id = pg_temp.at(status_of.reference);
$$;
create or replace function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('test.clock', true), '')::timestamptz, pg_catalog.clock_timestamp());
$$;
select set_config('test.clock', pg_temp.berlin('2027-03-01 08:00')::text, true);

-- ── People, pages, offers ───────────────────────────────────────────────────────────────────
-- The version after 2026-12-25 (20270104100000) is not part of what this file tells.
delete from public.booking_dpa_versions where version = '2027-01-15';
delete from public.team_members;
delete from public.bookings;
delete from public.booking_notifications;
delete from public.booking_heartbeat;
update public.booking_settings set enabled = false;
update public.team_settings set mfa_required = false;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  select pg_temp.who(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', n || '@tt.example',
    jsonb_build_object('username', 'tt-' || n, 'locale', 'de'), '{}', now(), now(), now()
  from unnest(array['cara', 'alma', 'edi', 'vic', 'mira', 'nova', 'ben']) n;
insert into public.team_members (user_id, role) values (pg_temp.who('cara'), 'owner'), (pg_temp.who('alma'), 'admin'),
  (pg_temp.who('edi'), 'editor'), (pg_temp.who('vic'), 'viewer');
insert into kept (key, id) select n || '2', pg_temp.enrolled(n) from unnest(array['cara', 'alma', 'edi', 'vic']) n;

-- Mira's page has a block of her own with the id 'bookings'.
insert into public.sites (profile_id, onboarded, theme, page, legal)
  select pg_temp.who(h), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', initcap(h), 'visibility',
      jsonb_build_object('paused', false)), 'blocks', jsonb_build_array(jsonb_build_object('id', case h when 'mira' then 'bookings' else 'web' end,
      'type', 'link', 'title', 'Meine Termine', 'url', 'https://example.com/' || h))),
    jsonb_build_object('name', initcap(h) || ' Muster', 'address', 'Musterstraße 1, 10115 Berlin', 'email', h || '@tt.example')
  from unnest(array['mira', 'nova', 'ben']) h;
insert into public.booking_settings (profile_id, enabled, owner_locale, dpa_version, dpa_accepted_at, health_answer, min_notice_minutes, phone_field, note_field)
  select pg_temp.who(h), true, case h when 'mira' then 'en' else 'de' end, '2026-12-25', now(), 'no', 0, 'optional', true
  from unnest(array['mira', 'nova']) h;
insert into public.booking_places (profile_id, kind, label, detail)
  select pg_temp.who(h), 'studio', 'Studio', 'Hauptstraße 2, 80331 München' from unnest(array['mira', 'nova']) h;
insert into public.booking_services (profile_id, title) select pg_temp.who(h), 'Termin' from unnest(array['mira', 'nova']) h;
insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode)
  select v.id, v.profile_id, 60, p.id, 'free' from public.booking_services v join public.booking_places p on p.profile_id = v.profile_id
  where v.profile_id in (pg_temp.who('mira'), pg_temp.who('nova'));
insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
  select pg_temp.who(h), d, 0, 1440 from unnest(array['mira', 'nova']) h, generate_series(1, 7) d;

-- Jonas has three bookings at two creators; Lea's is a hold, Mia's a request; two of Mira's own are over.
select pg_temp.book('mira', 'LY-ANNA01', '2027-03-02 10:00', 'Jonas Weber', 'jonas@gmail.com',
  '{"phone": "+49 170 5550001", "note": "Bitte am Hintereingang klingeln"}');
select pg_temp.book('mira', 'LY-ANNA02', '2027-03-03 10:00', 'Jonas Weber', 'Jonas@Gmail.com');
select pg_temp.book('nova', 'LY-NVA003', '2027-03-04 10:00', 'Jonas Weber', 'jonas@gmail.com');
select pg_temp.book('mira', 'LY-HAD004', '2027-03-05 10:00', 'Lea Lang', 'lea@example.net', '{"escalate": true}');
update public.booking_settings set approval = 'manual' where profile_id = pg_temp.who('nova');
select pg_temp.book('nova', 'LY-REK005', '2027-03-05 12:00', 'Mia Mond', 'mia@example.net');
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label, starts_at, ends_at,
    status, source, visitor_name, visitor_email, idempotency_key, request_hash, created_at, updated_at, confirmed_at)
  select r, pg_temp.who('mira'), 'Direkt', 60, 'free', 'EUR', 'studio', 'Studio', pg_temp.berlin(d), pg_temp.berlin(d) + interval '1 hour', st, 'owner',
    'Paul Past', 'paul@example.net', gen_random_uuid(), repeat('0', 64), pg_temp.berlin('2027-02-19 09:00'), pg_temp.berlin(d), pg_temp.berlin('2027-02-19 09:00')
  from (values ('LY-PAST06', '2027-02-20 10:00', 'completed'), ('LY-PAST07', '2027-02-21 10:00', 'no_show')) v(r, d, st);
-- What must never reach the team unasked, on the first booking.
update public.bookings set place_kind = 'visit', visitor_address = 'Hinterhof 3, 10999 Berlin', place_detail = 'https://meet.example.org/geheim',
  cancel_reason = 'Bin krank' where id = pg_temp.at('LY-ANNA01');
select is((select array_agg(b.reference || ' ' || b.status order by b.reference) from public.bookings b),
  array['LY-ANNA01 confirmed', 'LY-ANNA02 confirmed', 'LY-HAD004 pending_code', 'LY-NVA003 confirmed', 'LY-PAST06 completed', 'LY-PAST07 no_show',
    'LY-REK005 requested'], '0 the bookings this file works with');
delete from public.audit_log;

-- ── 1 Rights and shape ──────────────────────────────────────────────────────────────────────
select is((select array_agg(r.role || ' ' || r.permission order by r.permission, r.role) from public.role_permissions r where r.permission like 'bookings.%'),
  array['owner bookings.manage', 'admin bookings.manage', 'owner bookings.view', 'admin bookings.view', 'viewer bookings.view'],
  '1 owner and admin manage, viewer looks, editor neither');
create temporary table fns (f text);
insert into fns values ('admin_bookings_summary(integer)'), ('admin_bookings_account(uuid)'), ('admin_booking(text)'),
  ('admin_booking_contact(text,text)'), ('admin_booking_find(text)'), ('admin_booking_resend(text,uuid)'),
  ('admin_booking_cancel(text,text)'), ('admin_bookings_cancel_future(uuid)');
select ok(has_function_privilege('authenticated', 'public.' || f, 'execute') and not has_function_privilege('anon', 'public.' || f, 'execute')
  and not has_function_privilege('service_role', 'public.' || f, 'execute'), '1 only signed-in accounts may call ' || f) from fns;
select ok(p.prosecdef and 'search_path=""' = any (p.proconfig) and p.provolatile = 'v', '1 security definer, empty search_path, volatile (the clock is): ' || f)
  from fns join pg_proc p on p.oid = ('public.' || f)::regprocedure;
select ok(not has_function_privilege(r, 'public.' || f, 'execute'), '1 ' || r || ' may not call ' || f)
  from unnest(array['anon', 'authenticated', 'service_role']) r
  cross join unnest(array['booking_mask_name(text)', 'booking_mask_email(text)', 'booking_team_limit(text,integer)', 'booking_stopped(uuid)', 'booking_mail_fits(text,text)',
    'booking_notify_cancelled(bookings[],timestamptz,text)']) f;
select is(array[public.booking_mask_name('  Jonas Weber'), public.booking_mask_name('ليلى'), public.booking_mask_name(' '), public.booking_mask_name(null),
    public.booking_mask_email('jonas@gmail.com'), public.booking_mask_email('@x'), public.booking_mask_email(null)],
  array['J•••', 'ل•••', null, null, 'j•••@g•••', null, null], '1 the mask keeps one letter, and nothing of nothing');
select is((select array_agg(k || ' ' || s order by k, s) from unnest(array['confirmation', 'request_received', 'updated', 'cancelled', 'declined', 'reminder', 'code']) k
    cross join unnest(array['pending_code', 'requested', 'confirmed', 'cancelled_visitor', 'cancelled_owner', 'declined', 'expired', 'completed', 'no_show']) s
    where public.booking_mail_fits(k, s)),
  array['cancelled cancelled_owner', 'cancelled cancelled_visitor', 'confirmation confirmed', 'declined declined', 'request_received requested',
    'updated confirmed', 'updated requested'], '1 which e-mail still says what the booking is');

-- ── 2 Who may read ──────────────────────────────────────────────────────────────────────────
create temporary table reads (call text);
insert into reads values ('admin_bookings_summary()'), ('admin_bookings_account(pg_temp.who(''mira''))'), ('admin_booking(''LY-ANNA01'')');
select pg_temp.act('vic');
select is(pg_temp.error_of('select public.' || call), 'ok', '2 a viewer reads ' || call) from reads;
select pg_temp.act('edi');
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:forbidden', '2 an editor does not: ' || call) from reads;
select pg_temp.act('mira');
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:forbidden', '2 nor does the creator: ' || call) from reads;

-- ── 3 The summary ───────────────────────────────────────────────────────────────────────────
-- Every first send went out a minute ago, but: one failed, one was undeliverable, one nobody could settle; a reminder waits.
update public.booking_notifications set state = 'sent', delivery = 'accepted', provider_id = 'p-' || id, claim = null, claimed_until = null,
  attempted_at = null, snapshot = '{}', sent_at = public.booking_clock(), finished_at = public.booking_clock() where state = 'queued' and kind <> 'reminder';
update public.booking_notifications set delivery = 'delivered' where id = (pg_temp.mail('LY-ANNA01', 'confirmation')).id;
update public.booking_notifications set state = 'failed', delivery = null, last_error = 'http_422', finished_at = public.booking_clock() - interval '10 minutes'
  where id = (pg_temp.mail('LY-ANNA02', 'confirmation')).id;
update public.booking_notifications set delivery = 'undeliverable', finished_at = public.booking_clock() - interval '5 minutes'
  where id = (pg_temp.mail('LY-NVA003', 'confirmation')).id;
update public.booking_notifications set state = 'unknown', delivery = null, last_error = 'list_failed', finished_at = public.booking_clock() - interval '1 minute'
  where id = (pg_temp.mail('LY-ANNA02', 'owner_new')).id;
update public.booking_notifications set due_at = public.booking_clock() - interval '3 minutes', attempts = 2 where id = (pg_temp.mail('LY-ANNA01', 'reminder')).id;
select public.booking_heartbeat_beat('bookings', true), public.booking_heartbeat_beat('bookings-parity', false);
create function pg_temp.calendar(changes jsonb) returns void language sql as $$
  insert into public.connections select * from jsonb_populate_record(null::public.connections, jsonb_build_object('id', gen_random_uuid(),
    'profile_id', pg_temp.who('mira'), 'provider', 'ics', 'vault_secret_id', gen_random_uuid(), 'scopes', '{}', 'label', 'Privat',
    'host', 'secret-host.example.org', 'url_hash', pg_temp.hex(gen_random_uuid()::text), 'state', 'ok', 'reread', false,
    'created_at', public.booking_clock() - interval '3 days', 'last_ok_at', public.booking_clock() - interval '5 minutes') || changes);
$$;
select pg_temp.calendar('{}'),
  pg_temp.calendar(jsonb_build_object('created_at', public.booking_clock() - interval '2 days', 'last_ok_at', public.booking_clock() - interval '31 minutes')),
  pg_temp.calendar(jsonb_build_object('created_at', public.booking_clock() - interval '1 day', 'state', 'broken', 'last_ok_at', null, 'last_error', 'not_found'));

select pg_temp.act('vic');
set local role authenticated;
select pg_temp.keep('summary', public.admin_bookings_summary());
reset role;
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(pg_temp.answer('summary')) k),
  array['at', 'bookings', 'calendars', 'creatorsOn', 'days', 'heartbeats', 'mails', 'problems'], '3 exactly these parts');
select is(pg_temp.answer('summary') -> 'bookings', '{"created": 4, "cancelled": 0, "ended": 2, "noShow": 1}'::jsonb,
  '3 a hold nobody confirmed is no booking, nor are the creator''s own entries');
select is(pg_temp.answer('summary') -> 'creatorsOn', '2'::jsonb, '3 two creators have bookings on');
select is(pg_temp.answer('summary') -> 'calendars', '{"connected": 3, "stale": 1, "broken": 1, "brokenLately": 0}'::jsonb,
  '3 the calendars by state');
savepoint broke;
update public.connections set last_ok_at = public.booking_clock() - interval '1 day' where profile_id = pg_temp.who('mira') and state = 'broken';
select is(public.admin_bookings_summary() -> 'calendars', '{"connected": 3, "stale": 1, "broken": 1, "brokenLately": 1}'::jsonb,
  '3 one that was read until yesterday broke lately, as admin_system_state() counts it');
rollback to broke;
select is(pg_temp.answer('summary') -> 'mails', '{"undeliverable": 1, "failed": 1, "unknown": 1, "retrying": 1, "due": 1}'::jsonb, '3 the e-mails that need a look');
select is((select jsonb_agg(p - 'at') from jsonb_array_elements(pg_temp.answer('summary') -> 'problems') p), '[
    {"reference": "LY-ANNA02", "kind": "owner_new", "recipient": "owner", "state": "unknown", "delivery": null},
    {"reference": "LY-NVA003", "kind": "confirmation", "recipient": "visitor", "state": "sent", "delivery": "undeliverable"},
    {"reference": "LY-ANNA02", "kind": "confirmation", "recipient": "visitor", "state": "failed", "delivery": null}]'::jsonb,
  '3 the newest e-mails that went wrong, by reference');
-- A withdrawal's e-mails hang on no booking; the team hears of them all the same, by the number where there is one.
savepoint withdrawn;
insert into public.booking_withdrawals (id, request_key, request_hash, profile_id, reference, name, contract, email, locale, received_at, sure, outcome, mailed)
  select ('c9000000-0000-4000-8000-00000000000' || i)::uuid, gen_random_uuid(), repeat('a', 64), pg_temp.who('mira'), case i when 1 then 'LY-ANNA02' end, 'Vera Weber', 'Privat',
    'vera@example.net', 'de', public.booking_clock(), false, 'unmatched', true from generate_series(1, 2) i;
insert into public.booking_notifications (profile_id, kind, recipient, dedupe_key, state, due_at, expires_at, finished_at, delivery)
  select pg_temp.who('mira'), v.kind, v.recipient, v.key, v.state, public.booking_clock(), public.booking_clock() + interval '1 day', public.booking_clock() + v.later, v.delivery
  from (values ('owner_withdrawal', 'owner', 'withdrawal:c9000000-0000-4000-8000-000000000001:owner', 'sent', interval '3 minutes', 'undeliverable'),
    ('withdrawal', 'visitor', 'withdrawal:c9000000-0000-4000-8000-000000000002:typed', 'failed', interval '2 minutes', null),
    ('link_resend', 'visitor', 'link:1', 'failed', interval '1 minute', null)) v (kind, recipient, key, state, later, delivery);
select is((select jsonb_agg(p - 'at' order by n) from jsonb_array_elements(public.admin_bookings_summary() -> 'problems') with ordinality x (p, n) where n < 4), '[
    {"reference": "LY-ANNA02", "kind": "owner_withdrawal", "recipient": "owner", "state": "sent", "delivery": "undeliverable"},
    {"reference": null, "kind": "withdrawal", "recipient": "visitor", "state": "failed", "delivery": null},
    {"reference": "LY-ANNA02", "kind": "owner_new", "recipient": "owner", "state": "unknown", "delivery": null}]'::jsonb,
  '3 a withdrawal''s too, with its number or without one');
select ok(public.admin_bookings_summary()::text !~* 'gmail|example\.(net|org)|weber|privat', '3 and nobody''s name or address with them');
rollback to withdrawn;
select is((select jsonb_agg(jsonb_build_array(h ->> 'job', h ->> 'lastOkAt' is not null)) from jsonb_array_elements(pg_temp.answer('summary') -> 'heartbeats') h),
  '[["bookings", true], ["bookings-parity", false]]'::jsonb, '3 the jobs'' heartbeats');
select ok(pg_temp.answer('summary')::text !~* 'gmail|example\.(net|org)|weber|privat', '3 no visitor, no address, no calendar''s name');
select is(pg_temp.error_of('select public.admin_bookings_summary(' || d || ')'), 'P0001 linkyo:range', '3 refused: ' || d || ' days')
  from unnest(array['0', '31', 'null']) d;
select is((public.admin_bookings_summary(1) -> 'bookings') - 'created', '{"cancelled": 0, "ended": 0, "noShow": 0}'::jsonb,
  '3 one day counts the last 24 hours');

-- ── 4 One account ───────────────────────────────────────────────────────────────────────────
select is(public.admin_bookings_account(pg_temp.who('mira')) - 'calendars', '{"configured": true, "enabled": true, "hidden": false, "stopped": false,
    "timeZone": "Europe/Berlin", "services": [{"title": "Termin", "active": true}], "upcoming": 2, "requests": 0, "created30": 2}'::jsonb,
  '4 Mira: two appointments ahead (a hold is none)');
select is((select jsonb_agg(c - 'lastOkAt') from jsonb_array_elements(public.admin_bookings_account(pg_temp.who('mira')) -> 'calendars') c),
  '[{"state": "ok"}, {"state": "stale"}, {"state": "broken"}]'::jsonb, '4 her calendars by state, without name or host');
select is((public.admin_bookings_account(pg_temp.who('nova')) ->> 'upcoming') || ' ' || (public.admin_bookings_account(pg_temp.who('nova')) ->> 'requests'), '2 1',
  '4 Nova: a request counts as ahead');
select is(public.admin_bookings_account(pg_temp.who('ben')), '{"configured": false, "enabled": false, "hidden": false, "stopped": false, "timeZone": null, "services": [],
    "calendars": [], "upcoming": 0, "requests": 0, "created30": 0}'::jsonb, '4 Ben never opened his bookings');
select is(pg_temp.error_of('select public.admin_bookings_account(gen_random_uuid())'), 'P0001 linkyo:notFound', '4 nobody');
update public.booking_settings set enabled = false where profile_id = pg_temp.who('mira');
select is((select array_agg(c ->> 'state') from jsonb_array_elements(public.admin_bookings_account(pg_temp.who('mira')) -> 'calendars') c),
  array['paused', 'paused', 'broken'], '4 switched off, nobody reads a calendar: paused, not stale');
update public.booking_settings set enabled = true where profile_id = pg_temp.who('mira');

-- ── 5 One booking, the visitor masked ───────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.keep('one', public.admin_booking('  ly-anna01 '));
reset role;
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(pg_temp.answer('one')) k),
  array['cancellable', 'createdAt', 'creator', 'endsAt', 'events', 'mails', 'minutes', 'placeKind', 'placeLabel', 'reference', 'resendsLeft',
    'service', 'source', 'startsAt', 'status', 'visitor', 'visitorGone', 'visitorHears'], '5 exactly these fields');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(pg_temp.answer('one') #> '{mails,0}') k),
  array['createdAt', 'delivery', 'dueAt', 'id', 'kind', 'recipient', 'resendable', 'sentAt', 'state'], '5 and these of an e-mail');
select is(pg_temp.answer('one') -> 'visitor', '{"name": "J•••", "email": "j•••@g•••"}'::jsonb, '5 the visitor is masked, and nothing says what else there is');
select ok(pg_temp.answer('one')::text !~* 'weber|gmail|5550001|hinter|krank|geheim|hmac|snapshot|provider|hash', '5 and nothing of them is anywhere else in it');
select is(pg_temp.answer('one') -> 'creator', jsonb_build_object('id', pg_temp.who('mira'), 'username', 'tt-mira', 'timeZone', 'Europe/Berlin'),
  '5 the creator by name');
select is((select array_agg(m ->> 'kind') from jsonb_array_elements(pg_temp.answer('one') -> 'mails') m where m -> 'resendable' = 'true'), array['confirmation'],
  '5 only the visitor''s own e-mail can go out again');
select is((select jsonb_agg(e - 'at' - 'newStartsAt') from jsonb_array_elements(pg_temp.answer('one') -> 'events') e),
  '[{"actor": "visitor", "action": "created", "oldStartsAt": null}]'::jsonb, '5 its history');
select is(jsonb_build_array(pg_temp.answer('one') -> 'resendsLeft', pg_temp.answer('one') -> 'cancellable', pg_temp.answer('one') -> 'visitorGone',
    pg_temp.answer('one') -> 'visitorHears'), '[3, true, null, true]'::jsonb, '5 what the team can still do, and that the visitor would hear of it');
select is(jsonb_build_array(public.admin_booking('LY-PAST06') #> '{visitor,email}', public.admin_booking('LY-PAST06') -> 'visitorHears'), '["p•••@e•••", false]'::jsonb,
  '5 the creator''s own entry: an address, but no e-mail went out, so none would now');
select is(pg_temp.error_of('select public.admin_booking(' || r || ')'), 'P0001 linkyo:notFound', '5 no such booking: ' || r)
  from unnest(array['''LY-ZZZZZZ''', '''''', 'null']) r;

-- ── 6 The second factor, always ─────────────────────────────────────────────────────────────
create temporary table strict_calls (call text);
insert into strict_calls values ('admin_booking_contact(''LY-ANNA01'', ''abuse'')'), ('admin_booking_cancel(''LY-ANNA01'', ''abuse'')'),
  ('admin_booking_find(''jonas@gmail.com'')'), ('admin_bookings_cancel_future(pg_temp.who(''mira''))');
select pg_temp.act('cara');
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:mfaRequired', '6 aal1 is refused although the team''s switch is off: ' || call) from strict_calls;
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2');
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:stepUpRequired', '6 no code in this session: ' || call) from strict_calls;
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 11);
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:stepUpRequired', '6 a code 11 minutes old: ' || call) from strict_calls;
select pg_temp.act('vic', pg_temp.at('vic2'), 'aal2', 1);
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:forbidden', '6 a viewer, whatever the code: ' || call) from strict_calls;
select is(pg_temp.error_of(format('select public.admin_booking_resend(''LY-ANNA02'', %L)', (pg_temp.mail('LY-ANNA02', 'confirmation')).id)), '42501 linkyo:forbidden',
  '6 a viewer resends nothing');
select pg_temp.act('edi', pg_temp.at('edi2'), 'aal2', 1);
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:forbidden', '6 nor does an editor: ' || call) from strict_calls;
select is((select count(*)::int from public.audit_log), 0, '6 a refusal logs nothing');
select is(pg_temp.status_of('LY-ANNA01'), 'confirmed:0', '6 and changes nothing');

-- ── 7 The contact ───────────────────────────────────────────────────────────────────────────
select pg_temp.act('alma', pg_temp.at('alma2'), 'aal2', 9);
select is(pg_temp.error_of('select public.admin_booking_contact(''LY-ANNA01'', ' || r || ')'), 'P0001 linkyo:invalid reason', '7 a reason from the list, never words: ' || r)
  from unnest(array['null', '''''', '''Jonas Weber hat angerufen''']) r;
set local role authenticated;
select is(public.admin_booking_contact('ly-anna01', 'visitor_asked'),
  '{"name": "Jonas Weber", "email": "jonas@gmail.com", "phone": "+49 170 5550001"}'::jsonb,
  '7 name, e-mail and phone; never the address, the note or a reason');
reset role;
select is((select jsonb_agg(jsonb_build_array(l.actor, l.action, l.target, l.target_id, l.details)) from public.audit_log l),
  '[["alma@tt.example", "booking.contact_viewed", "LY-ANNA01", null, {"reason": "visitor_asked"}]]'::jsonb, '7 one entry: who, which booking, why');
select is(pg_temp.error_of('select public.admin_booking_contact(''LY-ZZZZZZ'', ''abuse'')'), 'P0001 linkyo:notFound', '7 no such booking');
insert into public.audit_log (at, actor_id, actor, action) select now() - interval '59 minutes', pg_temp.who('alma'), 'alma@tt.example', 'booking.contact_viewed'
  from generate_series(1, 28);
select is(pg_temp.error_of('select public.admin_booking_contact(''LY-ANNA01'', ''abuse'')'), 'ok', '7 the 30th in an hour');
select is(pg_temp.error_of('select public.admin_booking_contact(''LY-ANNA01'', ''abuse'')'), 'P0001 linkyo:limit team_hour', '7 the 31st is refused');
select is(pg_temp.error_of('select public.admin_booking_find(''jonas@gmail.com'')'), 'ok', '7 another action counts apart');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 1);
select is(pg_temp.error_of('select public.admin_booking_contact(''LY-ANNA01'', ''legal'')'), 'ok', '7 and so does another member');
update public.audit_log set at = now() - interval '61 minutes' where action = 'booking.contact_viewed';
select pg_temp.act('alma', pg_temp.at('alma2'), 'aal2', 1);
select is(pg_temp.error_of('select public.admin_booking_contact(''LY-ANNA01'', ''abuse'')'), 'ok', '7 an hour later it opens again');
delete from public.audit_log;

-- ── 8 Find by address ───────────────────────────────────────────────────────────────────────
select is(pg_temp.error_of('select public.admin_booking_find(' || e || ')'), 'P0001 linkyo:invalid email', '8 no address: ' || e)
  from unnest(array['null', '''''', '''jonas''', '''jonas@gmail''', quote_literal(repeat('a', 250) || '@b.de')]) e;
set local role authenticated;
select pg_temp.keep('found', public.admin_booking_find('  JONAS@gmail.com '));
reset role;
select is((pg_temp.answer('found') ->> 'total') || ' ' || (select string_agg(b ->> 'reference', ' ') from jsonb_array_elements(pg_temp.answer('found') -> 'bookings') b),
  '3 LY-NVA003 LY-ANNA02 LY-ANNA01', '8 all three across two creators, the latest first, whatever the case');
select is(pg_temp.answer('found') #> '{bookings,0}', jsonb_build_object('reference', 'LY-NVA003', 'status', 'confirmed', 'service', 'Termin',
    'startsAt', pg_temp.berlin('2027-03-04 10:00'),
    'creator', jsonb_build_object('id', pg_temp.who('nova'), 'username', 'tt-nova', 'timeZone', 'Europe/Berlin'), 'visitor', '{"name": "J•••", "email": "j•••@g•••"}'::jsonb),
  '8 exactly these fields, masked');
select is(public.admin_booking_find('nobody@example.net'), '{"total": 0, "bookings": []}'::jsonb, '8 nobody');
select is((select jsonb_agg(jsonb_build_array(l.action, l.target, l.target_id, l.details) order by l.id) from public.audit_log l),
  '[["booking.find", "", null, {"count": 3}], ["booking.find", "", null, {"count": 0}]]'::jsonb, '8 the log says how many, never whose');
create function pg_temp.plan_of(statement text) returns text language plpgsql as $$
declare line text; plan text := '';
begin
  for line in execute 'explain ' || statement loop plan := plan || line || chr(10); end loop;
  return plan;
end;
$$;
set local enable_seqscan = off;
select matches(pg_temp.plan_of($$ select 1 from public.bookings b where b.visitor_email is not null and lower(b.visitor_email::text) = 'jonas@gmail.com' $$),
  'bookings_visitor_address', '8 the search reads the index');
reset enable_seqscan;
delete from public.audit_log;

-- ── 9 Resend ────────────────────────────────────────────────────────────────────────────────
-- No fresh code is asked for: the code is 45 minutes old.
select pg_temp.act('alma', pg_temp.at('alma2'), 'aal2', 45);
create function pg_temp.resend(reference text, mail uuid) returns text language sql as $$
  select pg_temp.error_of(format('select public.admin_booking_resend(%L, %L)', reference, mail));
$$;
select set_config('test.failed', (pg_temp.mail('LY-ANNA02', 'confirmation')).id::text, true);
set local role authenticated;
select pg_temp.keep('resent', public.admin_booking_resend('LY-ANNA02', current_setting('test.failed')::uuid));
reset role;
select is(pg_temp.answer('resent'), jsonb_build_object('notifications', jsonb_build_array(jsonb_build_object('id', current_setting('test.failed'),
  'kind', 'confirmation', 'recipient', 'visitor'))), '9 the same row, for the route to claim');
select is((select jsonb_build_array(m.state, m.attempts, m.claim, m.last_error, m.snapshot #>> '{booking,reference}') from pg_temp.mail('LY-ANNA02', 'confirmation') m),
  '["queued", 0, null, null, "LY-ANNA02"]'::jsonb, '9 it is queued again, unclaimed, with what the e-mail needs');
select is((select array_agg(e.actor || ' ' || e.action order by e.id) from public.booking_events e where e.booking_id = pg_temp.at('LY-ANNA02')),
  array['visitor created', 'team resent'], '9 the history says the team did it');
select is((select jsonb_agg(jsonb_build_array(l.action, l.target, l.target_id, l.details)) from public.audit_log l),
  jsonb_build_array(jsonb_build_array('booking.resend', 'LY-ANNA02', pg_temp.who('mira'), '{"kind": "confirmation"}'::jsonb)), '9 and the log which kind');
select is(public.admin_booking('LY-ANNA02') -> 'resendsLeft', '2'::jsonb, '9 two are left today');
select is(pg_temp.resend('LY-ANNA01', current_setting('test.failed')::uuid), 'P0001 linkyo:notFound', '9 a row of another booking');
select is(pg_temp.resend('LY-ANNA02', (pg_temp.mail('LY-ANNA02', 'owner_new')).id), 'P0001 linkyo:notFound', '9 the creator''s own copy');
select is(pg_temp.resend('LY-ANNA01', (pg_temp.mail('LY-ANNA01', 'reminder')).id), 'P0001 linkyo:invalid kind', '9 a reminder');
select is(pg_temp.resend('LY-ZZZZZZ', current_setting('test.failed')::uuid), 'P0001 linkyo:notFound', '9 no such booking');
savepoint unknown;
update public.booking_notifications set state = 'unknown', last_error = 'list_failed' where id = (pg_temp.mail('LY-ANNA01', 'confirmation')).id;
select is(pg_temp.resend('LY-ANNA01', (pg_temp.mail('LY-ANNA01', 'confirmation')).id), 'P0001 linkyo:state unknown', '9 one that may have gone out');
rollback to unknown;
-- A request that was accepted or declined keeps its sequence: "your request is waiting" must not go out again.
create function pg_temp.can_resend(reference text) returns text[] language sql as $$
  select coalesce(array_agg(m ->> 'kind' order by m ->> 'kind'), '{}') from jsonb_array_elements(public.admin_booking(reference) -> 'mails') m where m -> 'resendable' = 'true';
$$;
select is(pg_temp.can_resend('LY-REK005'), array['request_received'], '9 a request that waits: its first e-mail');
select set_config('test.request', (pg_temp.mail('LY-REK005', 'request_received')).id::text, true);
savepoint accepted;
update public.bookings set status = 'confirmed', confirmed_at = public.booking_clock(), expires_at = null where id = pg_temp.at('LY-REK005');
select is(pg_temp.can_resend('LY-REK005'), '{}'::text[], '9 accepted: that e-mail is no longer offered');
select is(pg_temp.resend('LY-REK005', current_setting('test.request')::uuid), 'P0001 linkyo:state', '9 nor taken');
rollback to accepted;
-- Declined by the creator, or lapsed on its own: sent once more, each still says which.
create function pg_temp.sent_again(reference text) returns jsonb language plpgsql as $$
begin
  update public.booking_notifications set state = 'sent', snapshot = '{}', sent_at = public.booking_clock(), finished_at = public.booking_clock()
    where id = (pg_temp.mail(reference, 'declined')).id;
  if pg_temp.resend(reference, (pg_temp.mail(reference, 'declined')).id) <> 'ok' then return '"refused"'; end if;
  return coalesce((pg_temp.mail(reference, 'declined')).snapshot -> 'reason', 'null');
end;
$$;
savepoint declined;
update public.bookings set status = 'declined', expires_at = null where id = pg_temp.at('LY-REK005');
insert into public.booking_events (booking_id, profile_id, at, actor, action) values (pg_temp.at('LY-REK005'), pg_temp.who('nova'), public.booking_clock(), 'owner', 'declined');
select public.booking_notify((select b from public.bookings b where b.id = pg_temp.at('LY-REK005')), 'declined', 'visitor', public.booking_clock(), null, 0, '{"reason": "owner"}');
select is(pg_temp.can_resend('LY-REK005'), array['declined'], '9 declined: the answer can go again, the first e-mail cannot');
select is(pg_temp.resend('LY-REK005', current_setting('test.request')::uuid), 'P0001 linkyo:state', '9 not even when asked for by its id');
select is(pg_temp.sent_again('LY-REK005'), 'null'::jsonb, '9 the creator declined: the e-mail says so');
rollback to declined;
savepoint lapsed;
select set_config('test.clock', (b.expires_at + interval '1 minute')::text, true) from public.bookings b where b.id = pg_temp.at('LY-REK005');
select is(public.booking_expire_due(pg_temp.who('nova'), public.booking_clock()), 1, '9 nobody answered in time');
select is(pg_temp.sent_again('LY-REK005'), '"lapsed"'::jsonb, '9 it lapsed: the e-mail says that, not that the creator declined');
rollback to lapsed;
select is(pg_temp.resend('LY-ANNA02', current_setting('test.failed')::uuid), 'ok', '9 resend ' || i) from generate_series(2, 3) i;
select is(pg_temp.resend('LY-ANNA02', current_setting('test.failed')::uuid), 'P0001 linkyo:limit resend', '9 the fourth of a day is refused, whoever asked');
update public.profiles set status = 'suspended' where id = pg_temp.who('mira');
select is(pg_temp.resend('LY-ANNA01', (pg_temp.mail('LY-ANNA01', 'confirmation')).id), 'ok', '9 a suspended creator''s visitor still gets their e-mail');
update public.profiles set status = 'active' where id = pg_temp.who('mira');
insert into public.booking_limits (key, profile_id, scope, at) select pg_temp.hex('global:jonas@gmail.com'), pg_temp.who('mira'), 'booking_email', public.booking_clock()
  from generate_series(1, 10);
select is(pg_temp.resend('LY-NVA003', (pg_temp.mail('LY-NVA003', 'confirmation')).id), 'P0001 linkyo:limit email', '9 an address''s ten e-mails a day hold for the team too');
delete from public.audit_log;

-- ── 10 Cancel one ───────────────────────────────────────────────────────────────────────────
select pg_temp.act('alma', pg_temp.at('alma2'), 'aal2', 1);
select is(pg_temp.error_of('select public.admin_booking_cancel(''LY-ANNA01'', ''Kein Bock'')'), 'P0001 linkyo:invalid reason', '10 a reason from the list');
create function pg_temp.kinds(answer jsonb) returns text language sql as $$
  select coalesce(string_agg((n ->> 'kind') || ':' || (n ->> 'recipient'), ' '), '') from jsonb_array_elements(answer -> 'notifications') n;
$$;
-- Jonas has had his ten e-mails today: cancelled all the same, without his.
select pg_temp.keep('over', public.admin_booking_cancel('LY-NVA003', 'abuse'));
select is(jsonb_build_array(pg_temp.answer('over') - 'notifications', pg_temp.kinds(pg_temp.answer('over'))),
  '[{"reference": "LY-NVA003", "status": "cancelled_owner", "mailed": false}, "owner_cancelled:owner"]'::jsonb, '10 over the address''s cap: cancelled, mailed: false');
delete from public.booking_limits where key = pg_temp.hex('global:jonas@gmail.com');
set local role authenticated;
select pg_temp.keep('anna', public.admin_booking_cancel('ly-anna01', 'creator_asked'));
reset role;
select is(jsonb_build_array(pg_temp.answer('anna') - 'notifications', pg_temp.kinds(pg_temp.answer('anna'))),
  '[{"reference": "LY-ANNA01", "status": "cancelled_owner", "mailed": true}, "cancelled:visitor owner_cancelled:owner"]'::jsonb, '10 cancelled: the visitor and the creator');
select is(pg_temp.status_of('LY-ANNA01'), 'cancelled_owner:1', '10 sequence + 1, so the calendar entries go');
select is((select jsonb_agg(jsonb_build_array(n.kind, n.snapshot ->> 'reason', n.sequence, n.claim) order by n.kind) from public.booking_notifications n
    where n.booking_id = pg_temp.at('LY-ANNA01') and n.state = 'queued'),
  '[["cancelled", "owner", 1, null], ["owner_cancelled", "team", 1, null]]'::jsonb, '10 the creator asked, so the visitor reads their name; the reminder is off');
select pg_temp.keep('rek', public.admin_booking_cancel('LY-REK005', 'visitor_asked'));
select is((pg_temp.mail('LY-REK005', 'cancelled')).snapshot ? 'reason', false, '10 for any other reason the visitor''s e-mail names nobody');
select is(jsonb_build_array(public.admin_booking_cancel('LY-HAD004', 'legal')), '[{"reference": "LY-HAD004", "status": "cancelled_owner", "mailed": false, "notifications": []}]'::jsonb,
  '10 a hold ends without an e-mail');
select is(pg_temp.error_of('select public.admin_booking_cancel(''LY-ANNA01'', ''abuse'')'), 'P0001 linkyo:state', '10 a cancelled one stays cancelled');
select is(pg_temp.error_of('select public.admin_booking_cancel(''LY-PAST06'', ''abuse'')'), 'P0001 linkyo:state', '10 one that is over too');
select is(pg_temp.error_of('select public.admin_booking_cancel(''LY-ZZZZZZ'', ''abuse'')'), 'P0001 linkyo:notFound', '10 no such booking');
select is((select array_agg(l.target || ' ' || (l.details ->> 'reason') order by l.id) from public.audit_log l where l.action = 'booking.cancel'),
  array['LY-NVA003 abuse', 'LY-ANNA01 creator_asked', 'LY-REK005 visitor_asked', 'LY-HAD004 legal'], '10 each is one entry: reference and reason');
select is((select count(*)::int from public.booking_events e where e.actor = 'team' and e.action = 'cancelled'), 4, '10 and one line in its history');
select is((select array_agg(m ->> 'kind') from jsonb_array_elements(public.admin_booking('LY-ANNA01') -> 'mails') m where m -> 'resendable' = 'true'), array['cancelled'],
  '10 now only the cancellation can go out again');
select is(public.admin_booking('LY-ANNA01') -> 'cancellable', 'false'::jsonb, '10 and nothing is left to cancel');
delete from public.audit_log;

-- ── 11 The bookings as something the team can hide ──────────────────────────────────────────
select pg_temp.book('mira', 'LY-NEW008', '2027-03-06 10:00', 'Lea Lang', 'lea@example.net');
select pg_temp.book('mira', 'LY-NEW009', '2027-03-07 10:00', 'Mia Mond', 'mia@example.net', '{"escalate": true}');
select is(public.admin_moderation_target(pg_temp.who('mira')) -> 'blocks' -> -1,
  '{"id": "profile.bookings", "type": "bookings", "label": "Buchungen", "visible": true, "hidden": false}'::jsonb, '11 the bookings are the last row');
select ok(not public.admin_moderation_target(pg_temp.who('ben')) -> 'blocks' @> '[{"id": "profile.bookings"}]', '11 not for an account that never opened them');
create function pg_temp.decide(name text, decision text, target text default null) returns text language sql as $$
  select pg_temp.error_of(format('select public.admin_moderate(%L, %L, ''Fixture: a reason long enough.'', ''terms'', %L)', pg_temp.who(name), decision, target));
$$;
select is(pg_temp.decide('ben', 'hide_block', 'profile.bookings'), 'P0001 linkyo:blockNotFound', '11 and there is nothing to hide');
select is(pg_temp.decide('mira', 'hide_block', 'bookings'), 'ok', '11 Mira''s own block "bookings" is hidden as a block');
select ok(not public.booking_hidden(pg_temp.who('mira')) and public.booking_offer('tt-mira') -> 'offer' <> 'null'::jsonb, '11 and her bookings stay open');
select is(pg_temp.decide('mira', 'hide_block', 'profile.bookings'), 'ok', '11 her bookings are hidden');
select is((select d.block_label from public.moderation_decisions d where d.profile_id = pg_temp.who('mira') and d.block_id = 'profile.bookings'), 'Buchungen', '11 by their label');
select is(public.booking_offer('tt-mira'), '{"offer": null, "hours": null}'::jsonb, '11 the offer is closed at once');
select is(public.admin_moderation_target(pg_temp.who('mira')) -> 'blocks' -> -1 -> 'hidden', 'true'::jsonb, '11 the target says so');
select is(jsonb_build_array(a -> 'hidden', a -> 'stopped'), '[true, true]'::jsonb, '11 and so do the account''s bookings') from public.admin_bookings_account(pg_temp.who('mira')) a;
select is(pg_temp.decide('mira', 'hide_block', 'profile.bookings'), 'P0001 linkyo:alreadyDone', '11 not twice');
select is(array[pg_temp.status_of('LY-ANNA02'), pg_temp.status_of('LY-NEW008')], array['confirmed:0', 'confirmed:0'], '11 what is booked stands: hiding cancels nothing');

-- ── 12 Cancel the future bookings of a stopped account ──────────────────────────────────────
create function pg_temp.cancel_future(customer uuid) returns text language sql as $$
  select pg_temp.error_of(format('select public.admin_bookings_cancel_future(%L)', customer));
$$;
select is(pg_temp.cancel_future(pg_temp.who('nova')), 'P0001 linkyo:state notStopped', '12 only while the team has stopped the account');
select is(pg_temp.cancel_future(pg_temp.who('alma')), 'P0001 linkyo:notYourself', '12 never one''s own');
select is(pg_temp.cancel_future(gen_random_uuid()), 'P0001 linkyo:notFound', '12 nobody');
delete from public.audit_log;
set local role authenticated;
select pg_temp.keep('stopped', public.admin_bookings_cancel_future(pg_temp.who('mira')));
reset role;
select is(pg_temp.answer('stopped'), '{"cancelled": 2}'::jsonb, '12 two appointments (the hold is none)');
select ok((select strpos(p.prosrc, 'for update') between 1 and strpos(p.prosrc, 'booking_stopped(') from pg_proc p
    where p.oid = 'public.admin_bookings_cancel_future(uuid)'::regprocedure), '12 whether the account is stopped is asked under its lock');
select is(array[pg_temp.status_of('LY-ANNA02'), pg_temp.status_of('LY-NEW008'), pg_temp.status_of('LY-NEW009')], array['cancelled_owner:1', 'cancelled_owner:1', 'expired:0'],
  '12 cancelled, and the hold ended');
select is((select jsonb_agg(jsonb_build_array(n.kind, n.recipient, n.snapshot ->> 'reason', n.claim) order by n.due_at, n.id) from public.booking_notifications n
    where n.booking_id in (pg_temp.at('LY-ANNA02'), pg_temp.at('LY-NEW008'), pg_temp.at('LY-NEW009')) and n.state = 'queued'),
  '[["cancelled", "visitor", "moderation", null], ["cancelled", "visitor", "moderation", null]]'::jsonb, '12 one e-mail per visitor, unclaimed: for the job');
select is((select array_agg(b.reference || ' ' || (n.snapshot::text = (public.booking_snapshot(b, 'cancelled', 'visitor') || '{"reason": "moderation"}')::text) order by b.reference)
    from public.booking_notifications n join public.bookings b on b.id = n.booking_id where b.profile_id = pg_temp.who('mira') and n.state = 'queued'
      and n.kind = 'cancelled' and n.snapshot ->> 'reason' = 'moderation'), array['LY-ANNA02 true', 'LY-NEW008 true'],
  '12 written together, each snapshot is byte for byte what booking_snapshot() makes of its booking');
select is((select jsonb_agg(jsonb_build_array(l.action, l.target, l.target_id, l.details)) from public.audit_log l),
  jsonb_build_array(jsonb_build_array('booking.cancel_future', 'tt-mira', pg_temp.who('mira'), '{"count": 2}'::jsonb)), '12 one entry with the count');
select is(public.admin_bookings_cancel_future(pg_temp.who('mira')) -> 'cancelled', '0'::jsonb, '12 a second time there is nothing');
select is((select count(*)::int from public.audit_log l where l.action = 'booking.cancel_future'), 1, '12 and nothing to log');
select is(public.admin_bookings_account(pg_temp.who('mira')) -> 'upcoming', '0'::jsonb, '12 none is ahead');
select is(pg_temp.error_of(format('select public.admin_lift_moderation(%L, ''Fixture: a reason long enough.'')', (select d.id from public.moderation_decisions d
    where d.profile_id = pg_temp.who('mira') and d.block_id = 'profile.bookings'))), 'ok', '12 the decision is lifted');
select ok(public.booking_offer('tt-mira') -> 'offer' <> 'null'::jsonb and pg_temp.status_of('LY-ANNA02') = 'cancelled_owner:1', '12 the offer opens again; no booking comes back');
select is(public.admin_bookings_account(pg_temp.who('mira')) -> 'stopped', 'false'::jsonb, '12 and the account is no longer stopped');
select is(pg_temp.decide('nova', 'unpublish'), 'ok', '12 a page taken offline');
select is(jsonb_build_array(a -> 'hidden', a -> 'stopped'), '[false, true]'::jsonb, '12 hides no bookings but stops them') from public.admin_bookings_account(pg_temp.who('nova')) a;
select is(pg_temp.cancel_future(pg_temp.who('nova')), 'ok', '12 is a stop');
select is(pg_temp.decide('ben', 'suspend'), 'ok', '12 a suspended account');
select is(pg_temp.cancel_future(pg_temp.who('ben')), 'ok', '12 is one too, also without bookings');

-- ── 13 A visitor whose details are gone ─────────────────────────────────────────────────────
select public.booking_forget(array[pg_temp.at('LY-ANNA01')], 'visitor', public.booking_clock());
update public.bookings set visitor_name = null, visitor_email = null, visitor_phone = null, visitor_address = null, visitor_note = null, cancel_reason = null,
  email_hmac = null, email_global_hmac = null where id = pg_temp.at('LY-NVA003');
select is((select array_agg((public.admin_booking(r) ->> 'visitorGone') || ' ' || (public.admin_booking(r) ->> 'visitor' is null) || ' ' || (public.admin_booking(r) ->> 'service'))
    from unnest(array['LY-ANNA01', 'LY-NVA003']) r), array['forgotten true Termin', 'retention true Termin'], '13 the booking stays, the visitor does not, and why');
select ok(not public.admin_booking('LY-ANNA01') -> 'mails' @> '[{"resendable": true}]', '13 nothing can be sent to them any more');
select is(pg_temp.error_of('select public.admin_booking_contact(' || quote_literal(r) || ', ''legal'')'), 'P0001 linkyo:state gone', '13 nor shown: ' || r)
  from unnest(array['LY-ANNA01', 'LY-NVA003']) r;
select is((select count(*)::int from public.audit_log l where l.action = 'booking.contact_viewed'), 0, '13 nothing was shown, nothing is logged');
select is(public.admin_booking_find('jonas@gmail.com') -> 'total', '1'::jsonb, '13 the search finds the one that still holds the address');
delete from public.bookings where id = pg_temp.at('LY-ANNA01');
select is(pg_temp.error_of('select public.admin_booking(''LY-ANNA01'')'), 'P0001 linkyo:notFound', '13 a purged booking is not there');

-- ── 14 The account goes before the job ran ──────────────────────────────────────────────────
-- Mira is open again (12). One more booking the team cancels, one that still stands; then her account is deleted.
select pg_temp.act('alma', pg_temp.at('alma2'), 'aal2', 1);
select pg_temp.book('mira', 'LY-END010', '2027-03-08 10:00', 'Nia Nord', 'nia@example.net');
select pg_temp.book('mira', 'LY-END011', '2027-03-09 10:00', 'Ole Ost', 'ole@example.net');
select is(public.admin_booking_cancel('LY-END010', 'abuse') -> 'mailed', 'true'::jsonb, '14 one is cancelled, its e-mail waits');
-- Two requests nobody will confirm any more: one lapsed, one the creator declined. Their e-mails wait for the job as well.
select pg_temp.book('mira', 'LY-END015', '2027-03-15 10:00', 'Lina Lapp', 'lina@example.net');
select pg_temp.book('mira', 'LY-END016', '2027-03-16 10:00', 'Dora Dorn', 'dora@example.net');
update public.bookings set status = 'requested', confirmed_at = null, expires_at = public.booking_clock() - interval '1 minute' where id = pg_temp.at('LY-END015');
update public.bookings set status = 'requested', confirmed_at = null, expires_at = public.booking_clock() + interval '1 day' where id = pg_temp.at('LY-END016');
select is(public.booking_expire_due(pg_temp.who('mira'), public.booking_clock()), 1, '14 one lapsed');
select ok(public.booking_owner_decide(pg_temp.who('mira'), pg_temp.at('LY-END016'), false, 'Leider ausgebucht') is not null, '14 the other was declined');
delete from auth.users where id = pg_temp.who('mira');
select is((select count(*)::int from public.bookings b where b.profile_id = pg_temp.who('mira')), 0, '14 her bookings went with the account');
select is((select jsonb_agg(jsonb_build_array(n.snapshot #>> '{booking,reference}', n.sequence, n.snapshot ->> 'reason', n.snapshot #>> '{visitor,email}' is not null)
      order by n.snapshot #>> '{booking,reference}') from public.booking_notifications n
    where n.profile_id = pg_temp.who('mira') and n.recipient = 'visitor' and n.state = 'queued' and n.kind = 'cancelled'),
  '[["LY-ANNA02", 1, "account_deleted", true], ["LY-END010", 1, "account_deleted", true], ["LY-END011", 1, "account_deleted", true],
    ["LY-NEW008", 1, "account_deleted", true]]'::jsonb, '14 every visitor still hears of it, once, with no link to a booking that is gone');
select is((select count(*)::int from public.booking_notifications n where n.profile_id = pg_temp.who('mira') and n.state = 'queued'
    and not (n.recipient = 'visitor' and n.kind in ('cancelled', 'declined'))), 0, '14 every other e-mail of the account is superseded');
-- A request that is over keeps its own words (lapsed, or declined with the creator's message), and offers no link either.
select is((select jsonb_agg(jsonb_build_array(n.snapshot #>> '{booking,reference}', n.snapshot ->> 'reason', n.snapshot ->> 'message', n.snapshot -> 'accountDeleted', n.snapshot #>> '{visitor,email}')
      order by n.snapshot #>> '{booking,reference}') from public.booking_notifications n
    where n.profile_id = pg_temp.who('mira') and n.state = 'queued' and n.kind = 'declined'),
  '[["LY-END015", "lapsed", null, true, "lina@example.net"], ["LY-END016", "owner", "Leider ausgebucht", true, "dora@example.net"]]'::jsonb,
  '14 and whoever only asked still hears that nothing comes of it');

-- The e-mails are written in one statement, the account's part read once. What each row must be is what the loop of
-- 20261220100000_bookings.sql made: booking_notify()'s values with booking_snapshot() of that booking. This trigger fires
-- before the real one (triggers of one event go by name) and keeps them, at the moment of the deletion itself: in the
-- cascade from auth.users the account's address is already gone.
create temporary table expected (path text, booking uuid, notification jsonb);
grant all on expected to public;
create function pg_temp.expect_cancellations() returns trigger language plpgsql as $$
declare
  b public.bookings;
  moment timestamptz := public.booking_clock();
  -- The one thing the loop did not do: the soonest appointment is written, and so sent, first.
  place integer := 0;
begin
  for b in select * from public.bookings x where x.profile_id = old.id and x.status in ('requested', 'confirmed') and x.starts_at > moment
      and x.visitor_email is not null order by x.starts_at loop
    if public.booking_mailed(b.id) then
      b.sequence := b.sequence + 1;
      b.status := 'cancelled_owner';
      b.cancelled_at := moment;
      insert into expected values (current_setting('test.path'), b.id, jsonb_build_object('profile_id', b.profile_id, 'kind', 'cancelled', 'recipient', 'visitor',
        'sequence', b.sequence, 'nth', 0, 'due_at', moment, 'expires_at', b.ends_at, 'state', 'queued', 'delivery', null, 'attempts', 0, 'claim', null,
        'claimed_until', null, 'snapshot', public.booking_snapshot(b, 'cancelled', 'visitor') || '{"reason": "account_deleted"}',
        'created_at', moment + place * interval '1 microsecond'));
      place := place + 1;
    end if;
  end loop;
  return old;
end;
$$;
create trigger aa_expected before delete on public.profiles for each row execute function pg_temp.expect_cancellations();
-- Nova: a published copy with another name, a complete legal notice, her own proven address, discreet e-mails; a request
-- and a confirmed booking with every detail, one of her own entries whose visitor never had an e-mail, and one that is over.
update public.moderation_decisions set lifted_at = now() where profile_id = pg_temp.who('nova') and lifted_at is null;
update public.booking_settings set enabled = true, approval = 'auto', notify_email = 'praxis@nova.example', notify_email_verified_at = now(), reply_to_visible = true,
  discreet_emails = true, policy = 'Bitte pünktlich', payment_note = 'Bar vor Ort' where profile_id = pg_temp.who('nova');
insert into public.site_releases (profile_id, page, theme) select s.profile_id, jsonb_set(s.page, '{profile,displayName}', '"Nova im Netz"'), s.theme from public.sites s
  where s.profile_id = pg_temp.who('nova');
select pg_temp.book('nova', 'LY-ACC012', '2027-03-10 10:00', 'Uwe Ü. "Ohm"', 'uwe@example.net', '{"phone": "+49 170 5550002", "note": "Zeile 1\nZeile 2", "locale": "ar"}');
update public.bookings set place_kind = 'visit', visitor_address = 'Hof 4, 10999 Berlin', price_mode = 'fixed', price_cents = 4900 where id = pg_temp.at('LY-ACC012');
select pg_temp.book('nova', 'LY-ACC013', '2027-03-11 10:00', 'Vera Volt', 'vera@example.net', '{"locale": "en"}');
update public.bookings set status = 'requested', confirmed_at = null, sequence = 3, expires_at = public.booking_clock() + interval '1 day' where id = pg_temp.at('LY-ACC013');
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label, starts_at, ends_at,
    status, source, visitor_name, visitor_email, idempotency_key, request_hash)
  select 'LY-ACC014', pg_temp.who('nova'), 'Direkt', 60, 'free', 'EUR', 'studio', 'Studio', pg_temp.berlin('2027-03-12 10:00'), pg_temp.berlin('2027-03-12 11:00'),
    'confirmed', 'owner', 'Willi West', 'willi@example.net', gen_random_uuid(), repeat('0', 64);
/** What the account's deletion had to write, and every row it wrote; the deletion itself is taken back. */
create function pg_temp.deleted(path text, statement text) returns table (expected_rows jsonb, written_rows jsonb) language plpgsql as $$
declare
  before uuid[] := array(select n.id from public.booking_notifications n);
begin
  perform set_config('test.path', path, true);
  begin
    execute statement;
    expected_rows := (select jsonb_agg(e.notification order by e.booking) from expected e where e.path = deleted.path);
    written_rows := (select jsonb_agg(to_jsonb(n) - array['id', 'booking_id', 'dedupe_key', 'provider_id', 'last_error', 'permanent', 'sent_at', 'finished_at', 'attempted_at',
          'unsettled_at', 'settle_looks', 'previous_provider_ids', 'sent_subject'] order by n.snapshot #>> '{booking,id}')
      from public.booking_notifications n where n.id <> all (before));
    raise exception 'back' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  return next;
end;
$$;
create temporary table deletions as select v.path, d.* from (values ('profile', 'delete from public.profiles where id = pg_temp.who(''nova'')'),
  ('cascade', 'delete from auth.users where id = pg_temp.who(''nova'')')) v(path, statement) cross join lateral pg_temp.deleted(v.path, v.statement) d;
select is(array_agg(jsonb_array_length(d.expected_rows) order by d.path), array[2, 2], '14 two of her visitors have to hear of it, on either path') from deletions d;
select is(d.written_rows, d.expected_rows, '14 written in one statement, every row is what one booking at a time made, by the ' || d.path) from deletions d;
select ok(d.written_rows::text = d.expected_rows::text, '14 byte for byte: ' || d.path) from deletions d;
select is(d.written_rows #> '{0,snapshot,owner}', '{"username": "tt-nova", "displayName": "Nova im Netz", "email": "praxis@nova.example", "locale": "de",
    "timeZone": "Europe/Berlin", "discreet": true, "replyTo": "praxis@nova.example", "policy": "Bitte pünktlich", "paymentNote": "Bar vor Ort", "cancelUntilMinutes": 1440,
    "legal": {"name": "Nova Muster", "address": "Musterstraße 1, 10115 Berlin", "email": "nova@tt.example"}}'::jsonb, '14 with the account''s part whole: ' || d.path) from deletions d;
-- Without a proven address of her own the snapshot falls back to the account's, which the cascade has already deleted.
update public.booking_settings set notify_email_verified_at = null where profile_id = pg_temp.who('nova');
delete from expected;
select is(array[d.written_rows #>> '{0,snapshot,owner,email}', d.written_rows::text], array[case v.path when 'profile' then 'nova@tt.example' end, d.expected_rows::text],
    '14 the account''s address while it is there: ' || v.path)
  from (values ('profile', 'delete from public.profiles where id = pg_temp.who(''nova'')'), ('cascade', 'delete from auth.users where id = pg_temp.who(''nova'')')) v(path, statement)
  cross join lateral pg_temp.deleted(v.path, v.statement) d;
drop trigger aa_expected on public.profiles;
-- The conflict rule of booking_notify(): a row with the same key is written anew, never twice.
select public.booking_notify_cancelled(array(select b from public.bookings b where b.profile_id = pg_temp.who('nova')), public.booking_clock(), 'moderation');
create temporary table first_time as select n.id, n.snapshot from public.booking_notifications n where n.booking_id = pg_temp.at('LY-ACC012') and n.kind = 'cancelled';
update public.booking_notifications n set state = 'sent', delivery = 'delivered', attempts = 2, provider_id = 'p', sent_at = now(), finished_at = now(), snapshot = '{}'
  where n.id = (select f.id from first_time f);
select public.booking_notify_cancelled(array(select b from public.bookings b where b.profile_id = pg_temp.who('nova')), public.booking_clock(), 'moderation');
select is((select jsonb_agg(jsonb_build_array(n.id, n.state, n.delivery, n.attempts, n.provider_id, n.sent_at, n.finished_at, n.claim, n.snapshot)) from public.booking_notifications n
    where n.booking_id = pg_temp.at('LY-ACC012') and n.kind = 'cancelled'),
  (select jsonb_build_array(jsonb_build_array(f.id, 'queued', null, 0, null, null, null, null, f.snapshot)) from first_time f), '14 written twice, it is one row, queued again');
select lives_ok($$ select public.booking_notify_cancelled('{}', now(), 'moderation') $$, '14 and for no booking nothing is written');
-- The job sends them one at a time, a few hundred over several runs: whoever's appointment is soonest hears of it first.
delete from public.booking_notifications;
insert into public.bookings (reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label, starts_at, ends_at,
    status, source, visitor_name, visitor_email, idempotency_key, request_hash, confirmed_at)
  select 'LY-QRE' || lpad(g::text, 3, '0'), pg_temp.who('ben'), 'Direkt', 30, 'free', 'EUR', 'studio', 'Studio', pg_temp.berlin('2027-04-01 08:00') + g * interval '1 hour',
    pg_temp.berlin('2027-04-01 08:30') + g * interval '1 hour', 'confirmed', 'visitor', 'Gast', 'gast' || g || '@example.net', gen_random_uuid(), repeat('0', 64), now()
  from generate_series(1, 60) g order by md5(g::text);
insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at, snapshot, state, sent_at, finished_at)
  select b.id, b.profile_id, 'confirmation', 'visitor', 0, 0, now(), b.starts_at, '{}', 'sent', now(), now() from public.bookings b where b.profile_id = pg_temp.who('ben');
select is(public.booking_cancel_all_future(pg_temp.who('ben'), 'moderation'), 60, '14 sixty at once');
create temporary table told (nth serial, reference text);
do $$
begin
  for round in 1..12 loop
    insert into told (reference) select min(c.snapshot #>> '{booking,reference}') from public.booking_notifications_claim(5, 60, false) c;
  end loop;
end;
$$;
select is((select array_agg(t.reference order by t.nth) from told t), array(select 'LY-QRE' || lpad(g::text, 3, '0') from generate_series(1, 56, 5) g),
  '14 the job takes them five at a time, the soonest appointments first');

-- ── 15 The activity log, read by every role ─────────────────────────────────────────────────
select is_empty($$ select 1 from public.audit_log l where l.target || l.details::text ~* 'gmail|weber|555000|hinter|lea|mia|mond|lang|nia|nord|ole|ost@|uwe|vera' $$, '15 no visitor is in the log');
select is((select l.action from public.audit_log l order by l.at desc, l.id desc limit 1), 'booking.cancel', '15 its newest entry is one of the bookings''');
select pg_temp.act('edi');
set local role authenticated;
select is((select count(*)::int from public.audit_log l where l.action like 'booking.%'), 0, '15 an editor reads none of the bookings'' entries');
select cmp_ok((select count(*)::int from public.audit_log l), '>', 0, '15 and the others as before');
select is((select count(*)::int from jsonb_array_elements(public.admin_activity(1000)) e where e ->> 'action' like 'booking.%'), 0, '15 nor through the console''s function');
select is(jsonb_array_length(public.admin_activity(1)), 1, '15 whose limit counts what the editor may see');
reset role;
select pg_temp.act('vic');
set local role authenticated;
select cmp_ok((select count(*)::int from public.audit_log l where l.action like 'booking.%'), '>', 0, '15 a viewer reads them');
select is(public.admin_activity(1) #>> '{0,action}', 'booking.cancel', '15 both ways');
reset role;

select * from finish();
rollback;
