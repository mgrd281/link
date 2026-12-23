-- The owner's System card (20261224120000_system_state.sql). Rows of other tests and local jobs are removed first; all of it
-- in one rolled-back transaction.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'sy-owner@example.com', '{"username":"sy-owner"}'),
  ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'sy-admin@example.com', '{"username":"sy-admin"}'),
  ('00000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'sy-editor@example.com', '{"username":"sy-editor"}'),
  ('00000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'sy-viewer@example.com', '{"username":"sy-viewer"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'sy-kalle@example.com', '{"username":"sy-kalle"}'),
  ('00000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'sy-mona@example.com', '{"username":"sy-mona"}'),
  ('00000000-0000-4000-8000-0000000000b3', 'authenticated', 'authenticated', 'sy-lena@example.com', '{"username":"sy-lena"}');
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u
  where u.email ~ '^sy-(owner|admin|editor|viewer)@';
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'sy-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;

-- ── 1–5 Rights and shape ────────────────────────────────────────────────────────────────────
select ok(has_function_privilege('authenticated', 'public.admin_system_state()', 'execute')
  and not has_function_privilege('anon', 'public.admin_system_state()', 'execute')
  and not has_function_privilege('service_role', 'public.admin_system_state()', 'execute'), '1 for signed-in accounts only');
select ok(p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig), '1 stable, security definer, empty search_path')
  from pg_proc p where p.oid = 'public.admin_system_state()'::regprocedure;
create function pg_temp.refused(who text, why text) returns text language plpgsql as $$
begin
  perform pg_temp.act(who);
  return extensions.is(pg_temp.error_of('select public.admin_system_state()'), '42501 linkyo:forbidden', why || ' ' || who);
end;
$$;
select pg_temp.refused(w, '2 refused:') from unnest(array['kalle', 'viewer', 'editor', 'admin']) w;
savepoint granted;
insert into public.role_permissions (role, permission) values ('admin', 'team.manage');
select pg_temp.refused('admin', '3 still refused with team.manage:');
rollback to granted;

delete from public.booking_heartbeat;
delete from public.client_errors;
delete from cron.job_run_details;
delete from public.bookings;
delete from public.booking_notifications;
select pg_temp.act('owner');
select is((select array_agg(k order by k) from jsonb_object_keys(public.admin_system_state()) k),
  array['at', 'calendars', 'clientErrors', 'cron', 'has', 'heartbeats', 'outbox', 'v'], '4 exactly these parts');
select ok((public.admin_system_state() ->> 'v')::int = 1 and (public.admin_system_state() ->> 'at')::timestamptz = now(), '4 version and clock');
select is(public.admin_system_state() -> 'has', '{"reports": true, "statistics": true, "publishing": true, "tourDates": true, "bookings": true, "calendars": true, "clientErrors": true}'::jsonb, '5 every migration is there');
select is(public.admin_system_state() -> 'heartbeats', '[]'::jsonb, '5 no job ran yet: an empty list, not null');
select is(public.admin_system_state() -> 'outbox', '{"queued": 0, "due": 0, "oldestDueAt": null, "retrying": 0, "maxAttempts": 0,
  "day": {"sent": 0, "delivered": 0, "undeliverable": 0, "failed": 0, "expired": 0, "unknown": 0},
  "week": {"sent": 0, "delivered": 0, "undeliverable": 0, "failed": 0, "expired": 0, "unknown": 0}}'::jsonb, '5 an empty outbox');

-- ── 6 Heartbeats ────────────────────────────────────────────────────────────────────────────
select public.booking_heartbeat_beat('bookings-parity', false), public.booking_heartbeat_beat('bookings', true), public.booking_heartbeat_beat('booking-calendars', true);
select is((select jsonb_agg(jsonb_build_array(h ->> 'job', h ->> 'lastRunAt' is not null, h ->> 'lastOkAt' is not null)) from jsonb_array_elements(public.admin_system_state() -> 'heartbeats') h),
  '[["booking-calendars", true, true], ["bookings", true, true], ["bookings-parity", true, false]]'::jsonb, '6 sorted; a run that failed has no good time');

-- ── 7–8 The outbox: windows, the queue, a provider that is down ─────────────────────────────
create function pg_temp.mail(changes jsonb) returns uuid language sql as $$
  insert into public.booking_notifications
    select * from jsonb_populate_record(null::public.booking_notifications, jsonb_build_object('id', gen_random_uuid(), 'profile_id',
      (select id from auth.users where email = 'sy-kalle@example.com'), 'kind', 'owner_new', 'recipient', 'owner', 'sequence', 0, 'nth', 0,
      'due_at', now(), 'expires_at', now() + interval '2 days', 'state', 'queued', 'attempts', 0, 'permanent', false, 'snapshot', '{}'::jsonb,
      'settle_looks', 0, 'previous_provider_ids', '[]'::jsonb, 'created_at', now()) || changes)
  returning id;
$$;
select pg_temp.mail(jsonb_build_object('state', x.state, 'delivery', x.delivery, 'finished_at', now() - ago, 'last_error', 'secret_code'))
  from (values ('sent', null), ('sent', 'accepted'), ('sent', 'delivered'), ('sent', 'undeliverable'), ('failed', null), ('expired', null), ('unknown', null), ('superseded', null)) x(state, delivery)
  cross join unnest(array['1 hour', '23 hours', '25 hours', '6 days', '8 days']::interval[]) ago;
select is(public.admin_system_state() -> 'outbox' -> 'day', '{"sent": 8, "delivered": 2, "undeliverable": 2, "failed": 2, "expired": 2, "unknown": 2}'::jsonb, '7 24 hours; superseded nowhere');
select is(public.admin_system_state() -> 'outbox' -> 'week', '{"sent": 16, "delivered": 4, "undeliverable": 4, "failed": 4, "expired": 4, "unknown": 4}'::jsonb, '7 seven days');
select pg_temp.mail(jsonb_build_object('due_at', now() + due, 'expires_at', now() + expires))
  from (values (interval '1 hour', interval '1 day'), (interval '-20 minutes', interval '1 day'), (interval '-40 minutes', interval '1 day'), (interval '-3 hours', interval '-1 minute')) x(due, expires);
create function pg_temp.queue() returns jsonb language sql as $$ select (public.admin_system_state() -> 'outbox') - 'day' - 'week'; $$;
select is(pg_temp.queue() - 'oldestDueAt', '{"queued": 4, "due": 2, "retrying": 0, "maxAttempts": 0}'::jsonb, '8 due: past its time and not expired');
select is((pg_temp.queue() ->> 'oldestDueAt')::timestamptz, now() - interval '40 minutes', '8 the oldest one that is due');
delete from public.booking_notifications where state = 'queued';
create temporary table down as select pg_temp.mail(jsonb_build_object('claim', gen_random_uuid(), 'attempted_at', now())) as id;
create function pg_temp.fails() returns text language sql as $$
  update public.booking_notifications n set claim = gen_random_uuid(), claimed_until = now() + interval '1 minute' where n.id = (select id from down);
  select public.booking_notification_done(n.id, n.claim, 'failed', null, 'http_503') from public.booking_notifications n where n.id = (select id from down);
$$;
select is(pg_temp.fails(), 'queued', '8 the provider fails ' || n) from generate_series(1, 3) n;
select is(pg_temp.queue(), '{"queued": 1, "due": 0, "oldestDueAt": null, "retrying": 1, "maxAttempts": 3}'::jsonb, '8 nothing is "due", and the outage still shows');

-- ── 9 Calendars ─────────────────────────────────────────────────────────────────────────────
insert into public.booking_settings (profile_id, enabled)
  select id, email <> 'sy-mona@example.com' from auth.users where email in ('sy-kalle@example.com', 'sy-mona@example.com', 'sy-lena@example.com')
  on conflict (profile_id) do update set enabled = excluded.enabled;
create function pg_temp.calendar(who text, changes jsonb) returns uuid language sql as $$
  insert into public.connections
    select * from jsonb_populate_record(null::public.connections, jsonb_build_object('id', gen_random_uuid(), 'profile_id',
      (select id from auth.users where email = 'sy-' || who || '@example.com'), 'provider', 'ics', 'vault_secret_id', gen_random_uuid(), 'scopes', '{}',
      'label', 'Privat', 'host', 'secret-host.example.org', 'url_hash', encode(extensions.digest(gen_random_uuid()::text, 'sha256'), 'hex'), 'state', 'ok',
      'created_at', now() - interval '2 days', 'last_ok_at', now(), 'reread', false) || changes)
  returning id;
$$;
select pg_temp.calendar('kalle', '{}'), pg_temp.calendar('kalle', jsonb_build_object('last_ok_at', now() - interval '31 minutes')),
  pg_temp.calendar('kalle', '{"state": "broken", "last_ok_at": null, "last_error": "not_found"}'), pg_temp.calendar('mona', '{"state": "broken"}');
select is(public.admin_system_state() -> 'calendars', '{"connected": 3, "stale": 1, "broken": 1, "brokenLately": 0}'::jsonb, '9 only accounts with bookings on; a broken one is not "stale" too');
select pg_temp.calendar('kalle', jsonb_build_object('state', 'new', 'last_ok_at', null, 'created_at', now() - interval '10 minutes'));
select is(public.admin_system_state() -> 'calendars' ->> 'stale', '1', '9 a new one has time for its first read');
select pg_temp.calendar('kalle', jsonb_build_object('state', 'new', 'last_ok_at', null, 'created_at', now() - interval '31 minutes'));
select is(public.admin_system_state() -> 'calendars' ->> 'stale', '2', '9 31 minutes without one is stale');
update public.profiles set status = 'suspended' where id = (select id from auth.users where email = 'sy-lena@example.com');
select pg_temp.calendar('lena', jsonb_build_object('last_ok_at', now() - interval '5 days')), pg_temp.calendar('lena', '{"state": "broken"}');
select is(public.admin_system_state() -> 'calendars', '{"connected": 5, "stale": 2, "broken": 1, "brokenLately": 0}'::jsonb, '9 a suspended account''s calendars are read by nobody, so they do not count');
select pg_temp.calendar('kalle', jsonb_build_object('last_ok_at', now() - interval '5 days', 'reading_since', now() - interval '10 minutes'));
select is(public.admin_system_state() -> 'calendars', '{"connected": 6, "stale": 2, "broken": 1, "brokenLately": 0}'::jsonb, '9 after a pause (reading_since) a calendar has time for its next read');
select pg_temp.calendar('kalle', jsonb_build_object('last_ok_at', now() - interval '5 days', 'reading_since', now() - interval '31 minutes'));
select is(public.admin_system_state() -> 'calendars' ->> 'stale', '3', '9 31 minutes after the pause it is stale');
select pg_temp.calendar('kalle', jsonb_build_object('state', 'broken', 'last_ok_at', now() - interval '31 minutes')),
  pg_temp.calendar('kalle', jsonb_build_object('state', 'broken', 'last_ok_at', now() - interval '29 minutes')),
  pg_temp.calendar('kalle', jsonb_build_object('state', 'broken', 'last_ok_at', now() - interval '3 days'));
select is(public.admin_system_state() -> 'calendars', '{"connected": 10, "stale": 3, "broken": 4, "brokenLately": 1}'::jsonb, '9 broken lately: read well within two days, but not for 30 minutes');

-- ── 10 Browser errors ───────────────────────────────────────────────────────────────────────
insert into public.client_errors (day, signature, kind, route, name, message, locale, browsers, devices, hits)
  select public.berlin_today() - ago, encode(extensions.digest(ago::text, 'sha256'), 'hex'), 'error', '/app', 'Error', 'x', 'de', array['Chrome'], array['desktop'], hits
  from (values (0, 3), (1, 20), (2, 100), (6, 1000), (7, 10000)) x(ago, hits);
select is(public.admin_system_state() -> 'clientErrors', '{"sinceYesterday": 23, "week": 1123}'::jsonb, '10 hits, not rows: yesterday and today, and seven days');

-- ── 11 Scheduled tasks ──────────────────────────────────────────────────────────────────────
select is((select array_agg(j ->> 'job') from jsonb_array_elements(public.admin_system_state() -> 'cron') j),
  (select array_agg(jobname order by jobname) from cron.job where jobname like 'linkyo-%'), '11 every linkyo task, no other');
-- A task of its own: a real scheduler may write runs of the real ones while this runs.
select cron.schedule('linkyo-test-state', '*/7 * * * *', 'select 1');
create function pg_temp.task() returns jsonb language sql as $$
  select j from jsonb_array_elements(public.admin_system_state() -> 'cron') j where j ->> 'job' = 'linkyo-test-state';
$$;
select is(pg_temp.task(), '{"job": "linkyo-test-state", "schedule": "*/7 * * * *", "active": true, "lastRunAt": null, "lastOkAt": null, "lastStatus": null}'::jsonb, '11 a task that never ran');
insert into cron.job_run_details (jobid, runid, username, status, start_time, end_time)
  select j.jobid, x.* from cron.job j cross join (values
    (900000001::bigint, 'postgres', 'succeeded', now() - interval '3 minutes', now() - interval '170 seconds'),
    (900000002, 'postgres', 'failed', now() - interval '2 minutes', now() - interval '110 seconds'),
    (900000003, 'postgres', 'running', now() - interval '5 seconds', null)) x(runid, username, status, start_time, end_time)
  where j.jobname = 'linkyo-test-state';
select ok((pg_temp.task() ->> 'lastStatus') = 'failed' and (pg_temp.task() ->> 'lastOkAt')::timestamptz = now() - interval '170 seconds'
  and (pg_temp.task() ->> 'lastRunAt')::timestamptz = now() - interval '5 seconds', '11 the last finished result, the last good end, the last start');

-- ── 12 Missing tables, one at a time ────────────────────────────────────────────────────────
-- The scheduler's tables belong to supabase_admin, so this test cannot take them away; case 15 closes them instead.
create function pg_temp.without(statement text) returns jsonb language plpgsql as $$
declare
  whole jsonb := public.admin_system_state();
  answer jsonb;
begin
  begin
    execute statement;
    answer := public.admin_system_state();
    raise exception 'undo' using errcode = 'P0U0U';
  exception when sqlstate 'P0U0U' then
    null;
  end;
  -- What changed: the parts that became null and the migrations that are gone.
  return jsonb_build_object(
    'null', (select coalesce(jsonb_agg(k order by k), '[]') from jsonb_object_keys(answer) k where answer -> k = 'null'::jsonb),
    'gone', (select coalesce(jsonb_agg(k order by k), '[]') from jsonb_object_keys(answer -> 'has') k where answer -> 'has' -> k = 'false'::jsonb),
    'same', (select bool_and(answer -> k = whole -> k) from jsonb_object_keys(answer) k where k <> 'has' and answer -> k <> 'null'::jsonb));
end;
$$;
select is(pg_temp.without(x.statement), x.wanted::jsonb, '12 ' || x.statement) from (values
  ('alter table public.client_errors rename to gone', '{"null": ["clientErrors"], "gone": ["clientErrors"], "same": true}'),
  ('alter table public.connections rename to gone', '{"null": ["calendars"], "gone": ["calendars"], "same": true}'),
  ('alter table public.booking_settings rename to gone', '{"null": ["calendars"], "gone": [], "same": true}'),
  ('alter table public.booking_notifications rename to gone', '{"null": ["outbox"], "gone": [], "same": true}'),
  ('alter table public.booking_heartbeat rename to gone', '{"null": ["heartbeats"], "gone": [], "same": true}'),
  ('alter table public.page_stats rename to gone', '{"null": [], "gone": ["statistics"], "same": true}'),
  ('alter table public.site_releases rename to gone', '{"null": [], "gone": ["publishing"], "same": true}'),
  ('alter table public.event_feeds rename to gone', '{"null": [], "gone": ["tourDates"], "same": true}'),
  ('alter table public.bookings rename to gone', '{"null": [], "gone": ["bookings"], "same": true}'),
  ('alter function public.reports_accepting() rename to gone', '{"null": [], "gone": ["reports"], "same": true}')) x(statement, wanted);

-- ── 13–15 Nothing personal, nothing written, a closed scheduler ─────────────────────────────
select ok(public.admin_system_state()::text !~* ('@|sy-|secret-host|secret_code|not_found|http_503|privat|' || (select string_agg(id::text, '|') from auth.users where email like 'sy-%')), '13 no address, name, id, host or error code');
create temporary table entries as select count(*) as n from public.audit_log;
select isnt(public.admin_system_state(), null, '14 (one more read)');
select is((select count(*) from public.audit_log), (select n from entries), '14 reading writes nothing');
create function pg_temp.closed() returns jsonb language plpgsql as $$
declare
  answer jsonb;
begin
  begin
    create role sy_reader;
    grant usage, create on schema public to sy_reader;
    execute format('grant sy_reader to %I', current_user);
    grant select on all tables in schema public to sy_reader;
    grant execute on function public.require_permission(text), public.my_team_role(), public.booking_limit(text), public.berlin_today() to sy_reader;
    alter table public.booking_notifications no force row level security;
    alter function public.admin_system_state() owner to sy_reader;
    answer := public.admin_system_state();
    raise exception 'undo' using errcode = 'P0U0U';
  exception when sqlstate 'P0U0U' then
    null;
  end;
  return answer;
end;
$$;
select is(pg_temp.closed() -> 'cron', 'null'::jsonb, '15 an owner role that may not enter schema cron: unknown, no error');

select * from finish();
rollback;
