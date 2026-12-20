-- Appointment booking: the fixes of the B2/B3 review (ADR 0110 §4, §5, §8–§10, §17;
-- docs/DECISIONS/0110-appointments.md, "Merge notes", B3 review).
--
-- 1. The owner's writes that mail someone run for the service role only. booking_owner_add, _move, _cancel, _decide,
--    _resend and booking_notify_email_start were granted to authenticated, so any signed-in account could call them
--    from the browser with an HMAC of its choosing and mail any address without the per-address cap. They now take the
--    account first (`account uuid`, checked by booking_owner_of: active, else 'linkyo:forbidden') and only
--    POST /api/bookings/owner (plan B6) calls them after requireUser, with the HMACs it computes. Each booking keeps
--    the address's HMAC under the global subkey (bookings.email_global_hmac, never granted to a client, purged with the
--    personal fields), so every mail of the owner to a visitor (add, move, cancel, decide, resend) and every
--    notification-address code counts against the cap across Linkyo (booking_mail_take, email_global_day = 10 a Berlin
--    day): over it a move, cancel or decision stands without its mail (mailed: false), a resend or a code is refused
--    ('linkyo:limit', detail 'email'). A booking's e-mails are resent at most 3 times a Berlin day
--    (owner_resends_booking_day; 'linkyo:limit', detail 'resend').
-- 2. booking_visitor_reschedule runs the gate (booking_offer_for over public_page, 'linkyo:unavailable') as
--    booking_create does, and keeps the booking's option: another option or one deleted since is 'linkyo:option', so a
--    confirmed booking can no longer move onto an option that asks for approval.
-- 3. Erasure: booking_forget and booking_purge zero bookings.request_hash (a visitor's is SHA-256 over their name,
--    address and details, which confirms a guess offline) and clear the global HMAC; owners no longer read
--    idempotency_key and request_hash (column grant).
-- 4. Lock order: every writer takes the profile row in key share before booking_settings (booking_settings_lock,
--    booking_create, booking_code, the visitor's writes, booking_cancel_all_future). An account's deletion locks the
--    profile row first and then cascades to booking_settings; a writer that held the settings and then inserted a
--    booking (whose foreign key takes the profile row) deadlocked with it (40P01, reproduced with two sessions).
-- 5. booking_create looks the visitor's zone up in pg_timezone_names before the lock (10 to 17 ms a call, measured
--    locally), only for a value shaped like a zone name; the visitors' bookings of a day are counted through the new
--    partial index bookings_visitor_created.
-- 6. booking_availability's options carry their approval (place, service, settings), and booking_slot_allowed applies
--    booking_create's request rule, so the slot engine never offers a start of a manual option that the request margin
--    refuses ('notice': at least(t + 24 h, starts_at − 30 min) under 15 minutes away).
--
-- Copied whole, each changed only as its comment says: booking_limit, booking_settings_lock, booking_forget,
-- booking_slot_allowed, booking_create, booking_code, booking_visitor_cancel, booking_visitor_reschedule,
-- booking_visitor_forget, booking_email_correct, booking_cancel_all_future, booking_owner_add, booking_owner_move,
-- booking_owner_cancel, booking_owner_decide, booking_owner_resend, booking_notify_email_start, my_booking and
-- booking_purge from 20261220100000_bookings.sql; booking_availability from 20261220110000_booking_engine.sql. The
-- replaced functions keep their signatures, security definer, search_path, lock_timeout and grants; the six owner
-- writes are dropped and created again with `account uuid` first and granted to the service role only, so the
-- generated types change for them. Tests: supabase/tests/bookings.test.sql; apps/web/e2e/bookings-db-real.spec.ts (the
-- deletion against a held settings row, two sessions); apps/web/src/features/bookings/slots-sql.test.ts.
--
-- Rollback (in this order):
--   drop function public.booking_owner_add(uuid, jsonb),
--     public.booking_owner_move(uuid, uuid, timestamptz, uuid, uuid, boolean, text),
--     public.booking_owner_cancel(uuid, uuid, text), public.booking_owner_decide(uuid, uuid, boolean, text),
--     public.booking_owner_resend(uuid, uuid), public.booking_notify_email_start(uuid, text, text);
--   run the definitions of booking_limit, booking_settings_lock, booking_forget, booking_slot_allowed, booking_create,
--     booking_code, booking_visitor_cancel, booking_visitor_reschedule, booking_visitor_forget, booking_email_correct,
--     booking_cancel_all_future, booking_notify_email_start, booking_owner_add, booking_owner_move,
--     booking_owner_cancel, booking_owner_decide, booking_owner_resend, my_booking and booking_purge from
--     20261220100000_bookings.sql again, with its grants of the six owner writes to authenticated, and
--     booking_availability from 20261220110000_booking_engine.sql;
--   drop function public.booking_mail_take(text, uuid, uuid, timestamptz), public.booking_owner_of(uuid);
--   grant select (idempotency_key, request_hash) on public.bookings to authenticated;
--   drop index public.bookings_visitor_created;
--   alter table public.bookings drop column email_global_hmac;

