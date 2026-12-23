-- The limits counted for the whole site (20261230110000_rate_limits.sql). All of it in one rolled-back transaction: now()
-- stands still, rate_limit_take() looks at the clock.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.k(letter text) returns text language sql immutable as $$ select repeat(letter, 43); $$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate;
end;
$$;

-- ── 1–2 Rights ──────────────────────────────────────────────────────────────────────────────
select ok(not has_table_privilege(r, 'public.rate_limits', 'select, insert, update, delete, truncate'), '1 ' || r || ' has no right on rate_limits')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.rate_limits'::regclass)
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'rate_limits'), '1 row level security, no policy');
select ok(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('authenticated', f, 'execute'), '2 only the server: ' || f)
  from unnest(array['public.rate_limit_take(text, text, integer, integer)', 'public.rate_limits_purge()']) f;
select ok(p.prosecdef and 'search_path=""' = any (p.proconfig), '2 security definer, empty search_path: ' || p.proname)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('rate_limit_take', 'rate_limits_purge');

-- ── 3–5 Counting ────────────────────────────────────────────────────────────────────────────
create temporary table t as
  select n, public.rate_limit_take('auth-code-email', pg_temp.k('a'), 3, 900) as answer from generate_series(1, 5) n;
select is((select array_agg((answer ->> 'ok')::boolean order by n) from t), array[true, true, true, false, false], '3 three of three, then refused');
select ok((select bool_and((answer ->> 'retryAfter')::integer between 1 and 900) from t where n > 3), '3 a refusal says how long');
select is((select r.count from public.rate_limits r where r.name = 'auth-code-email'), 3, '3 what is refused is not counted');
create temporary table ends as select r.ends_at from public.rate_limits r where r.name = 'auth-code-email';
select is(public.rate_limit_take('auth-code-email', pg_temp.k('a'), 3, 86400) ->> 'ok', 'false', '3 still refused');
select is((select r.ends_at from public.rate_limits r where r.name = 'auth-code-email'), (select ends_at from ends), '3 and the window is no longer for it');
select is(public.rate_limit_take('auth-code-email', pg_temp.k('b'), 3, 900) ->> 'ok', 'true', '4 another key counts for itself');
select is(public.rate_limit_take('auth-verify-email', pg_temp.k('a'), 1, 900) ->> 'ok', 'true', '4 another limit counts for itself');
update public.rate_limits set ends_at = clock_timestamp() - interval '1 second' where name = 'auth-code-email' and key = pg_temp.k('a');
select is(public.rate_limit_take('auth-code-email', pg_temp.k('a'), 3, 900) ->> 'ok', 'true', '5 a new window after the end');
select is((select r.count from public.rate_limits r where r.name = 'auth-code-email' and r.key = pg_temp.k('a')), 1, '5 and it starts at one');
select ok((select r.ends_at > clock_timestamp() + interval '14 minutes' from public.rate_limits r where r.name = 'auth-code-email' and r.key = pg_temp.k('a')), '5 with its whole length');

-- ── 6 What it does not take ─────────────────────────────────────────────────────────────────
select is(pg_temp.error_of(format('select public.rate_limit_take(%L, %L, %s, %s)', 'auth-code-email', pg_temp.k('c'), x.most, x.seconds)), '22023', '6 refused: ' || x.most || ' in ' || x.seconds)
  from (values ('null', '900'), ('0', '900'), ('3', 'null'), ('3', '0'), ('3', '86401')) x(most, seconds);
select is(pg_temp.error_of(format('select public.rate_limit_take(%L, %L, 3, 900)', x.name, x.key)), '23514', '6 no raw value fits: ' || x.name)
  from (values ('auth-code-email', 'mira@example.com'), ('Auth Code', repeat('a', 43))) x(name, key);

-- ── 7 Purge ─────────────────────────────────────────────────────────────────────────────────
update public.rate_limits set ends_at = now() where key = pg_temp.k('b');
select is(public.rate_limits_purge(), 1, '7 the ended windows go');
select is((select count(*)::integer from public.rate_limits), 2, '7 the running ones stay');
select is((select j.schedule from cron.job j where j.jobname = 'linkyo-purge-rate-limits'), '*/5 * * * *', '7 every five minutes: a flood of keys does not stay for an hour');

select * from finish();
rollback;
