-- The slot engine's read (ADR 0110 §6, plan B3 slice 2; docs/DECISIONS/0110-appointments.md).
--
-- booking_availability gains `options`: each option of the account's active services with its duration, the time it
-- keeps free before and after (the service's buffer plus the place's travel), and its notice and window (the
-- service's, else the settings'), exactly the numbers booking_slot_problems judges a start by. Without them
-- apps/web/src/features/bookings/slots.ts could not tell a slot next to a booking from a taken one: the offer
-- (booking_offer_for) is public and carries neither buffers nor travel. Nothing else changes.
--
-- Copied from 20261220100000_bookings.sql (the whole body; only the `options` key is new). Same signature, security
-- definer and search_path; `create or replace` keeps the grants (service role only), so the generated types do not
-- change. Tests: supabase/tests/bookings.test.sql (the key and its numbers);
-- apps/web/src/features/bookings/slots-sql.test.ts (engine against SQL, 10,000 random cases, local stack).
--
-- Rollback: run the definition of booking_availability from 20261220100000_bookings.sql again.

/**
 * Everything the slot engine (features/bookings/slots.ts) needs for the account's local dates `from_day` to `to_day`
 * (at most 31): hours, overrides, time off, holidays with the account's overrides, live bookings with their buffers and
 * travel times (minus `except_booking`), busy spans (slice 7), the live bookings per local day and the options of the
 * active services with their duration, buffers plus travel, notice and window. Null while the account has no offer.
 */
create or replace function public.booking_availability(handle text, from_day date, to_day date, except_booking uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  account uuid;
  s public.booking_settings;
  range_from timestamptz;
  range_to timestamptz;
begin
  if from_day is null or to_day is null or to_day < from_day
    or to_day - from_day >= public.booking_limit('availability_max_days') then
    raise exception 'linkyo:range' using errcode = 'P0001';
  end if;
  select p.id into account from public.profiles p where p.username = lower(trim(handle))::extensions.citext;
  if account is null or public.booking_offer_for(account, public.public_page(handle)) is null then
    return null;
  end if;
  select * into s from public.booking_settings x where x.profile_id = account;
  range_from := from_day::timestamp at time zone s.time_zone;
  range_to := (to_day + 1)::timestamp at time zone s.time_zone;
  return jsonb_build_object(
    'timeZone', s.time_zone,
    'holidayRegion', s.holiday_region,
    'slotStepMinutes', s.slot_step_minutes,
    'dailyCap', s.daily_cap,
    'hours', coalesce((
      select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'start', h.start_minute, 'end', h.end_minute)
        order by h.weekday, h.start_minute)
      from public.booking_hours h where h.profile_id = account), '[]'::jsonb),
    'overrides', coalesce((
      select jsonb_agg(jsonb_build_object('day', o.day, 'start', o.start_minute, 'end', o.end_minute) order by o.day, o.start_minute)
      from public.booking_day_overrides o where o.profile_id = account and o.day between from_day and to_day), '[]'::jsonb),
    'timeOff', coalesce((
      select jsonb_agg(case when x.days is not null
          then jsonb_build_object('fromDay', lower(x.days), 'toDay', upper(x.days) - 1)
          else jsonb_build_object('from', lower(x.span), 'to', upper(x.span)) end
        order by coalesce(lower(x.days)::timestamp at time zone s.time_zone, lower(x.span)))
      from public.booking_time_off x
      where x.profile_id = account and (x.days && daterange(from_day, to_day, '[]')
        or x.span && tstzrange(range_from - interval '24 hours', range_to + interval '24 hours'))), '[]'::jsonb),
    'holidays', coalesce((
      select jsonb_agg(jsonb_build_object('day', hd.day, 'name', hd.name, 'partial', hd.partial,
          'closed', case when hd.partial then ho.open is not distinct from false else coalesce(ho.open, false) = false end)
        order by hd.day, hd.name)
      from public.booking_holidays(s.holiday_region, from_day, to_day) hd
      left join public.booking_holiday_overrides ho on ho.profile_id = account and ho.day = hd.day), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('start', b.starts_at, 'end', b.ends_at, 'before', b.buffer_before + b.travel_before,
          'after', b.buffer_after + b.travel_after) order by b.starts_at)
      from public.bookings b
      where b.profile_id = account and b.status in ('pending_code', 'requested', 'confirmed')
        and b.id is distinct from except_booking
        and b.slot && tstzrange(range_from - interval '24 hours', range_to + interval '24 hours')), '[]'::jsonb),
    'busy', '[]'::jsonb,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object('id', so.id, 'serviceId', v.id, 'minutes', so.minutes,
          'before', v.buffer_before + p.travel_before, 'after', v.buffer_after + p.travel_after,
          'minNoticeMinutes', coalesce(v.min_notice_minutes, s.min_notice_minutes),
          'maxDaysAhead', coalesce(v.max_days_ahead, s.max_days_ahead))
        order by v.position, v.created_at, v.id, so.position, so.minutes, so.id)
      from public.booking_service_options so
      join public.booking_services v on v.id = so.service_id
      join public.booking_places p on p.id = so.place_id
      where so.profile_id = account and v.active), '[]'::jsonb),
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('day', c.local_day, 'count', c.n) order by c.local_day)
      from (
        select (b.starts_at at time zone s.time_zone)::date as local_day, count(*) as n
        from public.bookings b
        where b.profile_id = account and b.status in ('pending_code', 'requested', 'confirmed')
          and b.id is distinct from except_booking and b.starts_at >= range_from and b.starts_at < range_to
        group by 1
      ) c), '[]'::jsonb));
end;
$$;

