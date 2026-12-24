-- How fast pages open (web_vitals). One rolled-back transaction, so now() stands still.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.web_vitals;
delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
  select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'authenticated', 'authenticated', 'wv-' || who || '@example.com', jsonb_build_object('username', 'wv-' || who)
  from (values ('c1', 'owner'), ('a1', 'admin'), ('e1', 'editor'), ('d1', 'viewer'), ('b1', 'creator')) x(n, who);
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u where u.email ~ '^wv-(owner|admin|editor|viewer)@';
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'wv-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.say(changes jsonb) returns text language sql as $$
  select public.web_vitals_record('{"route": "/preise", "device": "mobile"}'::jsonb || changes);
$$;

-- ── 1–2 Shape and rights ────────────────────────────────────────────────────────────────────
select columns_are('public', 'web_vitals', array['day', 'route', 'device', 'metric', 'value', 'samples'], '1 the six columns');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.web_vitals'::regclass)
  and not exists (select 1 from pg_policy where polrelid = 'public.web_vitals'::regclass), '1 RLS on, no policy');
select ok(not has_table_privilege(r, 'public.web_vitals', p), '1 ' || r || ' may not ' || p)
  from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p;
select ok(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('authenticated', f, 'execute'), '2 the server only: ' || f)
  from unnest(array['public.web_vitals_record(jsonb)', 'public.web_vitals_purge()']) f;
select ok(has_function_privilege('authenticated', 'public.admin_web_vitals(integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_web_vitals(integer)', 'execute'), '2 admin_web_vitals for signed-in accounts');
select ok(bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)) and count(*) = 3, '2 security definer, empty search_path')
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('web_vitals_record', 'web_vitals_purge', 'admin_web_vitals');

-- ── 3–5 Recording ───────────────────────────────────────────────────────────────────────────
select is(pg_temp.say('{"lcp": 1200, "inp": 100, "cls": 2}'), 'stored', '3 three metrics');
select is(pg_temp.say('{"lcp": 1200}'), 'stored', '3 the same value once more');
select results_eq('select metric, value, samples from public.web_vitals order by metric', $$ values ('cls', 2, 1::bigint), ('inp', 100, 1::bigint), ('lcp', 1200, 2::bigint) $$, '3 counted, never listed');
select is(pg_temp.say(c), 'invalid', '4 refused: ' || c::text)
  from unnest(array['{}', '{"lcp": 1250}', '{"lcp": 10100}', '{"lcp": -100}', '{"lcp": "x"}', '{"lcp": 12.5}', '{"lcp": null}', '{"lcp": 99999999999}', '{"inp": 30}', '{"inp": 1025}',
    '{"cls": 51}', '{"lcp": 100, "device": "tv"}', '{"lcp": 100, "device": null}', '{"lcp": 100, "route": null}', '{"lcp": 100, "route": "/u/mira"}', '{"lcp": 100, "route": "/p/ronja-feldkamp"}',
    '{"lcp": 100, "route": "/i/abc"}', '{"lcp": 100, "route": "/u/*/mila-hochzeit"}', '{"lcp": 100, "route": "/p/*/secret-project"}', '{"lcp": 100, "route": "/u/*/media-kit-2"}', '{"lcp": 100, "route": "/Preise"}', '{"lcp": 100, "route": "/app/orders/3f2a"}', '{"lcp": 100, "route": "/preise?x=1"}', '{"lcp": 100, "route": "preise"}']::jsonb[]) c;
select is(public.web_vitals_record('[]'), 'invalid', '4 refused: no object');
select is(public.web_vitals_record(null), 'invalid', '4 refused: null');
select is((select count(*)::int from public.web_vitals), 3, '4 and nothing was written');
select is(pg_temp.say(jsonb_build_object('route', r, 'lcp', 100)), 'stored', '4 taken: ' || r)
  from unnest(array['/', '/u/*', '/u/*/*', '/u/*/media-kit', '/p/*', '/app', '/app/orders/*', '/admin/orders/*', '/ueber-uns']) r;

delete from public.web_vitals;
-- A busy day of the creators' pages, one kind of page: every value the table's checks let it have but the slowest of the
-- rarest device. An ordinary visit still adds that one (4 refuses all others), and no other kind is closed.
insert into public.web_vitals (day, route, device, metric, value)
  select public.berlin_today(), '/u/*', d, m.metric, n * m.step
  from unnest(array['mobile', 'tablet', 'desktop']) d
  cross join (values ('lcp', 100, 100), ('inp', 25, 40), ('cls', 1, 50)) m(metric, step, most)
  cross join lateral generate_series(0, m.most) n
  where not (d = 'tablet' and m.metric = 'lcp' and n = m.most);
