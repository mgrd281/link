-- Appointment booking, slice 7: calendars without credentials (ADR 0110 §3, §4, §5 step 7, §12, §13, §14;
-- docs/DECISIONS/0110-appointments.md; plan phase B7 items 1–4). The creator's busy calendars as secret iCal addresses,
-- read every 15 minutes by the server's job; only the start and end of each busy time are kept, and they close slots
-- with the option's buffers and travel times. The private feed of the creator's own bookings.
--
-- New:
-- - the enum value worker_job 'booking-calendars' and the cron job 'linkyo-booking-calendars' (every 15 minutes,
--   worker_call('booking-calendars'), which posts to /api/maintenance/booking-calendars with the worker secret);
-- - public.connections: one row per calendar (wave 1: provider 'ics' only; B9 adds Google and Microsoft). It holds no
--   address: the normalised https:// address lives in Vault as 'calendar:<id>' (vault_secret_id), the row keeps its
--   SHA-256 (one address once per account), a label, the host, the read state, the last good read, the conditional
--   read's etag and last-modified, how far the stored spans reach (window_end) and the zone they were read in, the
--   job's claim, whether a save asks for another read (reread), and since when Linkyo tries again after a pause
--   (reading_since). At most 3 per account (booking_limit('max_calendars'), checked under the settings lock);
-- - public.booking_busy: the busy spans, [start, end) and an all-day flag, nothing else (no title, UID or description);
-- - both tables: row level security with no policy, nothing granted to anon or authenticated (functions only);
-- - the trigger booking_calendar_secret_clear (before delete on connections): empties the address in Vault and renames
--   the entry 'calendar-removed:<id>' (postgres may not delete Vault rows; an emptied entry counts as unset), for a
--   removal and for an account's deletion alike;
-- - booking_settings.busy_all_day (all-day events block the day, on by default; spans are stored flagged and filtered
--   when read, so switching needs no new read) and booking_settings.feed_rotated_at (when the feed address was made);
-- - booking_limits scope 'calendar_add' (10 adds per account and 24 hours);
-- - for owners (authenticated): booking_calendar_add(url, label), booking_calendar_remove(connection),
--   my_booking_calendars(), my_booking_busy(from_at, to_at) (the week view) and booking_feed_stop();
-- - for the server (service role): booking_calendars_claim(max_rows, lease_seconds, min_age_seconds, handle, connection,
--   account), booking_calendar_store(connection, claim, spans, etag, last_modified, window_end, read_zone),
--   booking_calendar_not_modified(connection, claim), booking_calendar_failed(connection, claim, code, permanent) (with
--   the 6-hour alert: one outbox row 'calendar_stale' per calendar and Berlin day, only while bookings are on) and
--   booking_feed(token_hash) (never an address, phone, note, place or reference; names only with feed_includes_names);
-- - internal: booking_owner_contact(account) (the owner object of booking_snapshot: name, address, language, zone,
--   discretion); booking_calendars_outdated(account) (asks for another read of a calendar whose copy no longer fits the
--   zone or the days ahead), called by booking_settings_save and by the trigger booking_service_reads_further (after
--   insert or update of max_days_ahead on booking_services).
--
-- Changed (each copied whole, same signature and grants):
-- - booking_limit(name) from 20261221110000_booking_scheduler.sql: max_calendars 3, calendar_adds_day 10,
--   calendar_read_minutes 15, calendar_stale_minutes 30, calendar_alert_hours 6, calendar_manual_read_seconds 60,
--   calendar_max_spans 5000, calendar_window_extra_days 8, feed_past_days 30 (mirrored in
--   apps/web/src/features/bookings/limits.ts);
-- - worker_call(job) from 20261221110000_booking_scheduler.sql: the path of 'booking-calendars';
-- - booking_slot_problems(account, slot_option, from_at, moment, except_booking) from 20261220100000_bookings.sql:
--   'busy' after 'taken' (a busy span of the account, all-day only with busy_all_day, overlapping the option's time
--   widened by its buffers and travel, edges touching allowed; or, with bookings on, busy_stale 'closed' while a
--   calendar has had no good read for 30 minutes); a busy span has no buffers of its own and except_booking does not
--   apply to it;
-- - booking_availability(handle, from_day, to_day, except_booking) from 20261220120000_booking_review.sql: 'busy'
--   ([{start, end}] around the dates), 'busyClosed' and 'calendarsDue' (a calendar the visitor's read should have
--   refreshed: not read for 15 minutes, or for one when a save asks for it, not under a live claim, a broken one only
--   after an hour); now volatile, as it reads booking_clock() (the server calls it by POST);
-- - booking_settings_save(patch, expected_revision) from 20261220100000_bookings.sql: the key busy_all_day; switching
--   bookings on, another zone and more days ahead ask for another read of the calendars;
-- - booking_feed_rotate() from 20261220100000_bookings.sql: sets feed_rotated_at;
-- - booking_purge() from 20261220120000_booking_review.sql: busy times that are over, and every busy time of a calendar
--   without a good read for 30 days, go; a cancelled booking keeps its row, emptied of the visitor, until its date (its
--   id is how a leftover event in the creator's calendar is known).
--
-- The new enum value is not used inside this transaction (no cast, no SQL-language body, no default names it):
-- worker_call is plpgsql, parsed at its first call, and cron.schedule stores text.
--
-- Tests: supabase/tests/bookings_calendars.test.sql; bookings.test.sql, bookings_scheduler.test.sql and ai.test.sql
-- know the new functions, job and enum value. Hosted: docs/SUPABASE_SETUP.md entry 26 and go-live step 15. Never apply
-- it to the hosted project without the founder's go-ahead.
--
-- Rollback (in this order; the enum value 'booking-calendars' stays, Postgres cannot drop an enum value; worker_call is
-- restored from 20261221110000_booking_scheduler.sql, which then refuses the value with 'linkyo:invalid'):
--   select cron.unschedule('linkyo-booking-calendars');
--   select vault.update_secret(s.id, '', null, null) from vault.secrets s where s.name like 'calendar:%';
--   drop trigger booking_calendar_secret_clear on public.connections;
--   drop trigger booking_service_reads_further on public.booking_services;
--   drop function public.booking_calendar_add(text, text), public.booking_calendar_remove(uuid),
--     public.my_booking_calendars(), public.my_booking_busy(timestamptz, timestamptz), public.booking_feed_stop(),
--     public.booking_calendars_claim(integer, integer, integer, text, uuid, uuid),
--     public.booking_calendar_store(uuid, uuid, jsonb, text, text, timestamptz, text),
--     public.booking_calendar_not_modified(uuid, uuid), public.booking_calendar_failed(uuid, uuid, text, boolean),
--     public.booking_feed(text), public.booking_owner_contact(uuid), public.booking_calendar_secret_clear(),
--     public.booking_service_reads_further(), public.booking_calendars_outdated(uuid);
--   drop table public.booking_busy, public.connections;
--   alter table public.booking_settings drop column busy_all_day, drop column feed_rotated_at;
--   -- restore booking_limit and worker_call from 20261221110000_booking_scheduler.sql, booking_slot_problems,
--   -- booking_settings_save and booking_feed_rotate from 20261220100000_bookings.sql, booking_availability and
--   -- booking_purge from 20261220120000_booking_review.sql (create or replace, whole);
--   delete from public.booking_limits where scope = 'calendar_add';
--   alter table public.booking_limits drop constraint scope_known, add constraint scope_known check (scope in (
--     'booking_ip', 'booking_email', 'owner_email', 'link_resend', 'link_resend_ip', 'notify_code', 'manage_code'));
--   update public.booking_notifications set state = 'superseded', last_error = 'rollback', snapshot = '{}'::jsonb,
--     finished_at = now() where kind = 'calendar_stale' and state = 'queued';

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.booking_notification_start(uuid, uuid, text, integer)') is null then
    raise exception 'booking_calendars needs 20261222100000_booking_send_review.sql first';
  end if;
  if to_regtype('public.worker_job') is null then
    raise exception 'booking_calendars needs 20261221110000_booking_scheduler.sql first (public.worker_job)';
  end if;
  if to_regnamespace('vault') is null then
    raise exception 'booking_calendars needs Supabase Vault (schema vault)';
  end if;
  if to_regclass('public.connections') is not null then
    raise exception 'booking_calendars: public.connections exists already';
  end if;
end;
$$;

alter type public.worker_job add value if not exists 'booking-calendars';

-- ── Settings: all-day events and the feed's age ─────────────────────────────────────────────
alter table public.booking_settings
  add column busy_all_day boolean not null default true,
  add column feed_rotated_at timestamptz;
-- The owners' column grant (B2's list): both are theirs to read under RLS; the feed token's hash stays hidden.
grant select (busy_all_day, feed_rotated_at) on public.booking_settings to authenticated;