-- ── The bookings: the address's global HMAC, the visitors' bookings of a day, the owners' columns ──
-- HMAC of the normalised address under the global subkey (computed by the route, as email_hmac is under the account's):
-- the owner's later mails to the visitor count against the address's cap across Linkyo. Purged with the personal
-- fields; no client reads it.
alter table public.bookings add column email_global_hmac text
  constraint email_global_hmac_format check (email_global_hmac is null or email_global_hmac ~ '^[0-9a-f]{64}$');
-- booking_create's daily count of an account's visitor bookings (account_day), read under the settings lock.
create index bookings_visitor_created on public.bookings (profile_id, created_at) where source = 'visitor';
-- The request hash and the idempotency key stay with the server: an owner has no use for them, and a visitor's request
-- hash is SHA-256 over their details.
revoke select (idempotency_key, request_hash) on public.bookings from authenticated;

-- ── The numbers: the owner's resends of one booking a day ────────────────────────────────
/**
 * Every number of the bookings in SQL (ADR §5, §10, §12, §17). apps/web/src/features/bookings/limits.ts holds the
 * same values; limits.test.ts reads this case map in the newest migration that defines booking_limit.
 */
create or replace function public.booking_limit(limit_name text) returns integer
language plpgsql immutable set search_path = '' as $$
declare
  value integer;
begin
  value := case limit_name
    when 'ip_account_day' then 5
    when 'ip_global_day' then 15
    when 'email_account_upcoming' then 3
    when 'account_day' then 100
    when 'open_holds_ip_account' then 3
    when 'open_holds_account' then 5
    when 'email_global_day' then 10
    when 'owner_emails_day' then 20
    when 'owner_emails_day_new' then 5
    when 'owner_new_account_days' then 7
    when 'owner_resends_booking_day' then 3
    when 'link_resend_email_day' then 3
    when 'link_resend_ip_hour' then 10
    when 'manage_code_tries_hour' then 5
    when 'hold_code_minutes' then 10
    when 'hold_code_tries' then 5
    when 'hold_code_sends' then 4
    when 'hold_extensions' then 1
    when 'hold_extension_minutes' then 10
    when 'notify_code_minutes' then 10
    when 'notify_code_tries' then 5
    when 'notify_code_sends_day' then 3
    when 'max_places' then 6
    when 'max_services' then 20
    when 'max_options' then 8
    when 'max_ranges_per_day' then 6
    when 'request_hours' then 24
    when 'request_margin_minutes' then 30
    when 'request_min_minutes' then 15
    when 'first_send_lease_seconds' then 120
    when 'reminder_lead_minutes' then 5
    when 'reminder_cutoff_minutes' then 15
    when 'correct_minutes' then 15
    when 'link_resend_expiry_minutes' then 60
    when 'availability_max_days' then 31
    when 'dpa_grace_days' then 30
    when 'purge_hold_days' then 1
    when 'purge_closed_days' then 30
    when 'purge_outbox_days' then 7
    when 'purge_limits_days' then 1
  end;
  if value is null then
    raise exception 'linkyo:unknownLimit' using errcode = 'P0001', detail = coalesce(limit_name, 'null');
  end if;
  return value;
end;
$$;

-- ── The owner's account and the per-address cap of the owner's mails ───────────────────────
/** The account of an owner's write: the route's signed-in user (requireUser), while active; else 'linkyo:forbidden'. */
create function public.booking_owner_of(account uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if account is null or not public.is_active(account) then
    raise exception 'linkyo:forbidden' using errcode = 'P0001';
  end if;
  return account;
end;
$$;

/**
 * Whether one more e-mail may go to the address behind `address_key` (its HMAC under the global subkey) on this Berlin
 * day, counting it when it may: the cap across Linkyo (email_global_day, ADR §10) that a visitor's bookings count
 * against holds for the owner's mails to that address too. Without a key: false, nothing counted.
 */
create function public.booking_mail_take(address_key text, account uuid, booking uuid, moment timestamptz)
returns boolean
language plpgsql set search_path = '' as $$
begin
  if coalesce(address_key, '') !~ '^[0-9a-f]{64}$' or (select count(*) from public.booking_limits l
      where l.scope = 'booking_email' and l.key = address_key and l.at >= public.booking_day_start(moment))
      >= public.booking_limit('email_global_day') then
    return false;
  end if;
  insert into public.booking_limits (key, profile_id, booking_id, scope, at)
    values (address_key, account, booking, 'booking_email', moment);
  return true;
end;
$$;

revoke execute on function public.booking_owner_of(uuid), public.booking_mail_take(text, uuid, uuid, timestamptz)
  from public, anon, authenticated;

-- ── The lock order, and what erasure clears ──────────────────────────────────────────────
/**
 * The account's settings row, created on first use (owner_locale from the profile; discreet e-mails for the lawyer and
 * business kinds, ADR §11) and locked: the lock that serialises every booking write of one account, taken after the
 * profile row in key share (gone: 'linkyo:notFound'). Callers declare `set lock_timeout = '3s'`.
 */
create or replace function public.booking_settings_lock(account uuid) returns public.booking_settings
language plpgsql set search_path = '' as $$
declare
  s public.booking_settings;
begin
  -- The profile first, in key share (what the bookings' foreign key takes for an insert), then the settings: an
  -- account's deletion locks its profile row before the cascade reaches booking_settings, so a writer that held the
  -- settings and then needed the profile could wait on it in a circle (40P01).
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  insert into public.booking_settings (profile_id, owner_locale, discreet_emails)
    select p.id, p.locale, coalesce(si.kind in ('lawyer', 'business'), false)
    from public.profiles p left join public.sites si on si.profile_id = p.id
    where p.id = account
  on conflict (profile_id) do nothing;
  select * into s from public.booking_settings x where x.profile_id = account for update;
  if s.profile_id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  return s;
end;
$$;

/**
 * Forgets the visitor of these bookings (ADR §9 "Meine Angaben löschen", §17's erasure): name, e-mail, phone,
 * address, note, cancel_reason, both HMACs and zone set to null and the request hash zeroed (a visitor's is SHA-256
 * over their details, so it could confirm a guess); every outbox snapshot of them emptied and their queued rows
 * superseded (nothing about a forgotten visitor leaves any more); a 'forgotten' event each; the manage links revoked
 * (token_version + 1).
 */
create or replace function public.booking_forget(ids uuid[], actor text, moment timestamptz) returns integer
language plpgsql set search_path = '' as $$
declare
  changed integer;
begin
  update public.booking_notifications n
    set state = case when n.state = 'queued' then 'superseded' else n.state end,
      last_error = case when n.state = 'queued' then 'forgotten' else n.last_error end,
      finished_at = case when n.state = 'queued' then moment else n.finished_at end,
      snapshot = '{}'::jsonb
    where n.booking_id = any (ids);
  with gone as (
    update public.bookings b set visitor_name = null, visitor_email = null, visitor_phone = null, visitor_address = null,
      visitor_note = null, cancel_reason = null, email_hmac = null, email_global_hmac = null, visitor_time_zone = null,
      request_hash = repeat('0', 64), token_version = b.token_version + 1, updated_at = moment
    where b.id = any (ids)
    returning b.id, b.profile_id
  ), logged as (
    insert into public.booking_events (booking_id, profile_id, at, actor, action)
      select g.id, g.profile_id, moment, booking_forget.actor, 'forgotten' from gone g
    returning 1
  )
  select count(*) into changed from logged;
  return changed;
end;
$$;

-- ── The engine's read and the stale-time check: the approval's request margin ────────────
/**
 * Everything the slot engine (features/bookings/slots.ts) needs for the account's local dates `from_day` to `to_day`
 * (at most 31): hours, overrides, time off, holidays with the account's overrides, live bookings with their buffers and
 * travel times (minus `except_booking`), busy spans (slice 7), the live bookings per local day and the options of the
 * active services with their duration, buffers plus travel, notice, window and approval (place, service, settings: a
 * manual option's start needs booking_create's request margin too). Null while the account has no offer.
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
          'maxDaysAhead', coalesce(v.max_days_ahead, s.max_days_ahead),
          'approval', coalesce(p.approval, v.approval, s.approval))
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

/**
 * Re-checks a time read from an address (a stale `?start=`, ADR §8) without writing: true while it is bookable, by
 * booking_slot_problems and, for an option that asks for approval, by booking_create's request rule (a request lapses
 * at least(t + 24 h, starts_at − 30 min) and is refused with 'notice' when that is under 15 minutes away).
 */
create or replace function public.booking_slot_allowed(handle text, slot_option uuid, slot_start timestamptz,
  except_booking uuid default null) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  account uuid;
  moment timestamptz;
begin
  select p.id into account from public.profiles p where p.username = lower(trim(handle))::extensions.citext;
  if account is null or public.booking_offer_for(account, public.public_page(handle)) is null then
    return false;
  end if;
  moment := public.booking_clock();
  if cardinality(public.booking_slot_problems(account, slot_option, slot_start, moment, except_booking)) > 0 then
    return false;
  end if;
  return not exists (
      select 1 from public.booking_service_options so
      join public.booking_services v on v.id = so.service_id
      join public.booking_places p on p.id = so.place_id
      join public.booking_settings s on s.profile_id = so.profile_id
      where so.id = slot_option and so.profile_id = account and coalesce(p.approval, v.approval, s.approval) = 'manual')
    or least(moment + make_interval(hours => public.booking_limit('request_hours')),
      slot_start - make_interval(mins => public.booking_limit('request_margin_minutes')))
      >= moment + make_interval(mins => public.booking_limit('request_min_minutes'));
end;
$$;

-- ── The visitor's writes ─────────────────────────────────────────────────────────────────
/**
 * Books a time, in one transaction: lock the account's settings (lock_timeout 3 s, 55P03 beyond), take the clock,
 * answer a repeated idempotency key with the first answer (another request_hash: 'linkyo:key_reuse'), end lapsed
 * holds and requests, check the gate (no public page: 'linkyo:notPublic'; no offer: 'linkyo:unavailable'), the
 * option ('linkyo:option' / 'linkyo:service'), the fields ('linkyo:invalid', detail the field), the time
 * ('linkyo:notice', 'window', 'closed', 'cap', 'taken'), the limits (refused: 'linkyo:limit' with detail 'email',
 * 'ip_holds' or 'account_holds'; above the soft thresholds, or with `escalate` from the route's form-start signal, the
 * booking becomes a pending_code hold), then the status by the option's approval (place, service, settings): a request
 * expires at least(t + 24 h, starts_at − 30 min) and is refused with 'linkyo:notice' when that is under 15 minutes
 * away. The reference is retried up to five times on a collision. First sends are inserted already claimed and
 * returned: {id, reference, status, token_version, starts_at, ends_at, expires_at, sequence, claim, notifications}.
 * Input: handle, option_id, service_id (optional, for the answer 'service'), starts_at, name, email, phone, address,
 * note, locale, time_zone, email_hmac and global_hmac (64 hex, computed by the route; both kept on the booking, so the
 * owner's later mails count against the address's cap too), ip_key, escalate, idempotency_key and request_hash
 * (SHA-256 of the normalised request). The zone is looked up before the lock, the profile row is taken in key share
 * before the settings (the order of an account's deletion).
 */
create or replace function public.booking_create(input jsonb) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  handle text := lower(trim(coalesce(input ->> 'handle', '')));
  request_key uuid;
  request_digest text := input ->> 'request_hash';
  start_at timestamptz;
  chosen_option uuid;
  chosen_service uuid;
  in_name text := nullif(trim(input ->> 'name'), '');
  in_email text := nullif(lower(trim(input ->> 'email')), '');
  in_phone text := nullif(trim(input ->> 'phone'), '');
  in_address text := nullif(trim(input ->> 'address'), '');
  in_note text := nullif(trim(input ->> 'note'), '');
  in_locale text := case when input ->> 'locale' in ('de', 'en', 'ar') then input ->> 'locale' else 'de' end;
  in_zone text;
  address_hmac text := input ->> 'email_hmac';
  global_hmac text := input ->> 'global_hmac';
  ip_key text := nullif(input ->> 'ip_key', '');
  escalate boolean := coalesce(input -> 'escalate' = 'true'::jsonb, false);
  account uuid;
  s public.booking_settings;
  moment timestamptz;
  day_start timestamptz;
  existing public.bookings;
  b public.bookings;
  o record;
  answer text;
  new_status text;
  expiry timestamptz;
  new_id uuid := gen_random_uuid();
  hold_code text;
  violated text;
  first_claim uuid := gen_random_uuid();
  notes jsonb := '[]'::jsonb;
begin
  begin
    request_key := (input ->> 'idempotency_key')::uuid;
    start_at := (input ->> 'starts_at')::timestamptz;
    chosen_option := (input ->> 'option_id')::uuid;
    chosen_service := (input ->> 'service_id')::uuid;
  exception when others then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end;
  if request_key is null or coalesce(request_digest, '') !~ '^[0-9a-f]{64}$' or start_at is null
    or chosen_option is null or extract(second from start_at) <> 0 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end if;
  select p.id into account from public.profiles p where p.username = handle::extensions.citext;
  if account is null then
    raise exception 'linkyo:notPublic' using errcode = 'P0001';
  end if;
  -- The visitor's zone (the route canonicalised it, features/bookings/zones.ts), looked up before the lock: reading
  -- pg_timezone_names takes 10 to 17 ms, too long to hold every booking write of the account for.
  if input ->> 'time_zone' ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}$' then
    select z.name into in_zone from pg_catalog.pg_timezone_names z where z.name = input ->> 'time_zone';
  end if;
  -- 1. The profile in key share (as booking_settings_lock: the order of an account's deletion), the lock of every
  -- booking write of this account, then 2. the clock.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notPublic' using errcode = 'P0001';
  end if;
  select * into s from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  -- 3. Idempotency.
  select * into existing from public.bookings x where x.profile_id = account and x.idempotency_key = request_key;
  if existing.id is not null then
    if existing.request_hash <> request_digest then
      raise exception 'linkyo:key_reuse' using errcode = 'P0001';
    end if;
    return public.booking_answer(existing, null, '[]'::jsonb);
  end if;
  -- 4. Lapsed holds and requests of the account.
  perform public.booking_expire_due(account, moment);
  -- 5. The gate.
  if public.public_page(handle) is null then
    raise exception 'linkyo:notPublic' using errcode = 'P0001';
  end if;
  if s.profile_id is null or public.booking_offer_for(account, public.public_page(handle), moment) is null then
    raise exception 'linkyo:unavailable' using errcode = 'P0001';
  end if;
  -- 6. The option: duration, place and price come from the rows, never from the client.
  select so.id, so.service_id, so.minutes, so.price_mode, so.price_cents, v.title, v.currency, v.active, v.buffer_before,
      v.buffer_after, coalesce(p.approval, v.approval, s.approval) as approval, p.kind, p.label, p.detail,
      p.travel_before, p.travel_after
    into o
    from public.booking_service_options so
    join public.booking_services v on v.id = so.service_id
    join public.booking_places p on p.id = so.place_id
    where so.id = chosen_option and so.profile_id = account
      and (chosen_service is null or so.service_id = chosen_service);
  if o.id is null then
    if chosen_service is not null and not exists (
      select 1 from public.booking_services v where v.id = chosen_service and v.profile_id = account and v.active) then
      raise exception 'linkyo:service' using errcode = 'P0001';
    end if;
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  if not o.active then
    raise exception 'linkyo:service' using errcode = 'P0001';
  end if;
  -- The fields the settings and the place ask for.
  if in_name is null or char_length(in_name) > 80 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'name';
  end if;
  if in_email is null or char_length(in_email) > 254 or in_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'email';
  end if;
  if coalesce(address_hmac, '') !~ '^[0-9a-f]{64}$' or coalesce(global_hmac, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'hmac';
  end if;
  if s.phone_field = 'off' then
    in_phone := null;
  elsif (s.phone_field = 'required' and in_phone is null) or char_length(in_phone) > 32 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'phone';
  end if;
  if not s.note_field then
    in_note := null;
  elsif char_length(in_note) > 500 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'note';
  end if;
  if o.kind <> 'visit' then
    in_address := null;
  elsif in_address is null or char_length(in_address) > 200 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'address';
  end if;
  -- 7. The time.
  answer := public.booking_visitor_answer(public.booking_slot_problems(account, chosen_option, start_at, moment, null));
  if answer is not null then
    raise exception 'linkyo:%', answer using errcode = 'P0001';
  end if;
  -- 8. Limits (ADR §10): refusals first, then escalation.
  day_start := public.booking_day_start(moment);
  if (select count(*) from public.booking_limits l
      where l.scope = 'booking_email' and l.key = global_hmac and l.at >= day_start) >= public.booking_limit('email_global_day') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'email';
  end if;
  escalate := escalate
    or (ip_key is not null and (select count(*) from public.booking_limits l
      where l.scope = 'booking_ip' and l.key = ip_key and l.profile_id = account and l.at >= day_start)
      >= public.booking_limit('ip_account_day'))
    or (ip_key is not null and (select count(*) from public.booking_limits l
      where l.scope = 'booking_ip' and l.key = ip_key and l.at >= day_start) >= public.booking_limit('ip_global_day'))
    or (select count(*) from public.bookings x
      where x.profile_id = account and x.email_hmac = address_hmac and x.status in ('pending_code', 'requested', 'confirmed')
        and x.ends_at > moment) >= public.booking_limit('email_account_upcoming')
    or (select count(*) from public.bookings x
      where x.profile_id = account and x.source = 'visitor' and x.created_at >= day_start) >= public.booking_limit('account_day');
  if escalate then
    if ip_key is not null and (select count(*) from public.booking_limits l join public.bookings x on x.id = l.booking_id
        where l.scope = 'booking_ip' and l.key = ip_key and l.profile_id = account and x.status = 'pending_code'
          and x.expires_at > moment) >= public.booking_limit('open_holds_ip_account') then
      raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'ip_holds';
    end if;
    if (select count(*) from public.bookings x
        where x.profile_id = account and x.status = 'pending_code' and x.expires_at > moment)
        >= public.booking_limit('open_holds_account') then
      raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'account_holds';
    end if;
  end if;
  -- 9. The status.
  if escalate then
    new_status := 'pending_code';
    expiry := moment + make_interval(mins => public.booking_limit('hold_code_minutes'));
    hold_code := public.booking_code_new();
  elsif o.approval = 'manual' then
    new_status := 'requested';
    expiry := least(moment + make_interval(hours => public.booking_limit('request_hours')),
      start_at - make_interval(mins => public.booking_limit('request_margin_minutes')));
    if expiry < moment + make_interval(mins => public.booking_limit('request_min_minutes')) then
      raise exception 'linkyo:notice' using errcode = 'P0001';
    end if;
  else
    new_status := 'confirmed';
  end if;
  -- 10. Insert, retrying the reference on a collision.
  for attempt in 1 .. 5 loop
    begin
      insert into public.bookings (id, reference, profile_id, service_id, option_id, service_title, minutes, price_mode,
          price_cents, currency, place_kind, place_label, place_detail, buffer_before, buffer_after, travel_before,
          travel_after, starts_at, ends_at, status, source, visitor_name, visitor_email, visitor_phone, visitor_address,
          visitor_note, visitor_locale, visitor_time_zone, email_hmac, email_global_hmac, hold_code_hash, hold_code_sends,
          expires_at,
          idempotency_key, request_hash, confirmed_at, created_at, updated_at)
        values (new_id, public.booking_reference_new(), account, o.service_id, o.id, o.title, o.minutes, o.price_mode,
          o.price_cents, o.currency, o.kind, o.label, o.detail, o.buffer_before, o.buffer_after, o.travel_before,
          o.travel_after, start_at, start_at + make_interval(mins => o.minutes), new_status, 'visitor', in_name, in_email,
          in_phone, in_address, in_note, in_locale, in_zone, address_hmac, global_hmac,
          case when hold_code is not null then public.booking_code_hash(new_id, hold_code) end,
          case when hold_code is not null then 1 else 0 end, expiry, request_key, request_digest,
          case when new_status = 'confirmed' then moment end, moment, moment)
        returning * into b;
      exit;
    exception
      when unique_violation then
        get stacked diagnostics violated = constraint_name;
        if violated is distinct from 'bookings_reference_key' or attempt = 5 then
          raise;
        end if;
      when exclusion_violation then
        raise exception 'linkyo:taken' using errcode = 'P0001';
    end;
  end loop;
  -- 11. The event, the limits' counters and the outbox (first sends claimed).
  insert into public.booking_events (booking_id, profile_id, at, actor, action, new_starts_at)
    values (b.id, account, moment, 'visitor', 'created', b.starts_at);
  if ip_key is not null then
    insert into public.booking_limits (key, profile_id, booking_id, scope, at) values (ip_key, account, b.id, 'booking_ip', moment);
  end if;
  insert into public.booking_limits (key, profile_id, booking_id, scope, at) values (global_hmac, account, b.id, 'booking_email', moment);
  if new_status = 'pending_code' then
    notes := jsonb_build_array(jsonb_build_object('kind', 'code', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'code', 'visitor', moment, first_claim, 0, jsonb_build_object('code', hold_code))));
  elsif new_status = 'requested' then
    notes := jsonb_build_array(
      jsonb_build_object('kind', 'request_received', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'request_received', 'visitor', moment, first_claim)),
      jsonb_build_object('kind', 'owner_request', 'recipient', 'owner',
        'id', public.booking_notify(b, 'owner_request', 'owner', moment, first_claim)));
  else
    notes := jsonb_build_array(
      jsonb_build_object('kind', 'confirmation', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'confirmation', 'visitor', moment, first_claim)),
      jsonb_build_object('kind', 'owner_new', 'recipient', 'owner',
        'id', public.booking_notify(b, 'owner_new', 'owner', moment, first_claim)));
    perform public.booking_reminders(b, moment);
  end if;
  return public.booking_answer(b, first_claim, notes);
end;
$$;

/**
 * The code screen of a pending_code hold (ADR §5, §8, §10): 'confirm' with the 6 digits the visitor typed (5 tries in
 * total, kept across sends; the hold then moves on by the option's approval at this moment: auto → confirmed, manual →
 * requested expiring at least(t + 24 h, starts_at − 30 min), or expired with answer 'notice' when that is under 15
 * minutes away), 'resend' (a new code; 1 send + 3 resends), 'extend' ("Mehr Zeit", once, +10 minutes) and 'release'
 * ("Andere E-Mail-Adresse": the hold ends). A booking no longer on hold answers its state.
 */
create or replace function public.booking_code(hold_id uuid, code_action text, code text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  s public.booking_settings;
  b public.bookings;
  moment timestamptz;
  approval text;
  expiry timestamptz;
  new_code text;
  tries integer;
  first_claim uuid := gen_random_uuid();
  notes jsonb := '[]'::jsonb;
begin
  if code_action is null or code_action not in ('confirm', 'resend', 'extend', 'release') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'action';
  end if;
  select x.profile_id into account from public.bookings x where x.id = hold_id;
  if account is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The profile in key share before the settings, as booking_settings_lock takes them (the order of an account's
  -- deletion: its profile row, then the cascade to booking_settings), so the two never wait on each other in a circle.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into s from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = hold_id for update;
  if b.status <> 'pending_code' then
    return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('ok', b.status in ('requested', 'confirmed'));
  end if;
  if b.expires_at <= moment or code_action = 'release' then
    update public.bookings x set status = 'expired', hold_code_hash = null, updated_at = moment where x.id = b.id returning * into b;
    insert into public.booking_events (booking_id, profile_id, at, actor, action)
      values (b.id, account, moment, case when code_action = 'release' then 'visitor' else 'system' end, 'expired');
    update public.booking_notifications n set state = 'superseded', last_error = 'lapsed', snapshot = '{}'::jsonb, finished_at = moment
      where n.booking_id = b.id and n.state = 'queued';
    return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('ok', code_action = 'release');
  end if;
  if code_action = 'extend' then
    if b.extensions >= public.booking_limit('hold_extensions') then
      raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'extend';
    end if;
    update public.bookings x
      set expires_at = x.expires_at + make_interval(mins => public.booking_limit('hold_extension_minutes')),
        extensions = x.extensions + 1, updated_at = moment
      where x.id = b.id returning * into b;
    update public.booking_notifications n set expires_at = b.expires_at
      where n.booking_id = b.id and n.kind = 'code' and n.state = 'queued';
    return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('ok', true);
  end if;
  if code_action = 'resend' then
    if b.hold_code_sends >= public.booking_limit('hold_code_sends') then
      raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'code_sends';
    end if;
    new_code := public.booking_code_new();
    update public.bookings x set hold_code_hash = public.booking_code_hash(x.id, new_code),
        hold_code_sends = x.hold_code_sends + 1, updated_at = moment
      where x.id = b.id returning * into b;
    update public.booking_notifications n set state = 'superseded', last_error = 'resent', snapshot = '{}'::jsonb, finished_at = moment
      where n.booking_id = b.id and n.kind = 'code' and n.state = 'queued';
    notes := jsonb_build_array(jsonb_build_object('kind', 'code', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'code', 'visitor', moment, first_claim, b.hold_code_sends - 1,
        jsonb_build_object('code', new_code))));
    return public.booking_answer(b, first_claim, notes) || jsonb_build_object('ok', true);
  end if;
  -- confirm
  if code is null or b.hold_code_hash is null or public.booking_code_hash(b.id, trim(code)) <> b.hold_code_hash then
    tries := b.hold_code_tries + 1;
    if tries >= public.booking_limit('hold_code_tries') then
      update public.bookings x set status = 'expired', hold_code_tries = tries, hold_code_hash = null, updated_at = moment
        where x.id = b.id returning * into b;
      insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, account, moment, 'system', 'expired');
      update public.booking_notifications n set state = 'superseded', last_error = 'tries', snapshot = '{}'::jsonb, finished_at = moment
        where n.booking_id = b.id and n.state = 'queued';
    else
      update public.bookings x set hold_code_tries = tries, updated_at = moment where x.id = b.id returning * into b;
    end if;
    return public.booking_answer(b, null, '[]'::jsonb)
      || jsonb_build_object('ok', false, 'tries_left', public.booking_limit('hold_code_tries') - tries);
  end if;
  insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, account, moment, 'visitor', 'code_confirmed');
  update public.booking_notifications n set state = 'superseded', last_error = 'confirmed', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.kind = 'code' and n.state = 'queued';
  select coalesce(p.approval, v.approval, s.approval) into approval
    from public.booking_service_options so
    join public.booking_services v on v.id = so.service_id
    join public.booking_places p on p.id = so.place_id
    where so.id = b.option_id;
  if coalesce(approval, s.approval) = 'manual' then
    expiry := least(moment + make_interval(hours => public.booking_limit('request_hours')),
      b.starts_at - make_interval(mins => public.booking_limit('request_margin_minutes')));
    if expiry < moment + make_interval(mins => public.booking_limit('request_min_minutes')) then
      update public.bookings x set status = 'expired', hold_code_hash = null, updated_at = moment where x.id = b.id returning * into b;
      insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, account, moment, 'system', 'expired');
      return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('ok', true, 'answer', 'notice');
    end if;
    update public.bookings x set status = 'requested', expires_at = expiry, hold_code_hash = null, updated_at = moment
      where x.id = b.id returning * into b;
    notes := jsonb_build_array(
      jsonb_build_object('kind', 'request_received', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'request_received', 'visitor', moment, first_claim)),
      jsonb_build_object('kind', 'owner_request', 'recipient', 'owner',
        'id', public.booking_notify(b, 'owner_request', 'owner', moment, first_claim)));
  else
    update public.bookings x set status = 'confirmed', confirmed_at = moment, expires_at = null, hold_code_hash = null,
        updated_at = moment
      where x.id = b.id returning * into b;
    notes := jsonb_build_array(
      jsonb_build_object('kind', 'confirmation', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'confirmation', 'visitor', moment, first_claim)),
      jsonb_build_object('kind', 'owner_new', 'recipient', 'owner',
        'id', public.booking_notify(b, 'owner_new', 'owner', moment, first_claim)));
    perform public.booking_reminders(b, moment);
  end if;
  return public.booking_answer(b, first_claim, notes) || jsonb_build_object('ok', true);
