-- The System card of the team console (programme H3.3; ADR 0110 §15, §26 step 10; docs/PROGRAMME.md).
--
-- New: admin_system_state(): for owners only, read only. Whether the background work runs: the jobs' heartbeats, the
-- booking e-mails by result (24 hours, 7 days), the oldest one that is due, the calendars that went stale or broke, the
-- browser errors, the last run of every linkyo-% cron job, and which of the optional migrations this database has.
-- Counts, times and the names of our own jobs only: never an id, a name, an address, a URL or an error text.
--
-- Every part is null (or false in `has`) while its tables are missing, so it can be applied before, between or after
-- the bookings, calendars, client-error and pg_cron migrations.
--
-- Tests: supabase/tests/system_state.test.sql. It adds no cron job (ai.test.sql's list stays as it is).
-- Hosted: docs/SUPABASE_SETUP.md entry 29, go-live row 18. Never apply it to the hosted project without the founder's go-ahead.
--
-- Rollback (the console then shows the card's environment part and "the migration is missing"):
--   drop function public.admin_system_state();

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null or to_regprocedure('public.my_team_role()') is null then
    raise exception 'system_state needs 20261119100200_team.sql first';
  end if;
end;
$$;

-- ── For owners: is everything running? ──────────────────────────────────────────────────────
/**
 * The state of the background work for the owner's System card. Refuses everybody but an owner ('linkyo:forbidden',
 * 42501); require_permission() also brings the second factor once team MFA is enforced. `at` is this database's clock:
 * the card measures every age against it, never against the reader's device.
 */
create function public.admin_system_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  beats jsonb;
  outbox jsonb;
  calendars jsonb;
  errors jsonb;
  jobs jsonb;
begin
  perform public.require_permission('team.manage');
  if public.my_team_role() is distinct from 'owner' then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;

  if to_regclass('public.booking_heartbeat') is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
        'job', h.job, 'lastRunAt', h.last_run_at, 'lastOkAt', h.last_ok_at) order by h.job), '[]'::jsonb)
      into beats
      from public.booking_heartbeat h;
  end if;

  if to_regclass('public.booking_notifications') is not null then
    select jsonb_build_object(
        'queued', count(*) filter (where n.state = 'queued'),
        'due', count(*) filter (where n.state = 'queued' and n.due_at <= now() and n.expires_at > now()),
        'oldestDueAt', min(n.due_at) filter (where n.state = 'queued' and n.due_at <= now() and n.expires_at > now()),
        -- A provider that fails moves due_at into the future each time (1, 5, 15, 60, 60 minutes), so "due" alone never
        -- shows an outage: these two do.
        'retrying', count(*) filter (where n.state = 'queued' and (n.attempts > 0 or n.unsettled_at is not null)),
        'maxAttempts', coalesce(max(n.attempts) filter (where n.state = 'queued'), 0),
        'day', jsonb_build_object(
          'sent', count(*) filter (where n.state = 'sent' and n.finished_at > now() - interval '24 hours'),
          'delivered', count(*) filter (where n.state = 'sent' and n.delivery = 'delivered'
            and n.finished_at > now() - interval '24 hours'),
          'undeliverable', count(*) filter (where n.state = 'sent' and n.delivery = 'undeliverable'
            and n.finished_at > now() - interval '24 hours'),
          'failed', count(*) filter (where n.state = 'failed' and n.finished_at > now() - interval '24 hours'),
          'expired', count(*) filter (where n.state = 'expired' and n.finished_at > now() - interval '24 hours'),
          'unknown', count(*) filter (where n.state = 'unknown' and n.finished_at > now() - interval '24 hours')),
        'week', jsonb_build_object(
          'sent', count(*) filter (where n.state = 'sent'),
          'delivered', count(*) filter (where n.state = 'sent' and n.delivery = 'delivered'),
          'undeliverable', count(*) filter (where n.state = 'sent' and n.delivery = 'undeliverable'),
          'failed', count(*) filter (where n.state = 'failed'),
          'expired', count(*) filter (where n.state = 'expired'),
          'unknown', count(*) filter (where n.state = 'unknown')))
      into outbox
      from public.booking_notifications n
      where n.state = 'queued' or n.finished_at > now() - interval '7 days';
  end if;

  -- As booking_calendars_claim() reads them: only active accounts whose bookings are on. After a pause the 30 minutes count
  -- from reading_since (bookings switched on again, or the first read after nobody tried), as the owner's alert does.
  if to_regclass('public.connections') is not null and to_regclass('public.booking_settings') is not null then
    select jsonb_build_object(
        'connected', count(*),
        'stale', count(*) filter (where c.state <> 'broken' and greatest(coalesce(c.last_ok_at, c.created_at), c.reading_since)
          <= now() - make_interval(mins => public.booking_limit('calendar_stale_minutes'))),
        'broken', count(*) filter (where c.state = 'broken'),
        -- Read well until lately: one address its creator took back is no fault of ours, many at once may be.
        'brokenLately', count(*) filter (where c.state = 'broken' and c.last_ok_at > now() - interval '2 days'
          and c.last_ok_at <= now() - make_interval(mins => public.booking_limit('calendar_stale_minutes'))))
      into calendars
      from public.connections c
      join public.booking_settings s on s.profile_id = c.profile_id and s.enabled
      join public.profiles p on p.id = c.profile_id and p.status = 'active';
  end if;

  if to_regclass('public.client_errors') is not null then
    -- One row is one kind of failure on one Berlin day; `hits` counts it. "Since yesterday", not "today": a number that
    -- falls to 0 at midnight would call an incident over while it goes on.
    select jsonb_build_object(
        'sinceYesterday', coalesce(sum(e.hits) filter (where e.day >= public.berlin_today() - 1), 0),
        'week', coalesce(sum(e.hits), 0))
      into errors
      from public.client_errors e
      where e.day > public.berlin_today() - 7;
  end if;

  begin
    -- Inside the block: where the schema itself is closed to this role, to_regclass() raises instead of answering null.
    if to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null then
      select coalesce(jsonb_agg(jsonb_build_object(
          'job', j.jobname, 'schedule', j.schedule, 'active', j.active, 'lastRunAt', d.last_run,
          'lastOkAt', d.last_ok, 'lastStatus', d.last_status) order by j.jobname), '[]'::jsonb)
        into jobs
        from cron.job j
        left join (
          select r.jobid, max(r.start_time) as last_run,
            max(r.end_time) filter (where r.status = 'succeeded') as last_ok,
            (array_agg(r.status order by r.runid desc) filter (where r.status in ('succeeded', 'failed')))[1] as last_status
          from cron.job_run_details r
          group by r.jobid
        ) d on d.jobid = j.jobid
        where j.jobname like 'linkyo-%';
    end if;
  exception when insufficient_privilege then
    -- A project whose postgres role may not read the scheduler's tables: "unknown", never an empty list.
    jobs := null;
  end;

  return jsonb_build_object(
    'v', 1,
    'at', now(),
    'has', jsonb_build_object(
      'reports', to_regprocedure('public.reports_accepting()') is not null,
      'statistics', to_regclass('public.page_stats') is not null,
      'publishing', to_regclass('public.site_releases') is not null,
      'tourDates', to_regclass('public.event_feeds') is not null,
      'bookings', to_regclass('public.bookings') is not null,
      'calendars', to_regclass('public.connections') is not null,
      'clientErrors', to_regclass('public.client_errors') is not null),
    'heartbeats', beats,
    'outbox', outbox,
    'calendars', calendars,
    'clientErrors', errors,
    'cron', jobs);
end;
$$;

revoke execute on function public.admin_system_state() from public, anon, authenticated, service_role;
grant execute on function public.admin_system_state() to authenticated;