-- ── The calendars and their busy times (ADR §3, §13) ────────────────────────────────────────
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- B9 adds 'google' and 'microsoft'.
  provider text not null constraint provider_known check (provider in ('ics')),
  -- vault.secrets.id: the address (ics) or, with B9, the token.
  vault_secret_id uuid not null,
  -- B9 (docs/ARCHITECTURE.md).
  scopes text[] not null default '{}',
  refreshed_at timestamptz,
  label text not null constraint label_length check (char_length(label) between 1 and 40 and label !~ '[[:cntrl:]]'),
  host text not null constraint host_format check (
    host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and char_length(host) <= 253),
  -- SHA-256 of the normalised address.
  url_hash text not null constraint url_hash_format check (url_hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'new' constraint state_known check (state in ('new', 'ok', 'stale', 'broken')),
  -- The last attempt (set when claimed) and the last read that ended well (200 or 304).
  last_read_at timestamptz,
  last_ok_at timestamptz,
  last_error text constraint last_error_known check (last_error is null or last_error in
    ('blocked', 'not_found', 'gone', 'not_calendar', 'too_large', 'timeout', 'http_error', 'parse_timeout')),
  etag text constraint etag_length check (etag is null or (char_length(etag) <= 200 and etag ~ '^[\x21-\x7e]+$')),
  last_modified text constraint last_modified_length check (last_modified is null or char_length(last_modified) <= 64),
  -- How far the stored spans reach (a 304 is trusted only up to it) and the account's zone they were read in.
  window_end timestamptz,
  read_zone text,
  events integer constraint events_range check (events is null or events between 0 and 5000),
  claim uuid,
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  -- The owner saved something the copy does not fit (bookings on again, another zone, more days ahead): due again a
  -- minute after the last attempt. The attempt itself stays, so no save makes Linkyo read more often than that.
  reread boolean not null default false,
  -- Since when Linkyo tries again after a pause (bookings came on, a suspension ended): the alert's hours count from
  -- here when it is later than the last good read. Null: never paused.
  reading_since timestamptz,
  constraint one_url_per_account unique (profile_id, url_hash)
);

create table public.booking_busy (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  connection_id uuid not null references public.connections (id) on delete cascade,
  span tstzrange not null constraint span_valid check (not isempty(span) and lower_inc(span) and not upper_inc(span)
    and lower(span) is not null and upper(span) is not null),
  all_day boolean not null default false,
  synced_at timestamptz not null default now()
);
-- btree_gist is installed (B2): the slot rules find an account's spans by overlap.
create index booking_busy_span on public.booking_busy using gist (profile_id, span);
create index booking_busy_connection on public.booking_busy (connection_id);

-- Functions only: no policy, nothing for anon or authenticated. The service role keeps its default access (the @real
-- specs read and arrange rows with it).
alter table public.connections enable row level security;
alter table public.booking_busy enable row level security;
revoke all on public.connections, public.booking_busy from anon, authenticated;
revoke all on sequence public.booking_busy_id_seq from anon, authenticated;

-- The adds' rate brake counts in booking_limits.
alter table public.booking_limits drop constraint scope_known;
alter table public.booking_limits add constraint scope_known check (scope in ('booking_ip', 'booking_email', 'owner_email',
  'link_resend', 'link_resend_ip', 'notify_code', 'manage_code', 'calendar_add'));

/**
 * A calendar's address leaves Vault with its row (a removal, or an account's deletion through the cascade): emptied and
 * renamed 'calendar-removed:<id>', because postgres may not delete Vault rows and an emptied entry counts as unset.
 * Runs as postgres, Vault's user; nobody else may call it.
 */
create function public.booking_calendar_secret_clear() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform vault.update_secret(old.vault_secret_id, '', 'calendar-removed:' || old.id::text, null);
  return old;
end;
$$;
create trigger booking_calendar_secret_clear before delete on public.connections
  for each row execute function public.booking_calendar_secret_clear();

-- ── The calendar numbers (mirrored in apps/web/src/features/bookings/limits.ts) ──────────────
-- booking_limit() is replaced whole (copied from 20261221110000_booking_scheduler.sql) with nine names added.
/**
 * Every number of the bookings in SQL (ADR §5, §10, §12, §13, §17), with the calendars' (slice 7): at most 3 calendars
 * and 10 adds a day, a read every 15 minutes (the owner's own at most once a minute), stale after 30 minutes without a
 * good read, the alert after 6 hours, at most 5000 spans, a read window 8 days past the furthest bookable day, and the
 * feed's last 30 days.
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
    when 'send_tries' then 6
    when 'max_calendars' then 3
    when 'calendar_adds_day' then 10
    when 'calendar_read_minutes' then 15
    when 'calendar_stale_minutes' then 30
    when 'calendar_alert_hours' then 6
    when 'calendar_manual_read_seconds' then 60
    when 'calendar_max_spans' then 5000
    when 'calendar_window_extra_days' then 8
    when 'feed_past_days' then 30
  end;
  if value is null then
    raise exception 'linkyo:unknownLimit' using errcode = 'P0001', detail = coalesce(limit_name, 'null');
  end if;
  return value;
end;
$$;

-- ── Waking the calendars' job ───────────────────────────────────────────────────────────────
-- worker_call() is replaced whole (copied from 20261221110000_booking_scheduler.sql) with the calendars' path added.
-- The worker secret now opens both booking routes.
/**
 * Wakes one job's route: a POST to the origin from Vault plus the job's fixed path, with the bearer secret from Vault,
 * timing out after 5 s (the route answers 202 at once and works in after()). Answers pg_net's request id, or null with
 * a notice while Vault holds no origin or secret yet (a database before go-live step O.7d). An origin that
 * worker_origin_ok refuses raises 'linkyo:origin'. Executable by its owner only: the cron jobs run as it.
 */