end;
$$;

/**
 * The visitor cancels (or withdraws a request) until cancel_until_minutes before the start: cancelled_visitor,
 * sequence + 1, the reason kept (personal, purged with the rest), reminders superseded, the visitor's and the owner's
 * mails claimed. A retried key answers the state.
 */
create or replace function public.booking_visitor_cancel(manage_id uuid, manage_version smallint, reason text, request_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  s public.booking_settings;
  b public.bookings;
  moment timestamptz;
  first_claim uuid := gen_random_uuid();
  notes jsonb;
begin
  select x.profile_id into account from public.bookings x where x.id = manage_id and x.token_version = manage_version;
  if account is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The profile in key share before the settings, as booking_settings_lock takes them (the order of an account's
  -- deletion: its profile row, then the cascade to booking_settings), so the two never wait on each other in a circle.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into s from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = manage_id for update;
  if b.token_version <> manage_version then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if request_key is not null and exists (
    select 1 from public.booking_events e where e.booking_id = b.id and e.idempotency_key = request_key) then
    return public.booking_answer(b, null, '[]'::jsonb);
  end if;
  if b.status not in ('requested', 'confirmed') then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  if moment > b.starts_at - make_interval(mins => s.cancel_until_minutes) then
    raise exception 'linkyo:cutoff' using errcode = 'P0001';
  end if;
  update public.bookings x set status = 'cancelled_visitor', sequence = x.sequence + 1,
      cancel_reason = nullif(left(trim(coalesce(reason, '')), 300), ''), cancelled_at = moment, expires_at = null,
      updated_at = moment
    where x.id = b.id returning * into b;
  insert into public.booking_events (booking_id, profile_id, at, actor, action, old_starts_at, idempotency_key)
    values (b.id, account, moment, 'visitor', 'cancelled', b.starts_at, request_key);
  update public.booking_notifications n set state = 'superseded', last_error = 'cancelled', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.state = 'queued';
  notes := jsonb_build_array(
    jsonb_build_object('kind', 'cancelled', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'cancelled', 'visitor', moment, first_claim)),
    jsonb_build_object('kind', 'owner_cancelled', 'recipient', 'owner',
      'id', public.booking_notify(b, 'owner_cancelled', 'owner', moment, first_claim)));
  return public.booking_answer(b, first_claim, notes);
