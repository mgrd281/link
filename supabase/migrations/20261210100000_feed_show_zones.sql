-- A synced show ends at the end of its own day: the venue's time zone in the end rule (ADR 0104, follow-up "A show's
-- own time zone"; ADR 0097 §1, OD-1's named follow-up; docs/DECISIONS/0104-event-feeds.md).
--
-- Ticketmaster names the venue's IANA zone with every event (dates.timezone); since 20261207100000_event_feeds.sql the
-- server keeps it on each stored show (event_feeds.items[].timezone). The app now ends such a show at local midnight
-- after its date in that zone (feedShowEnd in packages/blocks/src/event-feeds.ts): never later than ADR 0097's
-- 36 hours (the end of that day in UTC−12) and never earlier than 26 hours before them (the end of that day in UTC+14).
-- Typed shows, and synced shows without a usable zone, keep the 36-hour rule (public.event_day_end, unchanged).
-- What ISR cannot do by itself is drop the cached copy of a quiet page whose synced show ended after that copy was
-- made, and until now the daily refresh did not look at synced shows at all. This file:
-- - feed_show_end(day, zone): new; the instant a synced show has ended, the SQL twin of feedShowEnd();
-- - feeds_turn_between(account, page, since, until): new; whether a feed the page names has a show that ends in
--   [since, until);
-- - pages_due_refresh(since, until, after): replaced, its whole body copied from 20261204100000_manual_publishing.sql
--   (which 20261205100000_release_countdown.sql and 20261207100000_event_feeds.sql do not change), plus one call of
--   feeds_turn_between. Signature, stable, security definer, search_path and grants unchanged.
-- event_day_end, block_turns_between, public_page, public_event_feeds and event_feeds_sweep are not changed: the sweep
-- keeps a show of day D until the sweep of D+2, after every possible end. No table, no column, no RLS policy, no
-- trigger, no cron job, no grant to a client role. Nothing calls these functions on a page view.
--
-- Trust in the stored zone: the server stores only zones its own runtime knows (venueZone). Here a zone counts only in
-- the shape of VENUE_ZONE_PATTERN (an IANA name with an area, or Etc/GMT+0 to +12 and Etc/GMT-0 to -14: no digit
-- elsewhere, so Postgres never reads it as a POSIX offset string, and no slash-less abbreviation such as PST); a name
-- this server does not know falls back to the 36 hours; and the result is clamped to [event_day_end − 26 h,
-- event_day_end] whatever the zone data says. The two runtimes agree to the millisecond while their time-zone data
-- agree; where they do not (a country that changed its rules, known to one side first), the 26-hour window of the
-- refresh's next run (12:01 and 23:05 UTC, each anywhere in its hour on Hobby, so about 11 to 14 hours apart) still
-- holds the SQL end, so a gap of a few hours either way is caught.
--
-- Go-live: needed only for the refresh job; pages stay correct without it (a quiet page may show an ended synced show
-- once, to its first visitor after the show's end). It needs 20261207100000_event_feeds.sql first (the first
-- statement refuses to run without event_feeds, page_names_feed, shown_page, event_day_end, block_turns_between or
-- pages_due_refresh). Never apply it to the hosted project without the founder's go-ahead.
-- Tests: supabase/tests/feed_show_zones.test.sql (every earlier file unchanged); apps/web/src/features/creator/
-- feed-end-sql.test.ts compares the pattern and the hours with packages/blocks/src/event-feeds.ts and runs every
-- literal case of the pgTAP file's first part through feedShowEnd; public-page-anatomy.test.ts keeps pages_due_refresh's
-- parts.
--
-- Rollback: create pages_due_refresh again as 20261204100000_manual_publishing.sql has it (same revoke and grant), then
--   drop function public.feeds_turn_between(uuid, jsonb, timestamptz, timestamptz);
--   drop function public.feed_show_end(text, text);
-- Nothing else depends on this file.

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.event_feeds') is null
    or to_regprocedure('public.page_names_feed(jsonb, text, text)') is null
    or to_regprocedure('public.shown_page(jsonb, jsonb)') is null
    or to_regprocedure('public.event_day_end(text)') is null
    or to_regprocedure('public.block_turns_between(jsonb, timestamptz, timestamptz)') is null
    or to_regprocedure('public.pages_due_refresh(timestamptz, timestamptz, text)') is null then
    raise exception 'feed_show_zones needs 20261207100000_event_feeds.sql first (public.event_feeds or a function it builds on is missing)';
  end if;
end;
$$;

