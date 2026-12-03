-- A release's day turns: what the daily refresh needs for the release countdown (ADR 0099;
-- docs/DECISIONS/0099-release-countdown.md).
--
-- Before a song or album comes out, its music block on the creator page counts the days to its `releaseDate`
-- ("noch 3 Tage"), says "Ab heute erhältlich" on the day and "Jetzt erhältlich" from the next day on. The words are
-- drawn on the server from the render's clock (`releaseDaysLeft` in packages/blocks/src/release.ts), so they change at
-- midnight in Berlin without a save. What ISR cannot do by itself is drop the cached copy of a quiet page whose words
-- turned after that copy was made. The shared daily refresh of past-events (GET/POST /api/maintenance/refresh-pages)
-- asks pages_due_refresh() which pages changed for visitors in the last 26 hours; this file teaches it that a music
-- block changes at the Berlin midnights from 99 days before its release to the day after it:
-- - release_turns_between(block, since, until): new; whether such a midnight lies in [since, until);
-- - block_turns_between(block, since, until): replaced, its whole body copied from 20261203100000_past_events.sql
--   (which 20261204100000_manual_publishing.sql does not change), plus one call of release_turns_between. Signature,
--   stable, search_path and grants unchanged.
-- The refresh runs twice a day (apps/web/vercel.json): at 12:01 UTC for past-events and at 23:05 UTC, the first run
-- that is after midnight in Berlin in both winter (23:00 UTC) and summer (22:00 UTC), for this feature.
--
-- pages_due_refresh() (drafts' version in 20261204100000_manual_publishing.sql, which reads the published copy through
-- shown_page) and public_page() are not changed: the release date and the pre-save switch are content visitors may
-- see, and the words are drawn by the renderer. No table, no column, no RLS policy, no trigger, no grant to a client
-- role. Nothing calls these functions on a page view.
-- Go-live: needed only for the refresh job; pages stay correct without it (a quiet page may show its previous count
-- once, to its first visitor after midnight). It needs 20261203100000_past_events.sql first and Postgres 16 or later
-- (the first statement refuses to run without block_turns_between, pages_due_refresh or pg_input_is_valid) and comes after
-- 20261204100000_manual_publishing.sql in file order. Never apply it to the hosted project without the founder's
-- go-ahead.
-- Tests: supabase/tests/release_countdown.test.sql (past_events.test.sql and manual_publishing.test.sql unchanged);
-- apps/web/src/features/creator/release-turn-sql.test.ts compares the 99 days with RELEASE_COUNT_MAX_DAYS (it reads
-- the newest migration that defines each of the two functions).
--
-- Rollback: create block_turns_between again as 20261203100000_past_events.sql has it (same revoke), then
--   drop function public.release_turns_between(jsonb, timestamptz, timestamptz);
-- Nothing else depends on this file.

-- ── What this migration builds on ───────────────────────────────────────────────────────────
-- Also Postgres 16 or later: release_turns_between guards its cast with pg_input_is_valid (new in 16). A plpgsql body
-- is resolved only when it first runs, so without this check an older server would take the migration and then fail
-- every daily refresh (block_turns_between asks it for every block), past shows and schedules included.
do $$
begin
  if to_regprocedure('public.block_turns_between(jsonb, timestamptz, timestamptz)') is null
    or to_regprocedure('public.pages_due_refresh(timestamptz, timestamptz, text)') is null then
    raise exception 'release_countdown needs 20261203100000_past_events.sql first (public.block_turns_between or public.pages_due_refresh is missing)';
  end if;
  if to_regprocedure('pg_catalog.pg_input_is_valid(text, text)') is null then
    raise exception 'release_countdown needs Postgres 16 or later (pg_catalog.pg_input_is_valid is missing; this server is %)', current_setting('server_version');
  end if;
end;
$$;

-- ── When a release's words change ───────────────────────────────────────────────────────────
-- Whether a music block's words change at a midnight in Berlin inside [since, until): from 99 days before its release
-- date ("noch 99 Tage") to the day after it ("Jetzt erhältlich"). Mirrors RELEASE_COUNT_MAX_DAYS and releaseDaysLeft()
-- in packages/blocks/src/release.ts (apps/web/src/features/creator/release-turn-sql.test.ts reads this file).
-- Anything that is not a music block with a real YYYY-MM-DD day is no change (false, never null, never an error).
-- The series runs over Berlin wall-clock days: with plain `date` bounds generate_series would take its timestamptz
-- overload and count UTC midnights, so the bounds are cast to `timestamp`.
-- No exception block: the regex and pg_input_is_valid guard the only cast, and an exception clause would open a
-- subtransaction on every call, which the daily scan makes for every block of every page.
create function public.release_turns_between(block jsonb, since timestamptz, until timestamptz) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  released date;
begin
  if jsonb_typeof(block) is distinct from 'object'
    or coalesce(block ->> 'type', '') <> 'music'
    or coalesce(block ->> 'releaseDate', '') !~ '^\d{4}-\d{2}-\d{2}$'
    or not pg_input_is_valid(block ->> 'releaseDate', 'date') then
    return false;
  end if;
  released := (block ->> 'releaseDate')::date;
  return exists (
    select 1
    from generate_series(
      (since at time zone 'Europe/Berlin')::date::timestamp,
      (until at time zone 'Europe/Berlin')::date::timestamp,
      interval '1 day'
    ) as g (day)
    where (g.day at time zone 'Europe/Berlin') >= since
      and (g.day at time zone 'Europe/Berlin') < until
      and released - g.day::date between -1 and 99
  );
end;
$$;
revoke execute on function public.release_turns_between(jsonb, timestamptz, timestamptz) from public, anon, authenticated;

-- ── Which blocks change by themselves ───────────────────────────────────────────────────────
-- As in 20261203100000_past_events.sql, and a release whose words change at a Berlin midnight in the window
-- (release_turns_between). Whether a block changes what visitors see in [since, until): one of its shows ends then,
-- its release's words change then, or its schedule starts or ends then. Anything that does not parse counts as no
-- change; a broken block never fails the job.
create or replace function public.block_turns_between(block jsonb, since timestamptz, until timestamptz) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  boundary timestamptz;
begin
  if jsonb_typeof(block) <> 'object' then
    return false;
  end if;
  if public.release_turns_between(block, since, until) then
    return true;
  end if;
  if block ->> 'type' = 'events' and jsonb_typeof(block -> 'items') = 'array' and exists (
    select 1 from jsonb_array_elements(block -> 'items') as i (item)
    where jsonb_typeof(i.item) = 'object'
      and public.event_day_end(i.item ->> 'date') >= since
      and public.event_day_end(i.item ->> 'date') < until
  ) then
    return true;
  end if;
  begin
    boundary := (block #>> '{schedule,from}')::timestamptz;
    if boundary >= since and boundary < until then return true; end if;
  exception when others then null;
  end;
  begin
    boundary := (block #>> '{schedule,until}')::timestamptz;
    if boundary >= since and boundary < until then return true; end if;
  exception when others then null;
  end;
  return false;
end;
$$;
revoke execute on function public.block_turns_between(jsonb, timestamptz, timestamptz) from public, anon, authenticated;