end;
$$;

/**
 * The visitor moves the booking (ADR §5 "Moves", §9) until the cut-off, at most reschedule_max times: the same checks
 * as a new booking, the gate included ('linkyo:unavailable' while the offer is closed), with the booking itself left
 * out (a 15-minute move onto its own old time is allowed). The option stays the booking's (another one, or one deleted
 * since, is 'linkyo:option'), and so does the status: a request stays a request with its expiry recomputed, a confirmed
 * booking stays confirmed. A move to the same time changes nothing. The key and its request hash are kept in
 * booking_events: a retry answers the first result, another payload 'linkyo:key_reuse'. sequence + 1, reminders
 * rewritten, both mails claimed.
 */
create or replace function public.booking_visitor_reschedule(manage_id uuid, manage_version smallint, move_to timestamptz,
  move_option uuid, move_key uuid, move_hash text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  s public.booking_settings;
  b public.bookings;
  logged public.booking_events;
  o record;
  moment timestamptz;
  answer text;
  handle text;
  expiry timestamptz;
  old_start timestamptz;
  target_option uuid;
  first_claim uuid := gen_random_uuid();
  notes jsonb;
begin
  if move_key is null or coalesce(move_hash, '') !~ '^[0-9a-f]{64}$' or move_to is null or extract(second from move_to) <> 0 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end if;
  select x.profile_id into account from public.bookings x where x.id = manage_id and x.token_version = manage_version;
  if account is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The profile in key share before the settings, as booking_settings_lock takes them (the order of an account's
  -- deletion: its profile row, then the cascade to booking_settings), so the two never wait on each other in a circle.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into s from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = manage_id for update;
  if b.token_version <> manage_version then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into logged from public.booking_events e where e.booking_id = b.id and e.idempotency_key = move_key;
  if logged.id is not null then
    if logged.request_hash is distinct from move_hash then
      raise exception 'linkyo:key_reuse' using errcode = 'P0001';
    end if;
    return public.booking_answer(b, null, '[]'::jsonb);
  end if;
  if b.status not in ('requested', 'confirmed') then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  if moment > b.starts_at - make_interval(mins => s.cancel_until_minutes) then
    raise exception 'linkyo:cutoff' using errcode = 'P0001';
  end if;
  -- The gate, as for a new booking (§5 step 5): no move while bookings are off, the page is paused or not public, the
  -- team hides them, or the legal notice, the AVV or the health answer does not hold.
  select p.username::text into handle from public.profiles p where p.id = account;
  if public.booking_offer_for(account, public.public_page(handle), moment) is null then
    raise exception 'linkyo:unavailable' using errcode = 'P0001';
  end if;
  -- The visitor keeps the option, and with it the service, the duration, the place and the approval it was booked
  -- under (a confirmed booking never slips onto an option that asks for approval).
  target_option := b.option_id;
  if target_option is null or (move_option is not null and move_option <> target_option) then
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  if move_to = b.starts_at and target_option is not distinct from b.option_id then
    return public.booking_answer(b, null, '[]'::jsonb);
  end if;
  if b.reschedules >= s.reschedule_max then
    raise exception 'linkyo:moves' using errcode = 'P0001';
  end if;
  select so.id, so.service_id, so.minutes, so.price_mode, so.price_cents, v.title, v.currency, v.active, v.buffer_before,
      v.buffer_after, p.kind, p.label, p.detail, p.travel_before, p.travel_after
    into o
    from public.booking_service_options so
    join public.booking_services v on v.id = so.service_id
    join public.booking_places p on p.id = so.place_id
    where so.id = target_option and so.profile_id = account;
  if o.id is null then
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  if not o.active then
    raise exception 'linkyo:service' using errcode = 'P0001';
  end if;
  if o.kind <> b.place_kind and (o.kind = 'visit' or b.place_kind = 'visit') then
    -- A move never turns a visit into another place or back (the address belongs to the visit).
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  answer := public.booking_visitor_answer(public.booking_slot_problems(account, target_option, move_to, moment, b.id));
  if answer is not null then
    raise exception 'linkyo:%', answer using errcode = 'P0001';
  end if;
  expiry := b.expires_at;
  if b.status = 'requested' then
    expiry := least(b.expires_at, move_to - make_interval(mins => public.booking_limit('request_margin_minutes')));
    if expiry < moment + make_interval(mins => public.booking_limit('request_min_minutes')) then
      raise exception 'linkyo:notice' using errcode = 'P0001';
    end if;
  end if;
  old_start := b.starts_at;
  begin
    update public.bookings x set starts_at = move_to, ends_at = move_to + make_interval(mins => o.minutes),
        service_id = o.service_id, option_id = o.id, service_title = o.title, minutes = o.minutes,
        price_mode = o.price_mode, price_cents = o.price_cents, currency = o.currency, place_kind = o.kind,
        place_label = o.label, place_detail = o.detail, buffer_before = o.buffer_before, buffer_after = o.buffer_after,
        travel_before = o.travel_before, travel_after = o.travel_after, expires_at = expiry,
        sequence = x.sequence + 1, reschedules = x.reschedules + 1, flagged = false, updated_at = moment
      where x.id = b.id returning * into b;
  exception when exclusion_violation then
    raise exception 'linkyo:taken' using errcode = 'P0001';
  end;
  insert into public.booking_events (booking_id, profile_id, at, actor, action, old_starts_at, new_starts_at,
      idempotency_key, request_hash)
    values (b.id, account, moment, 'visitor', 'moved', old_start, b.starts_at, move_key, move_hash);
  update public.booking_notifications n set state = 'superseded', last_error = 'moved', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.state = 'queued' and n.kind <> 'reminder';
  perform public.booking_reminders(b, moment);
  notes := jsonb_build_array(
    jsonb_build_object('kind', 'updated', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'updated', 'visitor', moment, first_claim)),
    jsonb_build_object('kind', 'owner_changed', 'recipient', 'owner',
      'id', public.booking_notify(b, 'owner_changed', 'owner', moment, first_claim)));
  return public.booking_answer(b, first_claim, notes);