-- ── When a synced show has ended ────────────────────────────────────────────────────────────
-- The instant a show's day is over at its venue: local midnight after `day` in `zone`, as `timestamp AT TIME ZONE`
-- resolves it (a midnight a clock change skips: the moment of the change; one it repeats: the later instant), never
-- later than event_day_end(day) (the end of that day in UTC−12, ADR 0097) and never earlier than 26 hours before it
-- (the end of that day in UTC+14). A missing zone, one of another shape, or one this server does not know:
-- event_day_end(day). Null for anything that is not a real YYYY-MM-DD day, never an error. Mirrors feedShowEnd(),
-- EARLIEST_END_HOURS and VENUE_ZONE_PATTERN in packages/blocks/src/event-feeds.ts (apps/web/src/features/creator/
-- feed-end-sql.test.ts reads this file). Stable, like event_day_end; never use it in an index.
-- The exception block: Postgres has no way to ask whether a zone name is known short of using it (pg_input_is_valid
-- takes types, and pg_timezone_names reads every zone file on each call), so an unknown name is caught here. It opens
-- a subtransaction per call, so callers first narrow the shows to the days whose end can fall in their window
-- (feeds_turn_between).
create function public.feed_show_end(day text, zone text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  latest timestamptz := public.event_day_end(day);
  local_end timestamptz;
begin
  if latest is null or zone is null or char_length(zone) > 64
    or zone !~ '^(Etc/GMT(\+(1[0-2]|[0-9])|-(1[0-4]|[0-9]))|[A-Za-z_]+(/[A-Za-z_-]+){1,2})$' then
    return latest;
  end if;
  begin
    -- The day after `day`, at 00:00 on the venue's clock.
    local_end := ((latest at time zone 'UTC')::date)::timestamp at time zone zone;
  exception when others then
    return latest;
  end;
  return greatest(latest - interval '26 hours', least(latest, local_end));
end;
$$;
revoke execute on function public.feed_show_end(text, text) from public, anon, authenticated;

-- ── Which pages change because a synced show ends ───────────────────────────────────────────
-- Whether a feed of this account that the page names (page_names_feed; not one the provider no longer knows) has a show
-- whose end (feed_show_end) lies in [since, until). Only the days whose end can fall in the window are asked: a day ends
-- between 10 and 36 hours after its UTC midnight, so from the UTC date of since − 36 h to that of until − 10 h
-- (YYYY-MM-DD strings sort as days do). Each show's end is computed once (`offset 0` keeps the lateral subquery from
-- being folded into both comparisons), after that band. A stale feed or a switched-off block may be counted: a page
-- dropped from the cache without need is only rendered again.
create function public.feeds_turn_between(account uuid, page jsonb, since timestamptz, until timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1
    from public.event_feeds f
    cross join lateral jsonb_array_elements(f.items) as i (item)
    cross join lateral (
      select public.feed_show_end(i.item ->> 'date', i.item ->> 'timezone') as ends offset 0
    ) e
    where f.profile_id = account and f.status <> 'gone'
      and public.page_names_feed(page, f.provider, f.external_id)
      and jsonb_typeof(i.item) = 'object'
      and i.item ->> 'date' between to_char((since at time zone 'UTC') - interval '36 hours', 'YYYY-MM-DD')
                                and to_char((until at time zone 'UTC') - interval '10 hours', 'YYYY-MM-DD')
      and e.ends >= since and e.ends < until);
$$;
revoke execute on function public.feeds_turn_between(uuid, jsonb, timestamptz, timestamptz) from public, anon, authenticated;

-- ── The daily refresh's pages ───────────────────────────────────────────────────────────────
-- As in 20261204100000_manual_publishing.sql (the blocks visitors see, shown_page), and a page whose synced show ended
-- at its venue in the window (feeds_turn_between, asked with the same shown page, so a feed only the private working
-- copy names does not make a page due). Signature, security definer, search_path and grants unchanged.
create or replace function public.pages_due_refresh(since timestamptz, until timestamptz, after text default '')
returns table (username text)
language sql stable security definer set search_path = '' as $$
  select p.username::text
  from public.profiles p
  join public.sites s on s.profile_id = p.id
  left join public.site_releases r on r.profile_id = s.profile_id
  cross join lateral (select public.shown_page(s.page, r.page) as page) v
  where until > since and until - since <= interval '7 days'
    and p.username::text > coalesce(after, '')
    and p.status = 'active' and s.onboarded
    and jsonb_typeof(v.page -> 'blocks') = 'array'
    and (
      exists (
        select 1 from jsonb_array_elements(v.page -> 'blocks') as e (block)
        where public.block_turns_between(e.block, since, until)
      )
      or public.feeds_turn_between(p.id, v.page, since, until)
    )
  order by p.username::text
  limit 1000;
$$;
revoke execute on function public.pages_due_refresh(timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.pages_due_refresh(timestamptz, timestamptz, text) to service_role;
