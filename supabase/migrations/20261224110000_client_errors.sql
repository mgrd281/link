-- Failure reports of the creator dashboard and the team console (ADR 0128, programme H3.1). The browser sends a short
-- report when a screen under /app or /admin fails; the server scrubs it and calls client_error_record().
--
-- What is kept: per Berlin day and kind of failure one row: what kind, the route's pattern, the error's name, its
-- message without addresses, numbers, quotes and handles, at most five places in our own script files, the release, the
-- language, the browser families and device classes seen, and how often. Never an account, an IP address, a browser
-- string, a full address or a cookie.
--
-- New: the table client_errors (row level security, no policy, functions only); client_error_record(report) and
-- client_errors_purge() for the server; admin_client_errors(days) for the owner (team.manage); the cron job
-- 'linkyo-purge-client-errors' (daily 04:07 UTC, rows of 30 days ago and older). Changes nothing that exists.
--
-- Tests: supabase/tests/client_errors.test.sql; ai.test.sql knows the job. Hosted: docs/SUPABASE_SETUP.md entry 28, go-live row 17. Never apply
-- it to the hosted project without the founder's go-ahead. The app behaves without it (missingInDatabase).
--
-- Rollback:
--   select cron.unschedule('linkyo-purge-client-errors');
--   drop function public.client_error_record(jsonb), public.client_errors_purge(), public.admin_client_errors(integer);
--   drop table public.client_errors;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null then
    raise exception 'client_errors needs 20261119100200_team.sql first (public.require_permission)';
  end if;
  if to_regprocedure('public.berlin_today()') is null then
    raise exception 'client_errors needs 20261123100300_ai.sql first (public.berlin_today)';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'client_errors needs pg_cron (schema cron)';
  end if;
  if to_regclass('public.client_errors') is not null then
    raise exception 'client_errors: public.client_errors exists already';
  end if;
end;
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
create table public.client_errors (
  day date not null,
  signature text not null constraint client_errors_signature check (signature ~ '^[0-9a-f]{64}$'),
  kind text not null constraint client_errors_kind check (kind in ('screen', 'page', 'root', 'error', 'promise', 'chunk')),
  route text not null constraint client_errors_route check (
    char_length(route) <= 80 and route ~ '^/(app|admin)(/([a-z][a-z-]{0,24}|:id|[*]))*$'),
  name text not null constraint client_errors_name check (name ~ '^[A-Z][A-Za-z]{0,39}$'),
  -- The browser and the server scrub; these refuse what must never arrive, whoever calls.
  message text not null constraint client_errors_message check (
    char_length(message) <= 200 and octet_length(message) = char_length(message) and message !~ '[[:cntrl:]]'
    and message !~ '[@?]' and message !~ '[0-9]{5,}' and position('://' in message) = 0
    and message !~ '[0-9]{1,3}([.][0-9]{1,3}){3}' and message !~* '(failing row contains|key) [(]'),
  stack text not null default '' constraint client_errors_stack check (stack ~
    '^([A-Za-z0-9_.~-]{1,80}\.js:[0-9]{1,6}:[0-9]{1,7}(\n[A-Za-z0-9_.~-]{1,80}\.js:[0-9]{1,6}:[0-9]{1,7}){0,4})?$'),
  digest text constraint client_errors_digest check (digest ~ '^[A-Za-z0-9_-]{1,40}$'),
  release text constraint client_errors_release check (release ~ '^[0-9a-f]{7}$'),
  locale text not null constraint client_errors_locale check (locale in ('de', 'en', 'ar')),
  browsers text[] not null constraint client_errors_browsers check (
    browsers <@ array['Samsung Internet', 'Edge', 'Opera', 'Firefox', 'Chrome', 'Safari', 'Other']),
  devices text[] not null constraint client_errors_devices check (devices <@ array['mobile', 'tablet', 'desktop']),
  hits integer not null default 1 constraint client_errors_hits check (hits between 1 and 10000),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (day, signature)
);
comment on table public.client_errors is 'Failures of the dashboard and the team console, one row per kind and Berlin day, 30 days. No account, address or browser string.';

alter table public.client_errors enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.client_errors from anon, authenticated;

/**
 * One failure as the app server scrubbed it (service only). Answers what happened: 'counted' (known today, one more),
 * 'stored' (the first of its kind today), 'capped' (10,000 of this kind, or 200 kinds today: nothing written) or
 * 'invalid' (a check refused it: nothing written).
 */