end;
$$;

/** "Meine Angaben löschen" for a cancelled, declined, expired or past booking (ADR §9). */
create or replace function public.booking_visitor_forget(manage_id uuid, manage_version smallint) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  b public.bookings;
  moment timestamptz;
begin
  select x.profile_id into account from public.bookings x where x.id = manage_id and x.token_version = manage_version;
  if account is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The profile in key share before the settings, as booking_settings_lock takes them (the order of an account's
  -- deletion: its profile row, then the cascade to booking_settings), so the two never wait on each other in a circle.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform 1 from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = manage_id for update;
  if b.token_version <> manage_version then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if b.status in ('pending_code', 'requested', 'confirmed') and b.ends_at > moment then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  perform public.booking_forget(array[b.id], 'visitor', moment);
  return jsonb_build_object('forgotten', true);
end;
$$;

/**
 * "Falsche Adresse? Korrigieren" (ADR §8): within 15 minutes of the booking and once, authorised by the manage token
 * the route verified. The global per-address cap and the per-account limit run on the new address ('linkyo:limit',
 * detail 'email' or 'email_account'); the address and both HMACs are replaced, token_version rises (the old link is
 * dead), and the first-send row (confirmation, request or code; a hold gets a new code) is reset and claimed again:
 * no second row. Queued reminders follow the new address.
 */
create or replace function public.booking_email_correct(manage_id uuid, manage_version smallint, new_email text, address_hmac text,
  global_hmac text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  b public.bookings;
  moment timestamptz;
  email text := lower(trim(coalesce(new_email, '')));
  new_code text;
  first_kind text;
  first_claim uuid := gen_random_uuid();
  extra jsonb := '{}'::jsonb;
  nth_of_first integer := 0;
  notes jsonb;
begin
  select x.profile_id into account from public.bookings x where x.id = manage_id and x.token_version = manage_version;
  if account is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The profile in key share before the settings, as booking_settings_lock takes them (the order of an account's
  -- deletion: its profile row, then the cascade to booking_settings), so the two never wait on each other in a circle.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform 1 from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = manage_id for update;
  if b.token_version <> manage_version then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if b.email_corrected then
    raise exception 'linkyo:once' using errcode = 'P0001';
  end if;
  if b.status not in ('pending_code', 'requested', 'confirmed') or b.source <> 'visitor'
    or moment > b.created_at + make_interval(mins => public.booking_limit('correct_minutes')) then
    raise exception 'linkyo:too_late' using errcode = 'P0001';
  end if;
  if char_length(email) > 254 or email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'email';
  end if;
  if coalesce(address_hmac, '') !~ '^[0-9a-f]{64}$' or coalesce(global_hmac, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'hmac';
  end if;
  if (select count(*) from public.booking_limits l where l.scope = 'booking_email' and l.key = global_hmac
      and l.at >= public.booking_day_start(moment)) >= public.booking_limit('email_global_day') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'email';
  end if;
  if (select count(*) from public.bookings x where x.profile_id = account and x.email_hmac = address_hmac and x.id <> b.id
      and x.status in ('pending_code', 'requested', 'confirmed') and x.ends_at > moment)
      >= public.booking_limit('email_account_upcoming') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'email_account';
  end if;
  if b.status = 'pending_code' then
    new_code := public.booking_code_new();
  end if;
  update public.bookings x set visitor_email = email, email_hmac = address_hmac, email_global_hmac = global_hmac,
      email_corrected = true,
      token_version = x.token_version + 1,
      hold_code_hash = case when new_code is not null then public.booking_code_hash(x.id, new_code) else x.hold_code_hash end,
      updated_at = moment
    where x.id = b.id returning * into b;
  insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, account, moment, 'visitor', 'email_corrected');
  insert into public.booking_limits (key, profile_id, booking_id, scope, at) values (global_hmac, account, b.id, 'booking_email', moment);
  first_kind := case b.status when 'pending_code' then 'code' when 'requested' then 'request_received' else 'confirmation' end;
  if first_kind = 'code' then
    nth_of_first := greatest(b.hold_code_sends - 1, 0);
    extra := jsonb_build_object('code', new_code);
    update public.booking_notifications n set state = 'superseded', last_error = 'corrected', snapshot = '{}'::jsonb, finished_at = moment
      where n.booking_id = b.id and n.kind = 'code' and n.state = 'queued' and n.nth <> nth_of_first;
  end if;
  notes := jsonb_build_array(jsonb_build_object('kind', first_kind, 'recipient', 'visitor',
    'id', public.booking_notify(b, first_kind, 'visitor', moment, first_claim, nth_of_first, extra)));
  update public.booking_notifications n
    set snapshot = public.booking_snapshot(b, 'reminder', 'visitor') || jsonb_build_object('reminderMinutes', n.snapshot -> 'reminderMinutes')
    where n.booking_id = b.id and n.kind = 'reminder' and n.state = 'queued';
  return public.booking_answer(b, first_claim, notes);
end;
$$;

/**
 * Cancels every future live booking of an account (a team decision, ADR §15): holds end, requests and confirmed
 * bookings become cancelled_owner with sequence + 1, each mailed visitor gets a cancellation (unclaimed, for the job).
 * `reason` is a code ('moderation', …), never free text. Answers how many changed.
 */
create or replace function public.booking_cancel_all_future(account uuid, reason text) returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  b public.bookings;
  moment timestamptz;
  changed integer := 0;
begin
  if coalesce(reason, '') !~ '^[a-z_]{1,40}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'reason';
  end if;
  -- The profile in key share before the settings, as booking_settings_lock takes them (the order of an account's
  -- deletion: its profile row, then the cascade to booking_settings), so the two never wait on each other in a circle.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    return 0;
  end if;
  perform 1 from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
  for b in
    select * from public.bookings x
    where x.profile_id = account and x.status in ('pending_code', 'requested', 'confirmed') and x.starts_at > moment
    order by x.starts_at
    for update
  loop
    update public.booking_notifications n set state = 'superseded', last_error = 'cancelled', snapshot = '{}'::jsonb, finished_at = moment
      where n.booking_id = b.id and n.state = 'queued';
    if b.status = 'pending_code' then
      update public.bookings x set status = 'expired', hold_code_hash = null, updated_at = moment where x.id = b.id;
      insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, account, moment, 'team', 'expired');
    else
      update public.bookings x set status = 'cancelled_owner', sequence = x.sequence + 1, cancelled_at = moment,
          expires_at = null, updated_at = moment
        where x.id = b.id returning * into b;
      insert into public.booking_events (booking_id, profile_id, at, actor, action, old_starts_at)
        values (b.id, account, moment, 'team', 'cancelled', b.starts_at);
      if b.visitor_email is not null and public.booking_mailed(b.id) then
        perform public.booking_notify(b, 'cancelled', 'visitor', moment, null, 0, jsonb_build_object('reason', reason));
      end if;
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