create or replace function public.worker_call(job public.worker_job) returns bigint
language plpgsql set search_path = '' as $$
declare
  job_path text := case job
    when 'bookings' then '/api/maintenance/bookings'
    when 'booking-calendars' then '/api/maintenance/booking-calendars'
  end;
  origin text;
  secret text;
  env text;
begin
  select s.decrypted_secret into origin from vault.decrypted_secrets s where s.name = 'worker_origin';
  select s.decrypted_secret into secret from vault.decrypted_secrets s where s.name = 'worker_secret';
  select s.decrypted_secret into env from vault.decrypted_secrets s where s.name = 'worker_env';
  if job_path is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'job';
  end if;
  if coalesce(origin, '') = '' or coalesce(secret, '') = '' then
    raise notice 'worker_call: Vault holds no worker_origin or worker_secret yet';
    return null;
  end if;
  origin := lower(rtrim(trim(origin), '/'));
  if not public.worker_origin_ok(origin, env) then
    raise exception 'linkyo:origin' using errcode = 'P0001';
  end if;
  return net.http_post(
    url := origin || job_path,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 5000);
end;
$$;
revoke execute on function public.worker_call(public.worker_job) from public, anon, authenticated, service_role;

-- ── Internal: who an owner's alert goes to ──────────────────────────────────────────────────
/**
 * The owner object of booking_snapshot (20261222100000_booking_send_review.sql) on the keys a mail without a booking
 * needs: the page's display name, the address for owner mail (notify_email only once verified, else the account's),
 * the language (owner_locale, else the profile's), the zone and discretion. Null for an unknown account.
 */
create function public.booking_owner_contact(account uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'displayName', coalesce(r.page, si.page) #>> '{profile,displayName}',
    'email', case when s.notify_email_verified_at is not null then s.notify_email::text else u.email::text end,
    'locale', coalesce(s.owner_locale, p.locale), 'timeZone', s.time_zone, 'discreet', s.discreet_emails)
  from public.profiles p
  left join public.booking_settings s on s.profile_id = p.id
  left join public.sites si on si.profile_id = p.id
  left join public.site_releases r on r.profile_id = p.id
  left join auth.users u on u.id = p.id
  where p.id = account;
$$;

-- ── For owners: the calendars (ADR §13, §14) ────────────────────────────────────────────────
/**
 * Adds a busy calendar by its secret iCal address and answers {id, label, host}. The address is trimmed, webcal:// and
 * webcals:// become https://, the host is lower-cased; anything else is refused with 'linkyo:invalid' detail 'url':
 * another scheme, more than 2048 characters, whitespace or control characters, user info, a port, an IP address, a
 * host without a dot or not a host name. The label is trimmed with its whitespace collapsed; without one it is Google,
 * Outlook, iCloud or the host (cut to 40); over 40 characters: 'linkyo:invalid' detail 'label'. The same address twice:
 * 'linkyo:conflict' detail 'duplicate'; a 4th calendar: 'linkyo:limit' detail 'calendars'; an 11th add within 24 hours
 * (removals or not): 'linkyo:limit' detail 'calendar_adds'. The address goes to Vault ('calendar:<id>'), the row keeps
 * its SHA-256. Bumps the settings revision.
 */