create function public.client_error_record(report jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
  sig text := report ->> 'signature';
  seen_browser text := coalesce(report ->> 'browser', 'Other');
  seen_device text := coalesce(report ->> 'device', 'desktop');
begin
  if jsonb_typeof(report) is distinct from 'object' or sig is null then
    return 'invalid';
  end if;
  update public.client_errors e
    set hits = e.hits + 1,
        last_at = now(),
        release = coalesce(report ->> 'release', e.release),
        browsers = case when seen_browser = any (e.browsers) then e.browsers else array_append(e.browsers, seen_browser) end,
        devices = case when seen_device = any (e.devices) then e.devices else array_append(e.devices, seen_device) end
    where e.day = today and e.signature = sig and e.hits < 10000;
  if found then
    return 'counted';
  end if;
  -- A new kind today, or one that is full. One at a time, so the day's cap holds under parallel calls.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:client_errors', 0));
  if exists (select 1 from public.client_errors e where e.day = today and e.signature = sig and e.hits >= 10000)
     or ((select count(*) from public.client_errors e where e.day = today) >= 200
         and not exists (select 1 from public.client_errors e where e.day = today and e.signature = sig)) then
    return 'capped';
  end if;
  insert into public.client_errors as e
    (day, signature, kind, route, name, message, stack, digest, release, locale, browsers, devices)
  values (today, sig, report ->> 'kind', report ->> 'route', report ->> 'name', report ->> 'message',
    coalesce(report ->> 'stack', ''), report ->> 'digest', report ->> 'release', report ->> 'locale',
    array[seen_browser], array[seen_device])
  on conflict (day, signature) do update set hits = least(e.hits + 1, 10000), last_at = now();
  return 'stored';
exception
  when check_violation or not_null_violation then
    return 'invalid';
end;
$$;
revoke execute on function public.client_error_record(jsonb) from public, anon, authenticated;
grant execute on function public.client_error_record(jsonb) to service_role;

/** Deletes the failures of 30 days ago and older (Berlin days). */
create function public.client_errors_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.client_errors where day <= public.berlin_today() - 30;
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.client_errors_purge() from public, anon, authenticated;
grant execute on function public.client_errors_purge() to service_role;

select cron.schedule('linkyo-purge-client-errors', '7 4 * * *', 'select public.client_errors_purge()');

/**
 * The failures of the last days (Berlin, today included), for the owner: { from, to, today: { kinds, hits, capped },
 * total: { kinds, hits }, rows: [{ kind, route, name, message, stack, digest, release, locale, browsers, devices,
 * hits, firstAt, lastAt }] }: the 50 kinds seen last, newest first; browsers and devices of the whole range, the rest of a
 * row as last seen.
 */
create function public.admin_client_errors(days integer default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
  from_day date;
begin
  perform public.require_permission('team.manage');
  if days is null or days < 1 or days > 30 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  from_day := today - days + 1;
  return jsonb_build_object(
    'from', from_day,
    'to', today,
    'today', (select jsonb_build_object('kinds', count(*), 'hits', coalesce(sum(e.hits), 0), 'capped', count(*) >= 200)
              from public.client_errors e where e.day = today),
    'total', (select jsonb_build_object('kinds', count(distinct e.signature), 'hits', coalesce(sum(e.hits), 0))
              from public.client_errors e where e.day between from_day and today),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
          'kind', l.kind, 'route', l.route, 'name', l.name, 'message', l.message, 'stack', l.stack, 'digest', l.digest,
          'release', l.release, 'locale', l.locale, 'browsers', to_jsonb(s.browsers), 'devices', to_jsonb(s.devices),
          'hits', g.hits, 'firstAt', g.first_at, 'lastAt', g.last_at) order by g.last_at desc, g.signature)
      from (
        select e.signature, sum(e.hits) as hits, min(e.first_at) as first_at, max(e.last_at) as last_at
        from public.client_errors e
        where e.day between from_day and today
        group by e.signature
        order by max(e.last_at) desc, e.signature
        limit 50
      ) g
      cross join lateral (
        select e.* from public.client_errors e
        where e.signature = g.signature and e.day between from_day and today
        order by e.day desc
        limit 1
      ) l
      -- Every browser and device of the whole range, not only of its newest day.
      cross join lateral (
        select array_agg(distinct b.name order by b.name) filter (where b.what = 'browser') as browsers,
          array_agg(distinct b.name order by b.name) filter (where b.what = 'device') as devices
        from public.client_errors e
        cross join lateral (
          select 'browser' as what, unnest(e.browsers) as name union all select 'device', unnest(e.devices)
        ) b
        where e.signature = g.signature and e.day between from_day and today
      ) s), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_client_errors(integer) from public, anon;
grant execute on function public.admin_client_errors(integer) to authenticated;