-- ── The owner's writes that mail someone: for the route (service role), with the account first ──
drop function public.booking_owner_add(jsonb), public.booking_owner_move(uuid, timestamptz, uuid, uuid, boolean, text),
  public.booking_owner_cancel(uuid, text), public.booking_owner_decide(uuid, boolean, text),
  public.booking_owner_resend(uuid), public.booking_notify_email_start(text);

/**
 * Starts proving a notification address (ADR §3, §11): the address is stored unverified (owner mail keeps going to the
 * account's address until it is proven), a 6-digit code valid 10 minutes is stored as its hash, and a
 * notify_email_code row is written unclaimed for the route to claim by id. At most 3 sends a Berlin day
 * ('linkyo:limit', detail 'notify_code'), each within the address's cap across Linkyo ('linkyo:limit', detail
 * 'email'): `global_hmac` is the route's HMAC of the address under the global subkey ('linkyo:invalid', detail
 * 'hmac'). The route alone calls this, as the service role, for its signed-in `account`.
 */
create function public.booking_notify_email_start(account uuid, email text, global_hmac text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  s public.booking_settings;
  address text := lower(trim(coalesce(email, '')));
  moment timestamptz;
  day_start timestamptz;
  sends integer;
  new_code text := public.booking_code_new();
  row_id uuid;
begin
  if char_length(address) > 254 or address !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'email';
  end if;
  if coalesce(global_hmac, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'hmac';
  end if;
  s := public.booking_settings_lock(me);
  moment := public.booking_clock();
  day_start := public.booking_day_start(moment);
  if (select count(*) from public.booking_limits l where l.scope = 'notify_code' and l.key = me::text and l.at >= day_start)
      >= public.booking_limit('notify_code_sends_day') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'notify_code';
  end if;
  if not public.booking_mail_take(global_hmac, me, null, moment) then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'email';
  end if;
  update public.booking_settings x set notify_email = address, notify_email_verified_at = null,
      notify_code_hash = public.booking_code_hash(me, new_code), notify_code_tries = 0,
      notify_code_expires_at = moment + make_interval(mins => public.booking_limit('notify_code_minutes')),
      revision = x.revision + 1, updated_at = now()
    where x.profile_id = me returning * into s;
  insert into public.booking_limits (key, profile_id, scope, at) values (me::text, me, 'notify_code', moment);
  select count(*) into sends from public.booking_limits l where l.scope = 'notify_code' and l.key = me::text and l.at >= day_start;
  insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, dedupe_key, due_at,
      expires_at, snapshot, created_at)
    values (null, me, 'notify_email_code', 'owner', 0, least(sends, 99)::smallint,
      'notify_code:' || me::text || ':' || to_char(moment at time zone 'Europe/Berlin', 'YYYY-MM-DD') || ':' || sends,
      moment, s.notify_code_expires_at,
      jsonb_build_object('kind', 'notify_email_code', 'recipient', 'owner', 'email', address, 'code', new_code,
        'locale', s.owner_locale, 'expiresAt', s.notify_code_expires_at),
      moment)
  on conflict on constraint dedupe_key_unique do nothing
  returning id into row_id;
  return jsonb_build_object('revision', s.revision, 'expires_at', s.notify_code_expires_at,
    'notifications', case when row_id is null then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('id', row_id, 'kind', 'notify_email_code', 'recipient', 'owner')) end);
end;
$$;

/**
 * "Buchung eintragen" (ADR §5 "The owner's own entries", §14): a phone or walk-in booking, confirmed at once. Only the
 * overlap and the buffers are hard ('linkyo:taken'); notice, window, cap, hours, time off and holidays come back as
 * {saved: false, warnings} unless input.override is true, and a booking saved outside the calendar is flagged. An
 * e-mail needs both HMACs (only the route computes them, 'linkyo:invalid' detail 'hmac'; the route alone calls this, as
 * the service role, for its signed-in `account`), and both are kept on the booking; it is mailed while the
 * account's owner-added e-mails of the Berlin day stay under 20 (5 for an account younger than 7 days) and the
 * address's global cap allows, else the booking is saved without an e-mail (mailed: false). The confirmation is
 * written unclaimed; the route claims it by id. Input: option_id, starts_at, name, email, email_hmac, global_hmac,
 * phone, address, note, locale, override, idempotency_key and (optional) request_hash.
 */
create function public.booking_owner_add(account uuid, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  s public.booking_settings;
  moment timestamptz;
  request_key uuid;
  request_digest text;
  start_at timestamptz;
  chosen_option uuid;
  in_name text := nullif(trim(input ->> 'name'), '');
  in_email text := nullif(lower(trim(input ->> 'email')), '');
  in_phone text := nullif(trim(input ->> 'phone'), '');
  in_address text := nullif(trim(input ->> 'address'), '');
  in_note text := nullif(trim(input ->> 'note'), '');
  in_locale text;
  address_hmac text := input ->> 'email_hmac';
  global_hmac text := input ->> 'global_hmac';
  allow boolean := coalesce(input -> 'override' = 'true'::jsonb, false);
  existing public.bookings;
  b public.bookings;
  o record;
  problems text[];
  day_start timestamptz;
  mail_cap integer;
  mailed boolean := false;
  new_id uuid := gen_random_uuid();
  violated text;
  notes jsonb := '[]'::jsonb;
begin
  begin
    request_key := (input ->> 'idempotency_key')::uuid;
    start_at := (input ->> 'starts_at')::timestamptz;
    chosen_option := (input ->> 'option_id')::uuid;
  exception when others then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end;
  -- The payload without the key and the override: the same entry resent with override is the same request.
  request_digest := coalesce(nullif(input ->> 'request_hash', ''),
    encode(extensions.digest((input - 'idempotency_key' - 'request_hash' - 'override')::text, 'sha256'), 'hex'));
  if request_key is null or start_at is null or chosen_option is null or extract(second from start_at) <> 0
    or request_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end if;
  s := public.booking_settings_lock(me);
  moment := public.booking_clock();
  select * into existing from public.bookings x where x.profile_id = me and x.idempotency_key = request_key;
  if existing.id is not null then
    if existing.request_hash <> request_digest then
      raise exception 'linkyo:key_reuse' using errcode = 'P0001';
    end if;
    return public.booking_answer(existing, null, '[]'::jsonb)
      || jsonb_build_object('saved', true, 'warnings', '[]'::jsonb, 'mailed', public.booking_mailed(existing.id));
  end if;
  perform public.booking_expire_due(me, moment);
  select so.id, so.service_id, so.minutes, so.price_mode, so.price_cents, v.title, v.currency, v.buffer_before,
      v.buffer_after, p.kind, p.label, p.detail, p.travel_before, p.travel_after
    into o
    from public.booking_service_options so
    join public.booking_services v on v.id = so.service_id
    join public.booking_places p on p.id = so.place_id
    where so.id = chosen_option and so.profile_id = me;
  if o.id is null then
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  if in_name is null or char_length(in_name) > 80 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'name';
  end if;
  if in_email is not null then
    if char_length(in_email) > 254 or in_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'email';
    end if;
    if coalesce(address_hmac, '') !~ '^[0-9a-f]{64}$' or coalesce(global_hmac, '') !~ '^[0-9a-f]{64}$' then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'hmac';
    end if;
  else
    address_hmac := null;
    global_hmac := null;
  end if;
  if char_length(in_phone) > 32 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'phone';
  end if;
  if char_length(in_note) > 500 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'note';
  end if;
  if o.kind <> 'visit' then
    in_address := null;
  elsif char_length(in_address) > 200 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'address';
  end if;
  in_locale := case when input ->> 'locale' in ('de', 'en', 'ar') then input ->> 'locale' else s.owner_locale end;
  problems := public.booking_slot_problems(me, chosen_option, start_at, moment, null);
  if 'taken' = any (problems) then
    raise exception 'linkyo:taken' using errcode = 'P0001';
  end if;
  if cardinality(problems) > 0 and not allow then
    return jsonb_build_object('saved', false, 'warnings', to_jsonb(problems));
  end if;
  if in_email is not null then
    day_start := public.booking_day_start(moment);
    mail_cap := case
      when (select p.created_at from public.profiles p where p.id = me)
        > moment - make_interval(hours => 24 * public.booking_limit('owner_new_account_days'))
      then public.booking_limit('owner_emails_day_new')
      else public.booking_limit('owner_emails_day') end;
    mailed := (select count(*) from public.booking_limits l
        where l.scope = 'owner_email' and l.profile_id = me and l.at >= day_start) < mail_cap
      and (select count(*) from public.booking_limits l
        where l.scope = 'booking_email' and l.key = global_hmac and l.at >= day_start) < public.booking_limit('email_global_day');
  end if;
  for attempt in 1 .. 5 loop
    begin
      insert into public.bookings (id, reference, profile_id, service_id, option_id, service_title, minutes, price_mode,
          price_cents, currency, place_kind, place_label, place_detail, buffer_before, buffer_after, travel_before,
          travel_after, starts_at, ends_at, status, source, visitor_name, visitor_email, visitor_phone, visitor_address,
          visitor_note, visitor_locale, email_hmac, email_global_hmac, idempotency_key, request_hash, flagged, confirmed_at,
          created_at, updated_at)
        values (new_id, public.booking_reference_new(), me, o.service_id, o.id, o.title, o.minutes, o.price_mode,
          o.price_cents, o.currency, o.kind, o.label, o.detail, o.buffer_before, o.buffer_after, o.travel_before,
          o.travel_after, start_at, start_at + make_interval(mins => o.minutes), 'confirmed', 'owner', in_name, in_email,
          in_phone, in_address, in_note, in_locale, address_hmac, global_hmac, request_key, request_digest,
          problems && array['hours', 'time_off', 'holiday'], moment, moment, moment)
        returning * into b;
      exit;
    exception
      when unique_violation then
        get stacked diagnostics violated = constraint_name;
        if violated is distinct from 'bookings_reference_key' or attempt = 5 then
          raise;
        end if;
      when exclusion_violation then
        raise exception 'linkyo:taken' using errcode = 'P0001';
    end;
  end loop;
  insert into public.booking_events (booking_id, profile_id, at, actor, action, new_starts_at)
    values (b.id, me, moment, 'owner', 'created', b.starts_at);
  if mailed then
    insert into public.booking_limits (key, profile_id, booking_id, scope, at) values (me::text, me, b.id, 'owner_email', moment);
    insert into public.booking_limits (key, profile_id, booking_id, scope, at) values (global_hmac, me, b.id, 'booking_email', moment);
    notes := jsonb_build_array(jsonb_build_object('kind', 'confirmation', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'confirmation', 'visitor', moment, null)));
    perform public.booking_reminders(b, moment);
  end if;
  return public.booking_answer(b, null, notes)
    || jsonb_build_object('saved', true, 'warnings', to_jsonb(problems), 'mailed', mailed);
