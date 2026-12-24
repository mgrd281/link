-- How fast Linkyo's pages open for real visitors (Web Vitals, programme H3.2). While LINKYO_WEB_VITALS is on, a page
-- sends one short report when it is left; the server rounds it and calls web_vitals_record().
--
-- What is kept: per Berlin day, kind of page, device class, metric and rounded value one number, how often it was
-- measured. Never an account, an IP address, a browser string, a full address, a visit of its own or a cookie. What
-- keeps a creator's page name out is the closed list of kinds of pages in the web server (features/vitals/routes.ts);
-- the check on `route` only refuses the obvious shapes. The figures come from visitors' browsers and prove nothing.
--
-- Size: at most 5,000 different rows a day, so 90 days stay under about 75 MB with the index. The checks below let one
-- kind of page have 579 rows a day (3 classes of device, 101 + 41 + 51 values): a flood on one leaves the others over
-- 4,400. A smaller cap for each kind would be met by ordinary visits, which would lose the rare slow values first.
--
-- New: the table web_vitals (row level security, no policy, functions only); web_vitals_record(report) and
-- web_vitals_purge() for the server; admin_web_vitals(days) for the team (analytics.view); the cron job
-- 'linkyo-purge-web-vitals' (daily 04:17 UTC, days 90 days ago and older). Changes nothing that exists.
--
-- Tests: supabase/tests/web_vitals.test.sql; ai.test.sql knows the job. Hosted: docs/SUPABASE_SETUP.md. Never apply it
-- to the hosted project without the founder's go-ahead. The app behaves without it (missingInDatabase).
--
-- Rollback:
--   select cron.unschedule('linkyo-purge-web-vitals');
--   drop function public.web_vitals_record(jsonb), public.web_vitals_purge(), public.admin_web_vitals(integer);
--   drop table public.web_vitals;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null then
    raise exception 'web_vitals needs 20261119100200_team.sql first (public.require_permission)';
  end if;
  if to_regprocedure('public.berlin_today()') is null then
    raise exception 'web_vitals needs 20261123100300_ai.sql first (public.berlin_today)';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'web_vitals needs pg_cron (schema cron)';
  end if;
  if to_regclass('public.web_vitals') is not null then
    raise exception 'web_vitals: public.web_vitals exists already';
  end if;
end;
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
create table public.web_vitals (
  day date not null,
  -- A kind of page, never a page: names and numbers are "*" ("/u/*", "/app/orders/*").
  route text not null constraint web_vitals_route check (
    char_length(route) <= 40 and route ~ '^/([a-z][a-z-]{0,24}(/([a-z][a-z-]{0,24}|[*])){0,2})?$'
    and route !~ '^/(u|p|i)/[^*]'
    and route !~ '^/(u|p)/[*]/(?!([*]|media-kit)$)'),
  device text not null constraint web_vitals_device check (device in ('mobile', 'tablet', 'desktop')),
  metric text not null constraint web_vitals_metric check (metric in ('lcp', 'inp', 'cls')),
  -- Rounded: lcp in steps of 100 ms up to 10 s, inp in steps of 25 ms up to 1 s, cls in hundredths up to 0.5.
  value integer not null,
  samples bigint not null default 1 constraint web_vitals_samples check (samples >= 1),
  primary key (day, route, device, metric, value),
  constraint web_vitals_value check (case metric
    when 'lcp' then value between 0 and 10000 and value % 100 = 0
    when 'inp' then value between 0 and 1000 and value % 25 = 0
    else value between 0 and 50 end)
);
comment on table public.web_vitals is 'How fast kinds of pages open: counts per Berlin day, kind of page, device class and rounded value, 90 days. Nothing about a visitor or a creator.';

alter table public.web_vitals enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.web_vitals from public, anon, authenticated, service_role;

/**
 * One page left, as the app server checked and rounded it (service only): { route, device, lcp?, inp?, cls? }. Answers
 * 'stored', 'capped' (today's 5,000 different rows are used up: only known ones count on) or 'invalid' (nothing written).
 */
create function public.web_vitals_record(report jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
  capped boolean;
begin
  if jsonb_typeof(report) is distinct from 'object' or not (report ?| array['lcp', 'inp', 'cls']) then
    return 'invalid';
  end if;
  -- Not exact under parallel calls, and it need not be: a few rows more are no harm.
  capped := (select count(*) from public.web_vitals v where v.day = today) >= 5000;
  -- One statement in one order, so two reports never wait for each other.
  insert into public.web_vitals as v (day, route, device, metric, value)
  select today, report ->> 'route', report ->> 'device', m.metric, (report ->> m.metric)::integer
  from unnest(array['cls', 'inp', 'lcp']) as m(metric)
  where report ? m.metric
    and (not capped or exists (
      select 1 from public.web_vitals k
      where k.day = today and k.route = report ->> 'route' and k.device = report ->> 'device'
        and k.metric = m.metric and k.value = (report ->> m.metric)::integer))
  order by m.metric
  on conflict (day, route, device, metric, value) do update set samples = v.samples + 1;
  return case when capped then 'capped' else 'stored' end;
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    return 'invalid';
end;
$$;
revoke execute on function public.web_vitals_record(jsonb) from public, anon, authenticated;
grant execute on function public.web_vitals_record(jsonb) to service_role;

/** Deletes the days of 90 days ago and older (Berlin days). */
create function public.web_vitals_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.web_vitals where day <= public.berlin_today() - 90;
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.web_vitals_purge() from public, anon, authenticated;
grant execute on function public.web_vitals_purge() to service_role;

select cron.schedule('linkyo-purge-web-vitals', '17 4 * * *', 'select public.web_vitals_purge()');

/**
 * The last days (Berlin, today included) for the team: { from, to, rows: [{ route, device, metric, p75, samples }] }.
 * `device` is a class or 'all'; p75 is the rounded value that three of four measurements stay under or meet, in the
 * table's units.
 */
create function public.admin_web_vitals(days integer default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
begin
  perform public.require_permission('analytics.view');
  if days is null or days < 1 or days > 90 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  return (
    with counted as (
      select v.route, d.device, v.metric, v.value, sum(v.samples) as n
      from public.web_vitals v
      cross join lateral (values (v.device), ('all')) as d(device)
      where v.day > today - days
      group by v.route, d.device, v.metric, v.value
    ), placed as (
      select c.*, sum(c.n) over (partition by c.route, c.device, c.metric order by c.value) as upto,
        sum(c.n) over (partition by c.route, c.device, c.metric) as total
      from counted c
    ), answered as (
      select p.route, p.device, p.metric, min(p.value) filter (where p.upto >= 0.75 * p.total) as p75, max(p.total) as samples
      from placed p
      group by p.route, p.device, p.metric
    )
    select jsonb_build_object('from', today - days + 1, 'to', today, 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'route', a.route, 'device', a.device, 'metric', a.metric, 'p75', a.p75, 'samples', a.samples)
      order by a.route, a.device, a.metric), '[]'::jsonb))
    from answered a);
end;
$$;
revoke execute on function public.admin_web_vitals(integer) from public, anon;
grant execute on function public.admin_web_vitals(integer) to authenticated;