create function public.booking_calendar_add(url text, label text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  address text := btrim(coalesce(url, ''));
  host_name text;
  rest text;
  clean_label text := btrim(regexp_replace(coalesce(label, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  address_hash text;
  new_id uuid := gen_random_uuid();
  secret_id uuid;
  moment timestamptz;
begin
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  -- The address: https only (webcal is https), no user info or port, a host name with a dot.
  if char_length(address) > 4096 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'url';
  end if;
  if address ~* '^webcals?://' then
    address := 'https://' || regexp_replace(address, '^webcals?://', '', 'i');
  elsif address ~* '^https://' then
    address := 'https://' || substr(address, 9);
  else
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'url';
  end if;
  if address ~ '[[:space:][:cntrl:]]' or address !~ '^https://[^/?#\s@:]+(/[^\s]*)?$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'url';
  end if;
  host_name := lower(substring(address from '^https://([^/?#\s@:]+)'));
  rest := coalesce(substring(address from '^https://[^/?#\s@:]+(.*)$'), '');
  if host_name ~ '^[0-9.]+$' or strpos(host_name, '[') > 0 or strpos(host_name, '.') = 0
    or char_length(host_name) > 253
    or host_name !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'url';
  end if;
  address := 'https://' || host_name || rest;
  if char_length(address) > 2048 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'url';
  end if;
  -- The label.
  if clean_label = '' then
    clean_label := case
      when host_name = 'google.com' or host_name like '%.google.com' then 'Google'
      when host_name in ('outlook.office365.com', 'outlook.live.com', 'outlook.office.com') then 'Outlook'
      when host_name = 'icloud.com' or host_name like '%.icloud.com' then 'iCloud'
      else left(host_name, 40)
    end;
  end if;
  if char_length(clean_label) > 40 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'label';
  end if;
  address_hash := encode(extensions.digest(address, 'sha256'), 'hex');
  if exists (select 1 from public.connections c where c.profile_id = me and c.url_hash = address_hash) then
    raise exception 'linkyo:conflict' using errcode = 'P0001', detail = 'duplicate';
  end if;
  if (select count(*) from public.connections c where c.profile_id = me and c.provider = 'ics')
      >= public.booking_limit('max_calendars') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'calendars';
  end if;
  if not public.booking_limit_take('calendar_add', me::text, me, public.booking_limit('calendar_adds_day'), 86400) then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'calendar_adds';
  end if;
  secret_id := vault.create_secret(address, 'calendar:' || new_id::text, 'Linkyo busy calendar');
  insert into public.connections (id, profile_id, provider, vault_secret_id, label, host, url_hash, state, created_at)
    values (new_id, me, 'ics', secret_id, clean_label, host_name, address_hash, 'new', moment);
  perform public.booking_revision_bump(me);
  return jsonb_build_object('id', new_id, 'label', clean_label, 'host', host_name);
end;
$$;

/**
 * Removes one of the owner's calendars ('linkyo:notFound' for another account's or none): its queued alert that no
 * sender holds is superseded, the row goes (the trigger empties its address in Vault, the cascade takes its spans).
 * Bumps the settings revision.
 */
create function public.booking_calendar_remove(connection uuid) returns void
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  moment timestamptz;
  found_id uuid;
begin
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  select c.id into found_id from public.connections c where c.id = connection and c.profile_id = me for update;
  if found_id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- A row a sender holds (its claim live or lapsed) is an attempt that may have gone (MAIL-1b): left to that sender.
  update public.booking_notifications n
    set state = 'superseded', last_error = 'removed', snapshot = '{}'::jsonb, finished_at = moment
    where n.profile_id = me and n.kind = 'calendar_stale' and n.state = 'queued'
      and n.dedupe_key like 'calendar_stale:' || found_id::text || ':%' and n.claim is null and n.unsettled_at is null;
  delete from public.connections c where c.id = found_id;
  perform public.booking_revision_bump(me);
end;
$$;

/**
 * The owner's calendars, oldest first: label, host, state, whether stale (30 minutes without a good read, since the add
 * when there never was one), the last attempt and the last good read, the last error's code and the busy times read.
 * Never the address, its Vault id or hash, the etag or the claim.
 */
create function public.my_booking_calendars() returns table (id uuid, label text, host text, state text, stale boolean,
  last_read_at timestamptz, last_ok_at timestamptz, last_error text, events integer, created_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
  stale_before timestamptz := public.booking_clock() - make_interval(mins => public.booking_limit('calendar_stale_minutes'));
begin
  return query
    select c.id, c.label, c.host, c.state, coalesce(c.last_ok_at, c.created_at) <= stale_before, c.last_read_at,
      c.last_ok_at, c.last_error, c.events, c.created_at
    from public.connections c
    where c.profile_id = me and c.provider = 'ics'
    order by c.created_at, c.id;
end;
$$;

/**
 * The owner's busy spans overlapping [from_at, to_at), for the week view: start, end and the all-day flag, by start,
 * at most 2000. A range over 31 days (an hour more for a change of clocks) or ending before it starts:
 * 'linkyo:invalid' detail 'range'.
 */
create function public.my_booking_busy(from_at timestamptz, to_at timestamptz) returns table (start_at timestamptz,
  end_at timestamptz, all_day boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
begin
  if from_at is null or to_at is null or to_at <= from_at or to_at - from_at > interval '31 days 1 hour' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'range';
  end if;
  return query
    select lower(y.span), upper(y.span), y.all_day
    from public.booking_busy y
    where y.profile_id = me and y.span && tstzrange(from_at, to_at, '[)')
    order by lower(y.span), upper(y.span), y.id
    limit 2000;
end;
$$;

-- ── For owners: the feed (ADR §13) ──────────────────────────────────────────────────────────
-- booking_feed_rotate() is replaced whole (copied from 20261220100000_bookings.sql) and records when.
/** A new secret address for the creator's calendar feed: only its SHA-256 is stored, with the moment it was made. */
create or replace function public.booking_feed_rotate() returns text
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform public.booking_settings_lock(me);
  update public.booking_settings x set feed_token_hash = encode(extensions.digest(token, 'sha256'), 'hex'),
      feed_rotated_at = public.booking_clock(), revision = x.revision + 1, updated_at = now()
    where x.profile_id = me;
  return token;
end;
$$;

/** Ends the feed without a new address: the hash and its date go, every subscription answers 404. */
create function public.booking_feed_stop() returns void
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
begin
  perform public.booking_settings_lock(me);
  update public.booking_settings x set feed_token_hash = null, feed_rotated_at = null, revision = x.revision + 1,
      updated_at = now()
    where x.profile_id = me;
end;
$$;

-- ── What outdates a calendar's copy ─────────────────────────────────────────────────────────
/**
 * Asks for another read (reread) of the account's calendars whose copy no longer fits what can be booked: read in
 * another zone (an all-day event is another day there), or not as far ahead as the furthest bookable day of any service
 * + 1 (the rule of the conditional read in booking_calendars_claim), or not known yet (its first read may be on its way,
 * with the zone and the days as they were). Without it, times the calendar says are busy were offered until the next
 * run. Called once per change, never by a read: the claim takes the mark off, so a calendar that cannot be read, whose
 * copy stays short, is tried once more and not again and again. A broken one keeps its hour.
 */
create function public.booking_calendars_outdated(account uuid) returns void
language sql security definer set search_path = '' as $$
  update public.connections x set reread = true
    from (
      select s.time_zone, greatest(s.max_days_ahead, coalesce((
          select max(v.max_days_ahead) from public.booking_services v where v.profile_id = s.profile_id), 0)) as horizon
      from public.booking_settings s where s.profile_id = account) now_booked
    where x.profile_id = account and x.provider = 'ics' and x.state <> 'broken'
      and (x.read_zone is distinct from now_booked.time_zone
        or x.window_end is null or x.window_end < public.booking_clock() + make_interval(days => now_booked.horizon + 1));
$$;

/** A service that is new, or whose own days ahead changed, may be booked further ahead than the calendars were read. */
create function public.booking_service_reads_further() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.max_days_ahead is distinct from old.max_days_ahead then
    perform public.booking_calendars_outdated(new.profile_id);
  end if;
  return null;
end;
$$;
create trigger booking_service_reads_further after insert or update of max_days_ahead on public.booking_services
  for each row when (new.max_days_ahead is not null) execute function public.booking_service_reads_further();

-- ── For owners: the settings, with busy_all_day ─────────────────────────────────────────────
-- booking_settings_save() is replaced whole (copied from 20261220100000_bookings.sql) with the key busy_all_day and
-- what a save changes for the calendars.
/**
 * Saves the settings named in `patch` (unknown keys: 'linkyo:invalid' with the key as detail; an outdated
 * `expected_revision`: 'linkyo:conflict'). The zone is checked against pg_timezone_names (features/bookings/zones.ts
 * canonicalises it first); a change of zone or holiday region re-flags future bookings, never moves them. The
 * notification address, the AVV and the health answer have functions of their own. Switching bookings on asks for
 * another read of every calendar (none was read meanwhile) and starts the alert's hours; another zone or more days ahead
 * does so for the calendars whose copy no longer fits (booking_calendars_outdated).
 */
create or replace function public.booking_settings_save(patch jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  unknown text;
  calendar_changed boolean;
  before public.booking_settings;
begin
  if jsonb_typeof(patch) is distinct from 'object' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'patch';
  end if;
  select k into unknown from jsonb_object_keys(patch) k
    where k not in ('enabled', 'time_zone', 'holiday_region', 'min_notice_minutes', 'max_days_ahead', 'slot_step_minutes',
      'daily_cap', 'approval', 'cancel_until_minutes', 'reschedule_max', 'reminder_minutes', 'phone_field', 'note_field',
      'discreet_emails', 'owner_locale', 'reply_to_visible', 'policy', 'payment_note', 'page_action', 'hours_are_opening',
      'busy_stale', 'retention_days', 'feed_includes_names', 'busy_all_day')
    limit 1;
  if unknown is not null then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = unknown;
  end if;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  if patch ? 'time_zone' and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = patch ->> 'time_zone') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'time_zone';
  end if;
  calendar_changed := (patch ? 'time_zone' and patch ->> 'time_zone' is distinct from s.time_zone)
    or (patch ? 'holiday_region' and patch ->> 'holiday_region' is distinct from s.holiday_region);
  before := s;
  begin
    update public.booking_settings x set
      enabled = case when patch ? 'enabled' then (patch ->> 'enabled')::boolean else x.enabled end,
      time_zone = case when patch ? 'time_zone' then patch ->> 'time_zone' else x.time_zone end,
      holiday_region = case when patch ? 'holiday_region' then patch ->> 'holiday_region' else x.holiday_region end,
      min_notice_minutes = case when patch ? 'min_notice_minutes' then (patch ->> 'min_notice_minutes')::integer else x.min_notice_minutes end,
      max_days_ahead = case when patch ? 'max_days_ahead' then (patch ->> 'max_days_ahead')::integer else x.max_days_ahead end,
      slot_step_minutes = case when patch ? 'slot_step_minutes' then (patch ->> 'slot_step_minutes')::integer else x.slot_step_minutes end,
      daily_cap = case when patch ? 'daily_cap' then (patch ->> 'daily_cap')::integer else x.daily_cap end,
      approval = case when patch ? 'approval' then patch ->> 'approval' else x.approval end,
      cancel_until_minutes = case when patch ? 'cancel_until_minutes' then (patch ->> 'cancel_until_minutes')::integer else x.cancel_until_minutes end,
      reschedule_max = case when patch ? 'reschedule_max' then (patch ->> 'reschedule_max')::smallint else x.reschedule_max end,
      reminder_minutes = case when patch ? 'reminder_minutes'
        then array(select e::integer from jsonb_array_elements_text(patch -> 'reminder_minutes') e) else x.reminder_minutes end,
      phone_field = case when patch ? 'phone_field' then patch ->> 'phone_field' else x.phone_field end,
      note_field = case when patch ? 'note_field' then (patch ->> 'note_field')::boolean else x.note_field end,
      discreet_emails = case when patch ? 'discreet_emails' then (patch ->> 'discreet_emails')::boolean else x.discreet_emails end,
      owner_locale = case when patch ? 'owner_locale' then patch ->> 'owner_locale' else x.owner_locale end,
      reply_to_visible = case when patch ? 'reply_to_visible' then (patch ->> 'reply_to_visible')::boolean else x.reply_to_visible end,
      policy = case when patch ? 'policy' then trim(patch ->> 'policy') else x.policy end,
      payment_note = case when patch ? 'payment_note' then trim(patch ->> 'payment_note') else x.payment_note end,
      page_action = case when patch ? 'page_action' then (patch ->> 'page_action')::boolean else x.page_action end,
      hours_are_opening = case when patch ? 'hours_are_opening' then (patch ->> 'hours_are_opening')::boolean else x.hours_are_opening end,
      busy_stale = case when patch ? 'busy_stale' then patch ->> 'busy_stale' else x.busy_stale end,
      retention_days = case when patch ? 'retention_days' then (patch ->> 'retention_days')::integer else x.retention_days end,
      feed_includes_names = case when patch ? 'feed_includes_names' then (patch ->> 'feed_includes_names')::boolean else x.feed_includes_names end,
      busy_all_day = case when patch ? 'busy_all_day' then (patch ->> 'busy_all_day')::boolean else x.busy_all_day end,
      revision = x.revision + 1,
      updated_at = now()
    where x.profile_id = me
    returning * into s;
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
      or invalid_parameter_value or datatype_mismatch then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'settings';
  end;
  if calendar_changed then
    perform public.booking_flag_outside(me, public.booking_clock());
  end if;
  if s.enabled and not before.enabled then
    update public.connections c set reread = true, reading_since = public.booking_clock()
      where c.profile_id = me and c.provider = 'ics';
  elsif s.time_zone <> before.time_zone or s.max_days_ahead > before.max_days_ahead then
    perform public.booking_calendars_outdated(me);
  end if;
  return jsonb_build_object('revision', s.revision);
end;
$$;

-- ── For the server: the calendars' job (ADR §12, §13; EG16a–c) ──────────────────────────────
/**
 * Claims calendars to read for `lease_seconds` (10 to 120) and answers each with its address (from Vault), the
 * conditional read's etag and last-modified (only after a good read in the account's current zone whose spans reach
 * the furthest bookable day + 1), the account's zone, the read window (a day back to the furthest bookable day of any
 * service + 1 + 8 days) and the ids of the account's bookings (the latest 5000, any status, over or not: a moved
 * booking may have left its old event on a later day), so their events in the creator's calendar never block the
 * creator. At most `max_rows` (0 to 10); a row is due when no live claim holds it and its last attempt is
 * `min_age_seconds` (0 to 3600) old, or a minute (calendar_manual_read_seconds) when a save asked for another read; the
 * claim takes that mark off. So a calendar is read at most once a minute and once a run, whatever its owner saves. The
 * longest unread comes first, and a read that failed or took over 5 seconds counts as an hour younger than it is: a few
 * that never answer, or slowly, cannot use up a run, and one bad moment shuts none out for good. No index helps this
 * order; the claim sorts the few that are due. Scope: everything (the job), the account of a username (`handle`, the
 * visitors' refresh), an account, or one calendar (`connection`, the owner's "Neu lesen", with `account` that
 * account's). Never an account that is not active. The job and the visitors' refresh read only accounts with bookings
 * on, and a broken calendar only an hour after its last attempt or when a save asks; the owner's read of one calendar
 * works whatever `enabled` says and whatever the state (its minimum age is its brake). A last attempt longer ago than
 * the alert's 6 hours means that nobody tried (a suspension, a job that stood still): reading_since starts again. A
 * calendar whose Vault entry is empty is never handed out: it turns broken ('not_found').
 */
create function public.booking_calendars_claim(max_rows integer, lease_seconds integer, min_age_seconds integer,
  handle text default null, connection uuid default null, account uuid default null)
returns table (id uuid, profile_id uuid, claim uuid, url text, etag text, last_modified text, time_zone text,
  window_from timestamptz, window_to timestamptz, own_ids uuid[])
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  moment timestamptz := public.booking_clock();
  take integer := least(greatest(coalesce(max_rows, 0), 0), 10);
  lease integer := least(greatest(coalesce(lease_seconds, 60), 10), 120);
  min_age integer := least(greatest(coalesce(min_age_seconds, 0), 0), 3600);
  reread_age integer := least(min_age, public.booking_limit('calendar_manual_read_seconds'));
  owner_read boolean := connection is not null;
  target uuid;
  r record;
  address text;
  horizon integer;
  zone text;
  new_claim uuid;
  conditional boolean;
begin
  if take = 0 then
    return;
  end if;
  if handle is not null then
    select p.id into target from public.profiles p where p.username = lower(trim(handle))::extensions.citext;
    if target is null then
      return;
    end if;
  end if;
  for r in
    select c.id as row_id, c.profile_id as row_profile, c.vault_secret_id, c.state as row_state, c.etag as row_etag,
        c.last_modified as row_modified, c.window_end as row_window_end, c.read_zone as row_zone, c.last_read_at as row_read
      from public.connections c
      join public.booking_settings s on s.profile_id = c.profile_id
      join public.profiles p on p.id = c.profile_id and p.status = 'active'
      where c.provider = 'ics'
        and (c.claimed_until is null or c.claimed_until < moment)
        and (c.last_read_at is null
          or c.last_read_at <= moment - make_interval(secs => case when c.reread then reread_age else min_age end))
        and (owner_read or c.reread or c.state <> 'broken' or c.last_read_at is null
          or c.last_read_at <= moment - interval '1 hour')
        and (owner_read or s.enabled)
        and (connection is null or c.id = connection)
        and (account is null or c.profile_id = account)
        and (target is null or c.profile_id = target)
      -- A good read ran from last_read_at to last_ok_at.
      order by c.last_read_at + case
          when c.state = 'stale' or (c.state = 'ok' and c.last_ok_at - c.last_read_at > interval '5 seconds')
          then interval '1 hour' else interval '0' end nulls first,
        c.created_at, c.id
      limit take
      for update of c skip locked
  loop
    select ds.decrypted_secret into address from vault.decrypted_secrets ds where ds.id = r.vault_secret_id;
    if coalesce(address, '') = '' then
      update public.connections x set state = 'broken', last_error = 'not_found', last_read_at = moment, reread = false,
          claim = null, claimed_until = null
        where x.id = r.row_id;
      continue;
    end if;
    select greatest(s.max_days_ahead, coalesce(max(v.max_days_ahead), 0)), s.time_zone into horizon, zone
      from public.booking_settings s
      left join public.booking_services v on v.profile_id = s.profile_id
      where s.profile_id = r.row_profile
      group by s.max_days_ahead, s.time_zone;
    new_claim := gen_random_uuid();
    update public.connections x set claim = new_claim, claimed_until = moment + make_interval(secs => lease),
        last_read_at = moment, reread = false,
        reading_since = case when r.row_read < moment - make_interval(hours => public.booking_limit('calendar_alert_hours'))
          then moment else x.reading_since end
      where x.id = r.row_id;
    conditional := coalesce(r.row_state = 'ok' and r.row_window_end >= moment + make_interval(days => horizon + 1)
      and r.row_zone = zone, false);
    id := r.row_id;
    profile_id := r.row_profile;
    claim := new_claim;
    url := address;
    etag := case when conditional then r.row_etag end;
    last_modified := case when conditional then r.row_modified end;
    time_zone := zone;
    window_from := moment - interval '1 day';
    window_to := moment + make_interval(days => horizon + 1 + public.booking_limit('calendar_window_extra_days'));
    own_ids := array(
      select b.id from public.bookings b
      where b.profile_id = r.row_profile
      order by b.starts_at desc, b.id
      limit 5000);
    return next;
  end loop;
end;
$$;

/**
 * A good read (200): the calendar's spans are replaced by `spans` ([{start, end, allDay}], at most 5000, each start
 * before its end, else 'linkyo:invalid' detail 'spans'), the calendar is ok with the read's etag and last-modified
 * (null when blank or not printable, cut to the columns), how far the spans reach, the zone they were read in and their
 * count; the claim is released and its queued alert that no sender holds is superseded. False, with nothing changed,
 * unless the row still holds this claim. Takes the profile row in key share before the calendar's (as
 * booking_settings_lock does): an account's deletion holds the profile and then reaches the calendar, while the spans'
 * foreign key needs the profile, so the other order could end in a deadlock (40P01) that fails the deletion.
 */
create function public.booking_calendar_store(connection uuid, claim uuid, spans jsonb, etag text, last_modified text,
  window_end timestamptz, read_zone text) returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  moment timestamptz := public.booking_clock();
  c public.connections;
  bad integer;
  stored integer;
  clean_etag text := nullif(left(btrim(coalesce(etag, '')), 200), '');
  clean_modified text := nullif(left(btrim(coalesce(last_modified, '')), 64), '');
begin
  perform 1 from public.profiles p where p.id = (select x.profile_id from public.connections x where x.id = connection)
    for key share;
  select * into c from public.connections x where x.id = connection for update;
  if c.id is null or claim is null or c.claim is distinct from claim then
    return false;
  end if;
  if jsonb_typeof(spans) is distinct from 'array'
    or jsonb_array_length(spans) > public.booking_limit('calendar_max_spans') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'spans';
  end if;
  begin
    select count(*) into bad from jsonb_array_elements(spans) e
      where jsonb_typeof(e) is distinct from 'object'
        or (e ->> 'start')::timestamptz is null or (e ->> 'end')::timestamptz is null
        or not isfinite((e ->> 'start')::timestamptz) or not isfinite((e ->> 'end')::timestamptz)
        or (e ->> 'start')::timestamptz >= (e ->> 'end')::timestamptz
        or coalesce(jsonb_typeof(e -> 'allDay'), 'boolean') not in ('boolean', 'null');
  exception when data_exception then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'spans';
  end;
  if bad > 0 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'spans';
  end if;
  if clean_etag !~ '^[\x21-\x7e]+$' then
    clean_etag := null;
  end if;
  if clean_modified !~ '^[\x20-\x7e]+$' then
    clean_modified := null;
  end if;
  delete from public.booking_busy y where y.connection_id = c.id;
  insert into public.booking_busy (profile_id, connection_id, span, all_day, synced_at)
    select c.profile_id, c.id, tstzrange((e ->> 'start')::timestamptz, (e ->> 'end')::timestamptz, '[)'),
      coalesce((e ->> 'allDay')::boolean, false), moment
    from jsonb_array_elements(spans) e;
  get diagnostics stored = row_count;
  update public.connections x set state = 'ok', last_ok_at = moment, last_error = null, etag = clean_etag,
      last_modified = clean_modified, window_end = window_end, read_zone = nullif(left(btrim(read_zone), 64), ''),
      events = stored, claim = null, claimed_until = null
    where x.id = c.id;
  update public.booking_notifications n
    set state = 'superseded', last_error = 'recovered', snapshot = '{}'::jsonb, finished_at = moment
    where n.profile_id = c.profile_id and n.kind = 'calendar_stale' and n.state = 'queued'
      and n.dedupe_key like 'calendar_stale:' || c.id::text || ':%' and n.claim is null and n.unsettled_at is null;
  return true;
end;
$$;

/**
 * A good read that changed nothing (304): the calendar is ok again with this read as its last good one, its spans stay,
 * the claim is released and its queued alert that no sender holds is superseded. False unless the row still holds this
 * claim.
 */
create function public.booking_calendar_not_modified(connection uuid, claim uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  moment timestamptz := public.booking_clock();
  c public.connections;
begin
  select * into c from public.connections x where x.id = connection for update;
  if c.id is null or claim is null or c.claim is distinct from claim then
    return false;
  end if;
  update public.connections x set state = 'ok', last_ok_at = moment, last_error = null, claim = null, claimed_until = null
    where x.id = c.id;
  update public.booking_notifications n
    set state = 'superseded', last_error = 'recovered', snapshot = '{}'::jsonb, finished_at = moment
    where n.profile_id = c.profile_id and n.kind = 'calendar_stale' and n.state = 'queued'
      and n.dedupe_key like 'calendar_stale:' || c.id::text || ':%' and n.claim is null and n.unsettled_at is null;
  return true;
end;
$$;

/**
 * A failed read: 'stale' (transient) or 'broken' (`permanent`) with its code ('linkyo:invalid' detail 'code' for an
 * unknown one), the claim released and the last copy of the spans kept; null unless the row still holds this claim.
 * The alert (ADR §12, §13; EG16b): when bookings are on and Linkyo has tried for 6 hours without a good read (since the
 * last one, since the add when there never was one, or since reading_since when nobody tried before that), one outbox
 * row 'calendar_stale' to the owner, due now and expiring in 24 hours, at most one per calendar and Berlin day (its
 * dedupe key), with the calendar by id, label and host (never its address), since when it could not be read, and whether
 * its busy times are known: none are before the first good read, or once the purge has deleted them.
 */
create function public.booking_calendar_failed(connection uuid, claim uuid, code text, permanent boolean) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  moment timestamptz := public.booking_clock();
  c public.connections;
  s public.booking_settings;
  unread_since timestamptz;
  new_state text := case when coalesce(permanent, false) then 'broken' else 'stale' end;
begin
  if code is null or code not in ('blocked', 'not_found', 'gone', 'not_calendar', 'too_large', 'timeout', 'http_error',
      'parse_timeout') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'code';
  end if;
  select * into c from public.connections x where x.id = connection for update;
  if c.id is null or claim is null or c.claim is distinct from claim then
    return null;
  end if;
  update public.connections x set state = new_state, last_error = code, claim = null, claimed_until = null
    where x.id = c.id
    returning * into c;
  select * into s from public.booking_settings x where x.profile_id = c.profile_id;
  -- greatest() leaves a null out: a calendar whose reads were never paused counts from its last good one.
  unread_since := greatest(coalesce(c.last_ok_at, c.created_at), c.reading_since);
  if coalesce(s.enabled, false)
    and unread_since <= moment - make_interval(hours => public.booking_limit('calendar_alert_hours')) then
    insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at,
        dedupe_key, snapshot)
      values (null, c.profile_id, 'calendar_stale', 'owner', 0, 0, moment, moment + interval '24 hours',
        'calendar_stale:' || c.id::text || ':' || to_char(moment at time zone 'Europe/Berlin', 'YYYY-MM-DD'),
        jsonb_build_object('kind', 'calendar_stale', 'recipient', 'owner',
          'owner', public.booking_owner_contact(c.profile_id),
          'calendar', jsonb_build_object('id', c.id, 'label', c.label, 'host', c.host, 'lastOkAt', c.last_ok_at,
            'since', unread_since, 'known', c.events is not null),
          'busyStale', s.busy_stale))
    on conflict on constraint dedupe_key_unique do nothing;
  end if;
  return new_state;
end;
$$;

/**
 * The private feed (GET /api/booking-feed/<token>, the route hashes the token): null for a hash that is not 64
 * lower-case hex, an unknown one or an account that is not active; else the owner's language and zone, whether names
 * are on, and the account's bookings that end within the last 30 days or later: requested and confirmed ones, completed
 * and no-shows; never holds, cancelled, declined or expired ones. Each: id, sequence, status, start, end, updatedAt and,
 * only with feed_includes_names, the service's title and the first word of the visitor's name (up to any white space:
 * a name pasted by the owner may hold a no-break space). Nothing else of the visitor or the place leaves. By start, at
 * most 2000.
 */
create function public.booking_feed(token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
  s public.booking_settings;
  language_code text;
begin
  if token_hash is null or token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into s from public.booking_settings x where x.feed_token_hash = token_hash;
  if s.profile_id is null or not public.is_active(s.profile_id) then
    return null;
  end if;
  select coalesce(s.owner_locale, p.locale) into language_code from public.profiles p where p.id = s.profile_id;
  return jsonb_build_object('locale', language_code, 'timeZone', s.time_zone, 'names', s.feed_includes_names,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'sequence', e.sequence, 'status', e.status, 'start', e.starts_at,
          'end', e.ends_at, 'updatedAt', e.updated_at,
          'service', case when s.feed_includes_names then e.service_title end,
          'firstName', case when s.feed_includes_names then substring(e.visitor_name from '\S+') end)
        order by e.starts_at, e.id)
      from (
        select b.id, b.sequence, b.status, b.starts_at, b.ends_at, b.updated_at, b.service_title, b.visitor_name
        from public.bookings b
        where b.profile_id = s.profile_id and b.status in ('requested', 'confirmed', 'completed', 'no_show')
          and b.ends_at >= moment - make_interval(days => public.booking_limit('feed_past_days'))
        order by b.starts_at, b.id
        limit 2000
      ) e), '[]'::jsonb));
end;
$$;

-- ── Slots: busy times close starts (ADR §5 step 7, EG16e) ───────────────────────────────────
-- booking_slot_problems() is replaced whole (copied from 20261220100000_bookings.sql) with 'busy' after 'taken'.
/**
 * Every reason a start of an option is not bookable at `moment` (ADR §5 step 7): 'option' (no such option of the
 * account), 'notice', 'window', the calendar's ('hours', 'time_off', 'holiday'), 'cap' (the local day's cap), 'taken'
 * (another live booking with the buffers and travel times: A and B are valid only when B.starts_at >=
 * A.ends_at + greatest(after(A), before(B)) or the same with A and B swapped) and 'busy' (slice 7: a busy span of the
 * creator's calendars, all-day ones only with busy_all_day, overlaps the start's time widened by the option's buffers
 * and travel, a span having none of its own: fine when from_at >= span end + before or span start >= to_at + after;
 * or busy_stale 'closed' while a calendar has had no good read for 30 minutes, only while bookings are on: nothing reads
 * the calendars otherwise, and only the owner sets a time then). `except_booking` leaves a booking out,
 * so a move is never refused for overlapping its own old time; it does not apply to busy spans (the import drops the
 * creator's own bookings by their UID).
 */
create or replace function public.booking_slot_problems(account uuid, slot_option uuid, from_at timestamptz,
  moment timestamptz, except_booking uuid) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  s public.booking_settings;
  duration integer;
  notice integer;
  horizon integer;
  before_new integer;
  after_new integer;
  to_at timestamptz;
  problems text[];
begin
  select * into s from public.booking_settings where profile_id = account;
  select so.minutes, coalesce(v.min_notice_minutes, s.min_notice_minutes), coalesce(v.max_days_ahead, s.max_days_ahead),
      v.buffer_before + p.travel_before, v.buffer_after + p.travel_after
    into duration, notice, horizon, before_new, after_new
    from public.booking_service_options so
    join public.booking_services v on v.id = so.service_id
    join public.booking_places p on p.id = so.place_id
    where so.id = slot_option and so.profile_id = account;
  if duration is null or s.profile_id is null then
    return array['option'];
  end if;
  to_at := from_at + make_interval(mins => duration);
  problems := public.booking_time_problems(account, from_at, to_at);
  if from_at < moment + make_interval(mins => notice) then
    problems := 'notice'::text || problems;
  end if;
  if from_at > moment + make_interval(hours => 24 * horizon) then
    problems := problems || 'window'::text;
  end if;
  if s.daily_cap is not null and (
    select count(*) from public.bookings b
    where b.profile_id = account and b.status in ('pending_code', 'requested', 'confirmed')
      and b.id is distinct from except_booking
      and (b.starts_at at time zone s.time_zone)::date = (from_at at time zone s.time_zone)::date
  ) >= s.daily_cap then
    problems := problems || 'cap'::text;
  end if;
  if exists (
    select 1 from public.bookings b
    where b.profile_id = account and b.status in ('pending_code', 'requested', 'confirmed')
      and b.id is distinct from except_booking
      and not (
        from_at >= b.ends_at + make_interval(mins => greatest(b.buffer_after + b.travel_after, before_new))
        or b.starts_at >= to_at + make_interval(mins => greatest(after_new, b.buffer_before + b.travel_before)))
  ) then
    problems := problems || 'taken'::text;
  end if;
  if (s.enabled and s.busy_stale = 'closed' and exists (
      select 1 from public.connections c
      where c.profile_id = account and c.provider = 'ics'
        and coalesce(c.last_ok_at, c.created_at) <= moment - make_interval(mins => public.booking_limit('calendar_stale_minutes'))))
    or exists (
      select 1 from public.booking_busy y
      where y.profile_id = account and (not y.all_day or s.busy_all_day)
        and y.span && tstzrange(from_at - make_interval(mins => before_new), to_at + make_interval(mins => after_new), '()'))
  then
    problems := problems || 'busy'::text;
  end if;
  return problems;
end;
$$;
revoke execute on function public.booking_slot_problems(uuid, uuid, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;

-- booking_availability() is replaced whole (copied from 20261220120000_booking_review.sql) with the calendars' keys.
/**
 * Everything the slot engine (features/bookings/slots.ts) needs for the account's local dates `from_day` to `to_day`
 * (at most 31): hours, overrides, time off, holidays with the account's overrides, live bookings with their buffers and
 * travel times (minus `except_booking`), busy spans (slice 7: around the dates as the bookings, all-day ones only with
 * busy_all_day; busyClosed while busy_stale is 'closed' and a calendar has had no good read for 30 minutes;
 * calendarsDue when a calendar should be read again, as booking_calendars_claim judges: no live claim, its last attempt
 * 15 minutes old, or one when a save asked for another read, a broken one's an hour; the route schedules a refresh then
 * and never fetches), the live bookings per local day and the options of the active services with their duration, buffers
 * plus travel, notice, window and approval (place, service, settings: a manual option's start needs booking_create's
 * request margin too). Null while the account has no offer.
 */
create or replace function public.booking_availability(handle text, from_day date, to_day date, except_booking uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  account uuid;
  s public.booking_settings;
  range_from timestamptz;
  range_to timestamptz;
  moment timestamptz;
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
  moment := public.booking_clock();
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
    'busy', coalesce((
      select jsonb_agg(jsonb_build_object('start', lower(y.span), 'end', upper(y.span))
        order by lower(y.span), upper(y.span), y.id)
      from public.booking_busy y
      where y.profile_id = account and (not y.all_day or s.busy_all_day)
        and y.span && tstzrange(range_from - interval '24 hours', range_to + interval '24 hours')), '[]'::jsonb),
    'busyClosed', s.busy_stale = 'closed' and exists (
      select 1 from public.connections c
      where c.profile_id = account and c.provider = 'ics'
        and coalesce(c.last_ok_at, c.created_at) <= moment - make_interval(mins => public.booking_limit('calendar_stale_minutes'))),
    'calendarsDue', exists (
      select 1 from public.connections c
      where c.profile_id = account and c.provider = 'ics'
        and (c.claimed_until is null or c.claimed_until < moment)
        and (c.last_read_at is null
          or c.last_read_at <= moment - make_interval(secs => case when c.reread
            then public.booking_limit('calendar_manual_read_seconds') else 60 * public.booking_limit('calendar_read_minutes') end))
        and (c.reread or c.state <> 'broken' or c.last_read_at is null or c.last_read_at <= moment - interval '1 hour')),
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

-- ── The purge: busy times nobody reads any more, and cancelled bookings (ADR §17) ───────────
-- booking_purge() is replaced whole (copied from 20261220120000_booking_review.sql) with the busy times and with the
-- cancelled bookings kept, emptied, until their date.
/**
 * Daily at 03:57 UTC (ADR §12, §17), with the clock of booking_clock(): queued rows past their expiry → expired;
 * snapshots of rows no longer queued emptied; the personal fields of bookings that ended more than retention_days ago
 * (default 90), or were cancelled more than 30 days ago, cleared (both HMACs too, and the request hash zeroed), with
 * their outbox rows; holds that expired without ever being confirmed deleted after 1 day; declined and other expired
 * bookings deleted 30 days after they closed, cancelled ones then too once their date is past (until it is, the creator's
 * calendar may still hold the event, which only the booking's id tells from a busy time); booking_limits after 1 day;
 * rows without a booking 7 days after they were sent, failed or expired; busy times that ended more than 2 days ago, and
 * all of a calendar that has had no good read for 30 days (bookings are off, the account is suspended, the calendar is
 * broken), whose next read is then a full one.
 */
create or replace function public.booking_purge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
  closed_before timestamptz := moment - make_interval(hours => 24 * public.booking_limit('purge_closed_days'));
  ids uuid[];
  expired_rows integer;
  emptied integer;
  purged integer;
  holds integer;
  closed integer;
  limits integer;
  outbox integer;
  busy integer;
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
    where (b.ends_at < moment - make_interval(hours => 24 * coalesce(s.retention_days, 90))
        or (b.status in ('cancelled_visitor', 'cancelled_owner') and coalesce(b.cancelled_at, b.updated_at) < closed_before))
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
    where (b.status in ('declined', 'expired') or (b.status in ('cancelled_visitor', 'cancelled_owner') and b.ends_at <= moment))
      and coalesce(b.cancelled_at, b.updated_at) < closed_before;
  delete from public.booking_notifications n where n.booking_id = any (coalesce(ids, '{}')) and n.state <> 'queued';
  delete from public.bookings b where b.id = any (coalesce(ids, '{}'));
  get diagnostics closed = row_count;

  delete from public.booking_limits l where l.at < moment - make_interval(hours => 24 * public.booking_limit('purge_limits_days'));
  get diagnostics limits = row_count;
  delete from public.booking_notifications n
    where n.booking_id is null and n.state <> 'queued'
      and coalesce(n.finished_at, n.sent_at, n.created_at) < moment - make_interval(hours => 24 * public.booking_limit('purge_outbox_days'));
  get diagnostics outbox = row_count;

  -- A calendar that is being read, or whose rows another session holds, is left for tomorrow: the purge never waits for
  -- a reader that may be waiting for it. Without the etag, last-modified and window the next read is a full one: an
  -- unchanged file (304) would leave the calendar without its busy times. The count goes with the times it counted.
  select array_agg(old.id) into ids from (
    select c.id from public.connections c
      where coalesce(c.last_ok_at, c.created_at) < closed_before and (c.claimed_until is null or c.claimed_until < moment)
      for update skip locked) old;
  update public.connections c set etag = null, last_modified = null, window_end = null, events = null
    where c.id = any (coalesce(ids, '{}'));
  delete from public.booking_busy y where y.id in (
    select x.id from public.booking_busy x
      where x.connection_id = any (coalesce(ids, '{}')) or upper(x.span) < moment - interval '48 hours'
      for update skip locked);
  get diagnostics busy = row_count;
  return jsonb_build_object('expired', expired_rows, 'emptied', emptied, 'purged', purged, 'holds', holds,
    'closed', closed, 'limits', limits, 'outbox', outbox, 'busy', busy);
end;
$$;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on function public.booking_calendar_add(text, text), public.booking_calendar_remove(uuid),
  public.my_booking_calendars(), public.my_booking_busy(timestamptz, timestamptz), public.booking_feed_stop(),
  public.booking_feed_rotate(), public.booking_settings_save(jsonb, integer)
  from public, anon;
grant execute on function public.booking_calendar_add(text, text), public.booking_calendar_remove(uuid),
  public.my_booking_calendars(), public.my_booking_busy(timestamptz, timestamptz), public.booking_feed_stop(),
  public.booking_feed_rotate(), public.booking_settings_save(jsonb, integer)
  to authenticated;
revoke execute on function public.booking_calendars_claim(integer, integer, integer, text, uuid, uuid),
  public.booking_calendar_store(uuid, uuid, jsonb, text, text, timestamptz, text),
  public.booking_calendar_not_modified(uuid, uuid), public.booking_calendar_failed(uuid, uuid, text, boolean),
  public.booking_feed(text)
  from public, anon, authenticated;
grant execute on function public.booking_calendars_claim(integer, integer, integer, text, uuid, uuid),
  public.booking_calendar_store(uuid, uuid, jsonb, text, text, timestamptz, text),
  public.booking_calendar_not_modified(uuid, uuid), public.booking_calendar_failed(uuid, uuid, text, boolean),
  public.booking_feed(text)
  to service_role;
revoke execute on function public.booking_owner_contact(uuid), public.booking_calendar_secret_clear(),
  public.booking_calendars_outdated(uuid), public.booking_service_reads_further()
  from public, anon, authenticated, service_role;

-- ── pg_cron (as postgres): the calendars every 15 minutes ───────────────────────────────────
select cron.schedule('linkyo-booking-calendars', '*/15 * * * *', $$select public.worker_call('booking-calendars')$$);