end;
$$;

/**
 * The creator moves a booking (ADR §5 "Moves"): the visitor's steps with the booking itself left out, but only the
 * overlap and the buffers are hard; the rest come back as warnings unless `override`. No cut-off, and `reschedules`
 * stays: the creator's moves never use up the visitor's. The key and its hash (by default SHA-256 of the UTC minute and
 * the option) go into booking_events as the visitor's do. sequence + 1, reminders rewritten, the visitor's 'updated'
 * mail unclaimed (only for a visitor who had a first e-mail). The visitor's mail counts against the address's cap
 * across Linkyo (booking_mail_take): over it the change is saved without one (mailed: false).
 */
create function public.booking_owner_move(account uuid, booking uuid, move_to timestamptz, move_option uuid,
  move_key uuid, override boolean default false, move_hash text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  b public.bookings;
  logged public.booking_events;
  o record;
  moment timestamptz;
  problems text[];
  expiry timestamptz;
  old_start timestamptz;
  target_option uuid;
  digest text;
  notes jsonb := '[]'::jsonb;
begin
  if move_key is null or move_to is null or extract(second from move_to) <> 0 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end if;
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = booking and x.profile_id = me for update;
  if b.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  target_option := coalesce(move_option, b.option_id);
  digest := coalesce(nullif(move_hash, ''), encode(extensions.digest(
    to_char(move_to at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') || ':' || coalesce(target_option::text, ''), 'sha256'), 'hex'));
  if digest !~ '^[0-9a-f]{64}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end if;
  select * into logged from public.booking_events e where e.booking_id = b.id and e.idempotency_key = move_key;
  if logged.id is not null then
    if logged.request_hash is distinct from digest then
      raise exception 'linkyo:key_reuse' using errcode = 'P0001';
    end if;
    return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('saved', true, 'warnings', '[]'::jsonb);
  end if;
  if b.status not in ('requested', 'confirmed') then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  if move_to = b.starts_at and target_option is not distinct from b.option_id then
    return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('saved', true, 'warnings', '[]'::jsonb);
  end if;
  select so.id, so.service_id, so.minutes, so.price_mode, so.price_cents, v.title, v.currency, v.buffer_before,
      v.buffer_after, p.kind, p.label, p.detail, p.travel_before, p.travel_after
    into o
    from public.booking_service_options so
    join public.booking_services v on v.id = so.service_id
    join public.booking_places p on p.id = so.place_id
    where so.id = target_option and so.profile_id = me;
  if o.id is null or (o.kind <> b.place_kind and (o.kind = 'visit' or b.place_kind = 'visit')) then
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  problems := public.booking_slot_problems(me, target_option, move_to, moment, b.id);
  if 'taken' = any (problems) then
    raise exception 'linkyo:taken' using errcode = 'P0001';
  end if;
  if cardinality(problems) > 0 and not coalesce(override, false) then
    return jsonb_build_object('saved', false, 'warnings', to_jsonb(problems));
  end if;
  expiry := b.expires_at;
  if b.status = 'requested' then
    expiry := least(b.expires_at, move_to - make_interval(mins => public.booking_limit('request_margin_minutes')));
    if expiry < moment + make_interval(mins => public.booking_limit('request_min_minutes')) then
      raise exception 'linkyo:notice' using errcode = 'P0001';
    end if;
  end if;
  old_start := b.starts_at;
  begin
    update public.bookings x set starts_at = move_to, ends_at = move_to + make_interval(mins => o.minutes),
        service_id = o.service_id, option_id = o.id, service_title = o.title, minutes = o.minutes,
        price_mode = o.price_mode, price_cents = o.price_cents, currency = o.currency, place_kind = o.kind,
        place_label = o.label, place_detail = o.detail, buffer_before = o.buffer_before, buffer_after = o.buffer_after,
        travel_before = o.travel_before, travel_after = o.travel_after, expires_at = expiry,
        sequence = x.sequence + 1, flagged = problems && array['hours', 'time_off', 'holiday'], updated_at = moment
      where x.id = b.id returning * into b;
  exception when exclusion_violation then
    raise exception 'linkyo:taken' using errcode = 'P0001';
  end;
  insert into public.booking_events (booking_id, profile_id, at, actor, action, old_starts_at, new_starts_at,
      idempotency_key, request_hash)
    values (b.id, me, moment, 'owner', 'moved', old_start, b.starts_at, move_key, digest);
  update public.booking_notifications n set state = 'superseded', last_error = 'moved', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.state = 'queued' and n.kind <> 'reminder';
  perform public.booking_reminders(b, moment);
  if b.visitor_email is not null and public.booking_mailed(b.id) then
    if public.booking_mail_take(b.email_global_hmac, me, b.id, moment) then
      notes := jsonb_build_array(jsonb_build_object('kind', 'updated', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'updated', 'visitor', moment, null)));
    end if;
  end if;
  return public.booking_answer(b, null, notes) || jsonb_build_object('saved', true, 'warnings', to_jsonb(problems),
    'mailed', jsonb_array_length(notes) > 0);
end;
$$;

/**
 * The creator cancels (ADR §14 "Absagen"): any live booking becomes cancelled_owner with sequence + 1; a visitor who
 * had a first e-mail gets the cancellation (unclaimed) with the optional message (plain text, at most 500 characters,
 * never stored on the booking). A hold's unproven address gets nothing. The visitor's mail counts against the address's
 * cap across Linkyo (booking_mail_take): over it the change is saved without one (mailed: false).
 */
create function public.booking_owner_cancel(account uuid, booking uuid, message text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  b public.bookings;
  moment timestamptz;
  was_hold boolean;
  note_text text := nullif(trim(coalesce(message, '')), '');
  notes jsonb := '[]'::jsonb;
begin
  if char_length(note_text) > 500 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'message';
  end if;
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = booking and x.profile_id = me for update;
  if b.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if b.status not in ('pending_code', 'requested', 'confirmed') then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  was_hold := b.status = 'pending_code';
  update public.booking_notifications n set state = 'superseded', last_error = 'cancelled', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.state = 'queued';
  update public.bookings x set status = 'cancelled_owner', sequence = x.sequence + 1, cancelled_at = moment,
      expires_at = null, hold_code_hash = null, updated_at = moment
    where x.id = b.id returning * into b;
  insert into public.booking_events (booking_id, profile_id, at, actor, action, old_starts_at)
    values (b.id, me, moment, 'owner', 'cancelled', b.starts_at);
  if not was_hold and b.visitor_email is not null and public.booking_mailed(b.id) then
    if public.booking_mail_take(b.email_global_hmac, me, b.id, moment) then
      notes := jsonb_build_array(jsonb_build_object('kind', 'cancelled', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'cancelled', 'visitor', moment, null, 0,
          jsonb_build_object('reason', 'owner', 'message', note_text))));
    end if;
  end if;
  return public.booking_answer(b, null, notes) || jsonb_build_object('mailed', jsonb_array_length(notes) > 0);
end;
$$;

/**
 * Annehmen / Ablehnen of a request (ADR §5 "The tick and the owner's decision cannot both win"): the settings lock,
 * then the row lock (waiting for a tick that holds it), then one conditional update `where status = 'requested' and
 * expires_at > booking_clock()`. Zero rows answer {decided: false, expired} and send nothing, so the visitor gets
 * exactly one e-mail whichever wins. Accepting writes the confirmation and the reminders, declining the decline (with
 * the optional message), both unclaimed. The visitor's mail counts against the address's cap across Linkyo
 * (booking_mail_take): over it the decision stands without one (mailed: false).
 */
create function public.booking_owner_decide(account uuid, booking uuid, accept boolean, message text default null)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  b public.bookings;
  moment timestamptz;
  note_text text := nullif(trim(coalesce(message, '')), '');
  notes jsonb := '[]'::jsonb;
begin
  if accept is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'accept';
  end if;
  if char_length(note_text) > 500 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'message';
  end if;
  perform public.booking_settings_lock(me);
  perform 1 from public.bookings x where x.id = booking and x.profile_id = me for update;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  moment := public.booking_clock();
  update public.bookings x
    set status = case when accept then 'confirmed' else 'declined' end,
      confirmed_at = case when accept then moment else x.confirmed_at end,
      expires_at = null, updated_at = moment
    where x.id = booking and x.status = 'requested' and x.expires_at > public.booking_clock()
    returning * into b;
  if b.id is null then
    select * into b from public.bookings x where x.id = booking;
    return public.booking_answer(b, null, '[]'::jsonb) || jsonb_build_object('decided', false,
      'expired', b.status in ('requested', 'declined') and b.expires_at is not null and b.expires_at <= moment);
  end if;
  insert into public.booking_events (booking_id, profile_id, at, actor, action)
    values (b.id, me, moment, 'owner', case when accept then 'accepted' else 'declined' end);
  update public.booking_notifications n set state = 'superseded', last_error = 'decided', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.state = 'queued' and n.kind in ('request_received', 'owner_request');
  if b.visitor_email is not null then
    if public.booking_mail_take(b.email_global_hmac, me, b.id, moment) then
      if accept then
        notes := jsonb_build_array(jsonb_build_object('kind', 'confirmation', 'recipient', 'visitor',
          'id', public.booking_notify(b, 'confirmation', 'visitor', moment, null, 0, jsonb_build_object('message', note_text))));
      else
        notes := jsonb_build_array(jsonb_build_object('kind', 'declined', 'recipient', 'visitor',
          'id', public.booking_notify(b, 'declined', 'visitor', moment, null, 0,
            jsonb_build_object('reason', 'owner', 'message', note_text))));
      end if;
    end if;
  end if;
  perform public.booking_reminders(b, moment);
  return public.booking_answer(b, null, notes)
    || jsonb_build_object('decided', true, 'mailed', jsonb_array_length(notes) > 0);
end;
$$;

/**
 * "Erneut senden" for one visitor e-mail of the current state (ADR §12 "Resend"): the row is reset (queued, attempts
 * 0, due now, snapshot rebuilt from the booking), never duplicated; unclaimed for the route. A row of an earlier
 * sequence answers 'linkyo:state', one past its expiry 'linkyo:too_late'; a row being sent right now is left alone.
 * Codes are resent by the visitor only. (A message given with the first send is not kept: snapshots are emptied once
 * sent.) At most owner_resends_booking_day (3) a Berlin day for one booking ('linkyo:limit', detail 'resend'), each
 * within the address's cap across Linkyo (booking_mail_take; 'linkyo:limit', detail 'email').
 */
create function public.booking_owner_resend(account uuid, notification uuid) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  row_before public.booking_notifications;
  b public.bookings;
  moment timestamptz;
  row_id uuid;
begin
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  select * into row_before from public.booking_notifications n
    where n.id = notification and n.profile_id = me and n.booking_id is not null and n.recipient = 'visitor';
  if row_before.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if row_before.kind not in ('confirmation', 'request_received', 'updated', 'cancelled', 'declined') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'kind';
  end if;
  select * into b from public.bookings x where x.id = row_before.booking_id for update;
  if b.visitor_email is null or row_before.sequence <> b.sequence then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  if row_before.expires_at <= moment then
    raise exception 'linkyo:too_late' using errcode = 'P0001';
  end if;
  if row_before.state = 'queued' and row_before.claimed_until > moment then
    return jsonb_build_object('notifications', jsonb_build_array(jsonb_build_object('id', row_before.id,
      'kind', row_before.kind, 'recipient', 'visitor')));
  end if;
  if (select count(*) from public.booking_events e where e.booking_id = b.id and e.action = 'resent'
      and e.at >= public.booking_day_start(moment)) >= public.booking_limit('owner_resends_booking_day') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'resend';
  end if;
  if not public.booking_mail_take(b.email_global_hmac, me, b.id, moment) then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'email';
  end if;
  row_id := public.booking_notify(b, row_before.kind, 'visitor', moment, null, row_before.nth);
  insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, me, moment, 'owner', 'resent');
  return jsonb_build_object('notifications', jsonb_build_array(jsonb_build_object('id', row_id, 'kind', row_before.kind,
    'recipient', 'visitor')));
end;
$$;

-- ── The owner's read of one booking, and the purge ───────────────────────────────────────
/** One booking of the account with its status history and the visitor's past no-shows (null for another's). */
create or replace function public.my_booking(booking uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) - 'hold_code_hash' - 'hold_code_tries' - 'hold_code_sends' - 'idempotency_key' - 'request_hash'
    - 'email_global_hmac'
    || jsonb_build_object(
      'visitor_email', b.visitor_email::text,
      'mailed', public.booking_mailed(b.id),
      'no_shows', (select count(*) from public.bookings x where x.profile_id = b.profile_id and x.id <> b.id
        and x.status = 'no_show' and b.email_hmac is not null and x.email_hmac = b.email_hmac),
      'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'actor', e.actor, 'action', e.action,
          'old_starts_at', e.old_starts_at, 'new_starts_at', e.new_starts_at) order by e.at, e.id)
        from public.booking_events e where e.booking_id = b.id), '[]'::jsonb))
  from public.bookings b
  where b.id = booking and b.profile_id = public.booking_owner_id();
