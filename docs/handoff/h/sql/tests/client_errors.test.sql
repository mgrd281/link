-- Failure reports of the dashboard and the team console (20261224110000_client_errors.sql). One rolled-back transaction:
-- now() stands still, so tests that need two moments set the first one back by hand.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.client_errors;
delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'ce-owner@example.com', '{"username":"ce-owner"}'),
  ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ce-admin@example.com', '{"username":"ce-admin"}'),
  ('00000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'ce-editor@example.com', '{"username":"ce-editor"}'),
  ('00000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'ce-viewer@example.com', '{"username":"ce-viewer"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ce-creator@example.com', '{"username":"ce-creator"}');
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u
  where u.email ~ '^ce-(owner|admin|editor|viewer)@';

create function pg_temp.sig(n text) returns text language sql as $$ select encode(extensions.digest(n, 'sha256'), 'hex'); $$;
create function pg_temp.report(changes jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('signature', pg_temp.sig('one'), 'kind', 'screen', 'route', '/app/settings/legal', 'name', 'TypeError',
    'message', 'Broken for <email>', 'stack', E'0a1b.js:1:20\nzz~9.js:12:7', 'locale', 'en', 'browser', 'Safari', 'device', 'mobile',
    'release', '0a1b2c3') || changes;
$$;
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'ce-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;

-- ── 1–3 Shape and rights ────────────────────────────────────────────────────────────────────
select columns_are('public', 'client_errors', array['day', 'signature', 'kind', 'route', 'name', 'message', 'stack', 'digest', 'release',
  'locale', 'browsers', 'devices', 'hits', 'first_at', 'last_at'], '1 the fifteen columns');
select is_empty($$ select column_name from information_schema.columns where table_schema = 'public' and table_name = 'client_errors'
  and (column_name ~ '(^|_)(ip|ips|address|user|user_id|profile|account|email|agent|ua|cookie|url|query)($|_)' or data_type in ('inet', 'cidr')) $$, '1 none is about a person');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.client_errors'::regclass)
  and not exists (select 1 from pg_policy where polrelid = 'public.client_errors'::regclass), '2 RLS on, no policy');
select ok(not has_table_privilege(r, 'public.client_errors', p), '2 ' || r || ' may not ' || p)
  from unnest(array['anon', 'authenticated']) r cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p;
select ok(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('authenticated', f, 'execute'), '3 the server only: ' || f)
  from unnest(array['public.client_error_record(jsonb)', 'public.client_errors_purge()']) f;
select ok(has_function_privilege('authenticated', 'public.admin_client_errors(integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_client_errors(integer)', 'execute'), '3 admin_client_errors for signed-in accounts');
select ok(bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)) and count(*) = 3, '3 security definer, empty search_path')
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('client_error_record', 'client_errors_purge', 'admin_client_errors');

-- ── 4–6 Recording ───────────────────────────────────────────────────────────────────────────
select is(public.client_error_record(pg_temp.report()), 'stored', '4 the first of its kind');
update public.client_errors set first_at = now() - interval '1 hour', last_at = now() - interval '1 hour';
select is(public.client_error_record(pg_temp.report('{"browser": "Firefox", "device": "desktop", "release": "ffffff0"}')), 'counted', '4 the second');
select is(public.client_error_record(pg_temp.report('{"browser": "Firefox", "release": null}')), 'counted', '4 the third');
select results_eq('select hits, browsers, devices, release, first_at = now() - interval ''1 hour'', last_at = now() from public.client_errors',
  $$ values (3, array['Safari', 'Firefox'], array['mobile', 'desktop'], 'ffffff0', true, true) $$, '4 counted, joined once, the newest release and time');

select is(public.client_error_record(pg_temp.report(jsonb_build_object('signature', pg_temp.sig('bad')) || c)), 'invalid', '5 refused: ' || c::text)
  from unnest(array['{"message": "a@b"}', '{"message": "a?b"}', '{"message": "id 12345"}', '{"message": "http://x"}', '{"message": "caf\u00e9"}',
    '{"message": "a\nb"}', '{"message": "from 192.0.2.44 now"}', '{"message": "Failing row contains (x, Anna)"}', '{"message": "Key (username)=(mila) exists"}',
    '{"message": null}', '{"route": "/mila"}', '{"route": "/app/Orders"}', '{"name": "mila"}', '{"name": null}', '{"stack": "https://x/a.js:1:1"}',
    '{"stack": "a.js:1:1\na.js:1:1\na.js:1:1\na.js:1:1\na.js:1:1\na.js:1:1"}', '{"kind": "crash"}', '{"browser": "Lynx"}', '{"device": "tv"}',
    '{"locale": "fr"}', '{"digest": "a b"}', '{"release": "main"}', '{"signature": "abc"}', '{"signature": null}']::jsonb[]) c;
select is(public.client_error_record(pg_temp.report(jsonb_build_object('signature', pg_temp.sig('bad'), 'message', repeat('a', 201)))), 'invalid', '5 refused: 201 characters');
select is(public.client_error_record('[]'), 'invalid', '5 refused: no object');
select is(public.client_error_record(null), 'invalid', '5 refused: null');
select is((select count(*)::int from public.client_errors), 1, '5 and nothing was written');

update public.client_errors set hits = 9999;
select is(public.client_error_record(pg_temp.report()), 'counted', '6 the 10,000th');
select is(public.client_error_record(pg_temp.report()), 'capped', '6 no more of this kind');
select is((select hits from public.client_errors), 10000, '6 the count stays');
delete from public.client_errors;
create function pg_temp.fill(of_day date, kinds integer) returns void language sql as $$
  insert into public.client_errors (day, signature, kind, route, name, message, locale, browsers, devices, first_at, last_at)
  select of_day, pg_temp.sig('fill ' || n), 'error', '/app', 'Error', 'kind ' || n, 'de', array['Chrome'], array['desktop'],
    now() - make_interval(secs => n), now() - make_interval(secs => n) from generate_series(1, kinds) n;
$$;
select pg_temp.fill(public.berlin_today() - 1, 200);
select is(public.client_error_record(pg_temp.report()), 'stored', '6 yesterday''s kinds do not fill today');
select pg_temp.fill(public.berlin_today(), 199);
select is(public.client_error_record(pg_temp.report(jsonb_build_object('signature', pg_temp.sig('new')))), 'capped', '6 the 201st kind of a day');
select is(public.client_error_record(pg_temp.report()), 'counted', '6 a known one still counts');

-- ── 7 Purge ─────────────────────────────────────────────────────────────────────────────────
delete from public.client_errors;
select pg_temp.fill(public.berlin_today() - 29, 1);
select pg_temp.fill(public.berlin_today() - 30, 2);
select pg_temp.fill(public.berlin_today() - 45, 1);
select is(public.client_errors_purge(), 3, '7 rows of 30 days ago and older go');
select is((select array_agg(day) from public.client_errors), array[public.berlin_today() - 29], '7 29 days ago stays');

-- ── 8 Reading ───────────────────────────────────────────────────────────────────────────────
delete from public.client_errors;
select throws_ok('select public.admin_client_errors()', '42501', 'linkyo:forbidden', '8 nobody without a session');
create function pg_temp.refused(who text) returns text language plpgsql as $$
begin
  perform pg_temp.act(who);
  return extensions.throws_ok('select public.admin_client_errors()', '42501', 'linkyo:forbidden', '8 refused: ' || who);
end;
$$;
select pg_temp.refused(w) from unnest(array['admin', 'editor', 'viewer', 'creator']) w;
select pg_temp.act('owner');
select is(public.admin_client_errors(), jsonb_build_object('from', public.berlin_today() - 6, 'to', public.berlin_today(),
  'today', '{"kinds": 0, "hits": 0, "capped": false}'::jsonb, 'total', '{"kinds": 0, "hits": 0}'::jsonb, 'rows', '[]'::jsonb), '8 empty');
select throws_ok('select public.admin_client_errors(' || d || ')', '22023', 'linkyo:invalid', '8 refused: ' || d) from unnest(array['0', '31', 'null']) d;
select is(public.client_error_record(pg_temp.report('{"release": "0000000", "stack": "", "browser": "Safari", "device": "mobile"}')), 'stored', '8 (Safari)');
update public.client_errors set day = day - 1, first_at = now() - interval '1 day', last_at = now() - interval '1 day', hits = 4;
select is(public.client_error_record(pg_temp.report('{"browser": "Chrome", "device": "desktop"}')), 'stored', '8 (Chrome, a day later)');
select is(public.admin_client_errors() -> 'rows' -> 0 #- '{firstAt}' #- '{lastAt}', pg_temp.report() - 'signature' - 'browser' - 'device'
  || '{"digest": null, "browsers": ["Chrome", "Safari"], "devices": ["desktop", "mobile"], "hits": 5}', '8 two days are one row: every browser and device, summed, the rest as last seen');
select is((public.admin_client_errors() -> 'total') || (public.admin_client_errors() -> 'today'), '{"kinds": 1, "hits": 1, "capped": false}'::jsonb, '8 today');
select is(public.admin_client_errors() -> 'total', '{"kinds": 1, "hits": 5}'::jsonb, '8 seven days');
select is(public.admin_client_errors(1) -> 'rows' -> 0 -> 'browsers', '["Chrome"]'::jsonb, '8 one day has its own browsers');
select pg_temp.fill(public.berlin_today(), 199);
select is(public.admin_client_errors() -> 'today' ->> 'capped', 'true', '8 200 kinds today: capped');
select is(jsonb_array_length(public.admin_client_errors() -> 'rows'), 50, '8 at most 50 rows');
select is((select array_agg(r ->> 'message' order by n) from jsonb_array_elements(public.admin_client_errors() -> 'rows') with ordinality x(r, n) where n <= 3),
  array['Broken for <email>', 'kind 1', 'kind 2'], '8 newest first');

-- ── 9 The job ───────────────────────────────────────────────────────────────────────────────
select results_eq($$ select schedule, command from cron.job where jobname = 'linkyo-purge-client-errors' $$,
  $$ values ('7 4 * * *', 'select public.client_errors_purge()') $$, '9 every night at 04:07 UTC');

select * from finish();
rollback;
