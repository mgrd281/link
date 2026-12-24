-- The opening hours a creator page may show (programme D4 item 3; ADR 0110 §7).
--
-- New: booking_opening_days(uuid, date, integer), internal: the real opening times of the next days, in the account's zone:
--   the weekday's hours or the date's own (booking_day_overrides), without holidays and time off.
-- Changed: booking_hours_for(uuid, jsonb), copied whole from 20261220100000_bookings.sql: beside timeZone and days it answers
--   'opening' (14 days), only when the owner said the booking hours are the opening hours, the account has a studio and
--   the public page has a booking block that shows its hours: the days leave out every hour off to the minute, so they go
--   out only where the page draws them. Every other account's answer is the same as before.
--
-- Tests: supabase/tests/bookings.test.sql.
-- Hosted: docs/SUPABASE_SETUP.md (entry and go-live row of this file). Never apply it to the hosted project without the
-- founder's go-ahead. The app works without it: no 'opening', no opening line.
--
-- Rollback: run booking_hours_for's definition from 20261220100000_bookings.sql again as `create or replace`, then
--   drop function public.booking_opening_days(uuid, date, integer);

do $$
begin
  if to_regprocedure('public.booking_hours_for(uuid, jsonb)') is null
    or to_regprocedure('public.booking_holidays(text, date, date)') is null then
    raise exception 'booking_opening needs 20261220100000_bookings.sql first';
  end if;
end;
$$;

create function public.booking_opening_days(account uuid, first_day date, day_count integer) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('day', d.day,
      'ranges', case when c.closed then '[]'::jsonb else coalesce(r.ranges, '[]'::jsonb) end) order by d.day)
  from public.booking_settings s
  cross join lateral (
    select first_day + g.n as day from generate_series(0, least(greatest(day_count, 1), 31) - 1) as g (n)
  ) d
  -- From the day's first midnight to the next day's: where the clocks go back across midnight (the Azores) a day has two,
  -- and `at time zone` names the second.
  cross join lateral (
    select min(m.at) filter (where m.n = 0) as starts, min(m.at) filter (where m.n = 1) as ends
    from (
      select g.n, ((d.day + g.n)::timestamp at time zone s.time_zone) - b.back as at
      from generate_series(0, 1) as g (n), (values (interval '0'), (interval '1 hour')) as b (back)
    ) m
    where (m.at at time zone s.time_zone)::date = d.day + m.n
  ) whole
  cross join lateral (
    select exists (
      select 1 from public.booking_holidays(s.holiday_region, d.day, d.day) hd
      left join public.booking_holiday_overrides ho on ho.profile_id = s.profile_id and ho.day = hd.day
      where (not hd.partial and coalesce(ho.open, false) = false) or (hd.partial and ho.open = false)
    ) or exists (
      select 1 from public.booking_time_off t where t.profile_id = s.profile_id and t.days @> d.day
    ) as closed
  ) c
  -- Minutes of the studio's own clock, as booking_time_problems() reads them: the hours stay as they were entered, so a
  -- minute the clock skips in spring simply never comes, and an hour it repeats in autumn counts both times.
  cross join lateral (
    select jsonb_agg(jsonb_build_array(lower(p.piece), upper(p.piece)) order by lower(p.piece)) as ranges
    from unnest((
      select coalesce(range_agg(int4range(h.start_minute, h.end_minute)), '{}'::int4multirange)
      from (
        select w.start_minute, w.end_minute from public.booking_hours w
        where w.profile_id = s.profile_id and w.weekday = extract(isodow from d.day)::smallint
          and not exists (select 1 from public.booking_day_overrides o where o.profile_id = s.profile_id and o.day = d.day)
        union all
        select o.start_minute, o.end_minute from public.booking_day_overrides o
        where o.profile_id = s.profile_id and o.day = d.day
      ) h
    ) - (
      -- Hours off are instants. On a day whose clock goes back inside them the minutes alone cannot say which of the two
      -- hours is meant: they then take in both, so the page is closed too long that night and never open by mistake.
      select coalesce(range_agg(int4range(greatest(least(o.from_minute, o.to_minute - o.minutes), 0),
          least(greatest(o.to_minute, o.from_minute + o.minutes), 1440))), '{}'::int4multirange)
      from public.booking_time_off t
      cross join lateral (select t.span * tstzrange(whole.starts, whole.ends) as span) cut
      cross join lateral (
        select floor(extract(epoch from ((lower(cut.span) at time zone s.time_zone) - d.day::timestamp)) / 60)::integer as from_minute,
          ceil(extract(epoch from ((upper(cut.span) at time zone s.time_zone) - d.day::timestamp)) / 60)::integer as to_minute,
          ceil(extract(epoch from (upper(cut.span) - lower(cut.span))) / 60)::integer as minutes
      ) o
      where t.profile_id = s.profile_id and t.span && tstzrange(whole.starts, whole.ends)
    )) as p (piece)
  ) r
  where s.profile_id = account;
$$;

revoke execute on function public.booking_opening_days(uuid, date, integer) from public, anon, authenticated;

create or replace function public.booking_hours_for(account uuid, shown jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when shown is null or jsonb_typeof(shown -> 'page') is distinct from 'object' or public.booking_hidden(account) then null
    else (
      select jsonb_build_object('timeZone', s.time_zone, 'days', d.days)
        || case
          when s.hours_are_opening
            and jsonb_path_exists(shown, '$.page.blocks[*] ? (@.type == "booking" && @.hours == true && !(@.visible == false))')
            and exists (select 1 from public.booking_places p where p.profile_id = s.profile_id and p.kind = 'studio')
          then jsonb_build_object('opening',
            public.booking_opening_days(s.profile_id, (now() at time zone s.time_zone)::date, 14))
          else '{}'::jsonb
        end
      from public.booking_settings s
      cross join lateral (
        select jsonb_agg(jsonb_build_object('weekday', w.weekday, 'ranges', w.ranges) order by w.weekday) as days
        from (
          select h.weekday, jsonb_agg(jsonb_build_array(h.start_minute, h.end_minute) order by h.start_minute) as ranges
          from public.booking_hours h
          where h.profile_id = s.profile_id
          group by h.weekday
        ) w
      ) d
      where s.profile_id = account and d.days is not null)
  end;
$$;