$$;

/**
 * Daily at 03:57 UTC (ADR §12, §17), with the clock of booking_clock(): queued rows past their expiry → expired;
 * snapshots of rows no longer queued emptied; the personal fields of bookings that ended more than retention_days ago
 * (default 90) cleared (both HMACs too, and the request hash zeroed), with their outbox rows; holds that expired
 * without ever being confirmed deleted after 1 day; cancelled, declined and other expired bookings deleted 30 days
 * after they closed; booking_limits after 1 day; rows without a booking 7 days after they were sent, failed or expired.
 */
create or replace function public.booking_purge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
  ids uuid[];
  expired_rows integer;
  emptied integer;
  purged integer;
  holds integer;
  closed integer;
  limits integer;
  outbox integer;
begin
  update public.booking_notifications n set state = 'expired', snapshot = '{}'::jsonb, finished_at = moment
    where n.state = 'queued' and n.expires_at <= moment and (n.claimed_until is null or n.claimed_until < moment);
  get diagnostics expired_rows = row_count;
  update public.booking_notifications n set snapshot = '{}'::jsonb
    where n.state <> 'queued' and n.snapshot <> '{}'::jsonb;
  get diagnostics emptied = row_count;

  select array_agg(b.id) into ids
    from public.bookings b
    left join public.booking_settings s on s.profile_id = b.profile_id
    where b.ends_at < moment - make_interval(hours => 24 * coalesce(s.retention_days, 90))
      and (b.visitor_name is not null or b.visitor_email is not null or b.visitor_phone is not null
        or b.visitor_address is not null or b.visitor_note is not null or b.cancel_reason is not null
        or b.email_hmac is not null or b.email_global_hmac is not null or b.visitor_time_zone is not null
        or b.request_hash <> repeat('0', 64));
  update public.bookings b set visitor_name = null, visitor_email = null, visitor_phone = null, visitor_address = null,
      visitor_note = null, cancel_reason = null, email_hmac = null, email_global_hmac = null, visitor_time_zone = null,
      request_hash = repeat('0', 64), updated_at = moment
    where b.id = any (coalesce(ids, '{}'));
  get diagnostics purged = row_count;
  delete from public.booking_notifications n where n.booking_id = any (coalesce(ids, '{}')) and n.state <> 'queued';

  select array_agg(b.id) into ids
    from public.bookings b
    where b.status = 'expired' and b.source = 'visitor' and b.confirmed_at is null
      and coalesce(b.expires_at, b.updated_at) < moment - make_interval(hours => 24 * public.booking_limit('purge_hold_days'))
      and not exists (select 1 from public.booking_events e where e.booking_id = b.id and e.action = 'code_confirmed');
  delete from public.booking_notifications n where n.booking_id = any (coalesce(ids, '{}'));
  delete from public.bookings b where b.id = any (coalesce(ids, '{}'));
  get diagnostics holds = row_count;

  select array_agg(b.id) into ids
    from public.bookings b
    where b.status in ('cancelled_visitor', 'cancelled_owner', 'declined', 'expired')
      and coalesce(b.cancelled_at, b.updated_at) < moment - make_interval(hours => 24 * public.booking_limit('purge_closed_days'));
  delete from public.booking_notifications n where n.booking_id = any (coalesce(ids, '{}')) and n.state <> 'queued';
  delete from public.bookings b where b.id = any (coalesce(ids, '{}'));
  get diagnostics closed = row_count;

  delete from public.booking_limits l where l.at < moment - make_interval(hours => 24 * public.booking_limit('purge_limits_days'));
  get diagnostics limits = row_count;
  delete from public.booking_notifications n
    where n.booking_id is null and n.state <> 'queued'
      and coalesce(n.finished_at, n.sent_at, n.created_at) < moment - make_interval(hours => 24 * public.booking_limit('purge_outbox_days'));
  get diagnostics outbox = row_count;
  return jsonb_build_object('expired', expired_rows, 'emptied', emptied, 'purged', purged, 'holds', holds,
    'closed', closed, 'limits', limits, 'outbox', outbox);
end;
$$;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on function public.booking_notify_email_start(uuid, text, text), public.booking_owner_add(uuid, jsonb),
  public.booking_owner_move(uuid, uuid, timestamptz, uuid, uuid, boolean, text),
  public.booking_owner_cancel(uuid, uuid, text), public.booking_owner_decide(uuid, uuid, boolean, text),
  public.booking_owner_resend(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.booking_notify_email_start(uuid, text, text), public.booking_owner_add(uuid, jsonb),
  public.booking_owner_move(uuid, uuid, timestamptz, uuid, uuid, boolean, text),
  public.booking_owner_cancel(uuid, uuid, text), public.booking_owner_decide(uuid, uuid, boolean, text),
  public.booking_owner_resend(uuid, uuid)
  to service_role;
