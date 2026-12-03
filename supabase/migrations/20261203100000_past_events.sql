-- Past events leave the page by themselves: what the daily refresh needs (ADR 0097; docs/DECISIONS/0097-past-events.md).
--
-- A show has ended once its day is over everywhere on Earth: at the end of that day in UTC−12, which is 12:00 UTC on
-- the next day, 36 hours after the day's UTC midnight. The app applies the rule wherever a page is rendered
-- (`blocksShownNow` in packages/blocks/src/events.ts); visitors never see an ended show, whatever this file holds.
-- What ISR cannot do by itself is drop a cached copy of a quiet page whose show ended after that copy was made. The
-- daily refresh (GET/POST /api/maintenance/refresh-pages, Vercel Cron at 12:01 UTC) asks this database which pages
-- changed for visitors in the last 26 hours without a save, and drops their cached copy:
-- - event_day_end(day): the instant a show's day has ended everywhere, the SQL twin of eventDayEnd();
-- - block_turns_between(block, since, until): one of a block's shows ends in the window, or its schedule starts or
--   ends in it;
-- - pages_due_refresh(since, until, after): the names of those pages, 1000 at a time after `after` (service role only).
--
-- public_page() is not changed (ADR 0097, decision D2): ended shows were public and stay true, the rule that hides an
-- emptied header needs the whole section and belongs with the layout, and one implementation of the rule cannot drift.
-- No table, no column, no RLS change, no trigger. Nothing calls these functions on a page view.
-- Go-live: needed only for the refresh job; pages stay correct without it (the route answers "creators skipped").
-- Never apply it to the hosted project without the founder's go-ahead.
-- Tests: supabase/tests/past_events.test.sql; apps/web/src/features/creator/event-end-sql.test.ts compares the 36 hours
-- with EVENT_END_HOURS (it reads the newest migration that defines public.event_day_end).
--
-- Rollback: drop the three functions (pages_due_refresh first, it calls the other two):
--   drop function public.pages_due_refresh(timestamptz, timestamptz, text);
--   drop function public.block_turns_between(jsonb, timestamptz, timestamptz);
--   drop function public.event_day_end(text);
-- Nothing else depends on this file.

-- ── When a show has ended ───────────────────────────────────────────────────────────────────
-- The instant a show's day has ended everywhere on Earth: the end of that day in UTC−12, 36 hours after its UTC
-- midnight. Mirrors EVENT_END_HOURS and eventDayEnd() in packages/blocks/src/events.ts (apps/web/src/features/creator/
-- event-end-sql.test.ts reads this file). Null for anything that is not a real YYYY-MM-DD day.
-- Stable, not immutable, like block_is_public (20261123100000_public_pages.sql:16-21); never use it in an index.
-- Built from the digits with make_date (no DateStyle); 2027-02-30 raises inside make_date and answers null.
create function public.event_day_end(day text) returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  if day is null or day !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return (make_date(substr(day, 1, 4)::int, substr(day, 6, 2)::int, substr(day, 9, 2)::int)::timestamp
          + interval '36 hours') at time zone 'UTC';
exception when others then
  return null;
end;
$$;
revoke execute on function public.event_day_end(text) from public, anon, authenticated;

-- ── Which blocks change by themselves ───────────────────────────────────────────────────────
-- Whether a block changes what visitors see in [since, until): one of its shows ends then, or its schedule starts or
-- ends then. Anything that does not parse counts as no change; a broken block never fails the job.
create function public.block_turns_between(block jsonb, since timestamptz, until timestamptz) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  boundary timestamptz;
begin
  if jsonb_typeof(block) <> 'object' then
    return false;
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

-- ── The pages the daily refresh drops from the cache ────────────────────────────────────────
-- The pages whose public view changed in [since, until) without a save: the daily refresh drops their cached copy.
-- Service role only (GET/POST /api/maintenance/refresh-pages). A window of at most 7 days. Keyset pages of 1000
-- names after `after` (the last name of the previous page; '' for the first), so no tail of the alphabet is skipped.
-- Cost: one pass over `sites` per page of 1000 names per day, jsonb work per block. Fine at today's scale; if it ever
-- is not, a later migration can add a stored "next change at" column.
create function public.pages_due_refresh(since timestamptz, until timestamptz, after text default '')
returns table (username text)
language sql stable security definer set search_path = '' as $$
  select p.username::text
  from public.profiles p
  join public.sites s on s.profile_id = p.id
  where until > since and until - since <= interval '7 days'
    and p.username::text > coalesce(after, '')
    and p.status = 'active' and s.onboarded
    and jsonb_typeof(s.page -> 'blocks') = 'array'
    and exists (
      select 1 from jsonb_array_elements(s.page -> 'blocks') as e (block)
      where public.block_turns_between(e.block, since, until)
    )
  order by p.username::text
  limit 1000;
$$;
revoke execute on function public.pages_due_refresh(timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.pages_due_refresh(timestamptz, timestamptz, text) to service_role;