select is(pg_temp.say('{"route": "/u/*", "device": "tablet", "lcp": 10000}'), 'stored', '5 the slowest value of the rarest device is kept on a busy day');
select results_eq($$ select count(*), max(samples) from public.web_vitals $$, $$ values (579::bigint, 1::bigint) $$, '5 one kind of page has at most 579 rows');
select is(pg_temp.say('{"route": "/hilfe", "lcp": 300}'), 'stored', '5 another kind of page is not closed by it');
-- All kinds together: 5,000 rows a day.
delete from public.web_vitals;
insert into public.web_vitals (day, route, device, metric, value)
  select public.berlin_today(), '/a' || translate(to_char(n, 'FM00000'), '0123456789', 'abcdefghij'), 'mobile', 'lcp', 100 from generate_series(1, 5000) n;
select is(pg_temp.say('{"lcp": 300}'), 'capped', '5 a new row over the cap of the day');
select is(pg_temp.say('{"route": "/aaaaab", "lcp": 100}'), 'capped', '5 a known row over the cap of the day');
select results_eq($$ select count(*), max(samples) from public.web_vitals $$, $$ values (5000::bigint, 2::bigint) $$, '5 the known one counts on, no new row');

-- ── 6 Keeping ───────────────────────────────────────────────────────────────────────────────
delete from public.web_vitals;
insert into public.web_vitals (day, route, device, metric, value) select public.berlin_today() - d, '/', 'mobile', 'lcp', 100 from unnest(array[0, 89, 90, 120]) d;
select is(public.web_vitals_purge(), 2, '6 the days of 90 days ago and older go');
select is((select min(day) from public.web_vitals), public.berlin_today() - 89, '6 the others stay');
select results_eq($$ select schedule::text, command::text from cron.job where jobname = 'linkyo-purge-web-vitals' $$,
  $$ values ('17 4 * * *', 'select public.web_vitals_purge()') $$, '6 every night');

-- ── 7–8 Reading ─────────────────────────────────────────────────────────────────────────────
delete from public.web_vitals;
insert into public.web_vitals (day, route, device, metric, value, samples) values
  (public.berlin_today(), '/preise', 'mobile', 'lcp', 1000, 50), (public.berlin_today() - 6, '/preise', 'mobile', 'lcp', 2000, 25),
  (public.berlin_today(), '/preise', 'desktop', 'lcp', 9000, 25), (public.berlin_today() - 7, '/preise', 'mobile', 'lcp', 100, 1000);
create function pg_temp.said(days integer default 7) returns jsonb language sql as $$ select public.admin_web_vitals(days); $$;
select set_config('test.today', public.berlin_today()::text, true);
select pg_temp.act('viewer');
set local role authenticated;
select results_eq($$ select r ->> 'route', r ->> 'device', r ->> 'metric', (r ->> 'p75')::int, (r ->> 'samples')::int from jsonb_array_elements(public.admin_web_vitals(7) -> 'rows') r $$,
  $$ values ('/preise', 'all', 'lcp', 2000, 100), ('/preise', 'desktop', 'lcp', 9000, 25), ('/preise', 'mobile', 'lcp', 2000, 75) $$, '7 p75 per device and for all, seven days');
select is(public.admin_web_vitals(1) -> 'from', to_jsonb(current_setting('test.today')), '7 one day is today');
select throws_ok('select public.admin_web_vitals(' || d || ')', '22023', 'linkyo:invalid', '7 refused: ' || d || ' days') from unnest(array['0', '91', 'null']) d;
reset role;
delete from public.web_vitals;
select is(pg_temp.said() -> 'rows', '[]'::jsonb, '7 nothing measured is an empty list');
create function pg_temp.may(who text) returns boolean language plpgsql as $$
begin
  perform pg_temp.act(who);
  perform public.admin_web_vitals(7);
  return true;
exception when insufficient_privilege then
  return false;
end;
$$;
select is(pg_temp.may(w), w <> 'creator', '8 ' || w) from unnest(array['owner', 'admin', 'editor', 'viewer', 'creator']) w;

select * from finish();
rollback;
