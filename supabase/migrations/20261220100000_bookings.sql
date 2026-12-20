-- Appointment booking, slice 1 (ADR 0110 §1, §3–§6, §10, §12, §17; docs/DECISIONS/0110-appointments.md; plan phase B2).
--
-- A creator offers services with durations at places (studio, home visit, video, phone), weekly hours with breaks,
-- other hours on single dates, time off and the holidays of their German state; visitors book a time on the creator
-- page without an account. Postgres itself guarantees that no two live bookings of one account overlap
-- (bookings_no_overlap); every write of one account is serialised on its booking_settings row, which is locked under
-- lock_timeout = '3s', so a burst on one popular account fails fast (55P03) instead of stalling every RPC.
--
-- New:
-- - btree_gist (schema extensions), for the exclusion constraints;
-- - tables booking_dpa_versions (with the first AVV version), booking_settings, booking_places, booking_services,
--   booking_service_options, booking_hours, booking_day_overrides, booking_time_off, booking_holiday_overrides,
--   bookings (no IP hash, no manage token hash: the manage token and code are derived from id and token_version and
--   never stored), booking_events, booking_notifications (the outbox), booking_limits and booking_heartbeat (service
--   only); RLS on for each; owners read their own rows of the first ten, but never notify_code_*, hold_code_* or
--   feed_token_hash (column grants); no client insert, update or delete anywhere;
-- - for visitors (anon): public_page_extras(handle, stale_days) (feeds, offer and hours from one public_page() call)
--   and booking_offer(handle);
-- - for the server (service role): booking_availability, booking_slot_allowed, booking_create, booking_status,
--   booking_code, booking_id_by_reference, booking_token_version, booking_for_manage, booking_visitor_cancel,
--   booking_visitor_reschedule, booking_visitor_forget, booking_email_correct, booking_link_resend, booking_limit_take,
--   booking_notifications_claim, booking_notifications_claim_ids, booking_cancel_all_future, booking_holidays,
--   booking_zone_offsets;
-- - for owners (authenticated): the configuration saves, booking_dpa_accept, booking_health_answer,
--   booking_notify_email_start/_confirm, booking_feed_rotate, booking_owner_add/_move/_cancel/_decide/_resend/
--   _no_show/_forget and the my_booking* reads;
-- - pg_cron: 'linkyo-booking-tick' (every minute: lapsed holds and requests, finished bookings) and
--   'linkyo-booking-purge' (03:57 UTC: retention, never-confirmed holds, limits, outbox);
-- - a before-delete trigger on profiles that enqueues one cancellation per future booking with sequence + 1;
-- - the usernames termin, termine, appointments, booking and bookings are reserved; projects whose address is termin or
--   termine are renamed to <slug>-2 (the first free number), the old address kept first in `was` (at most 3), in the
--   working copy (sites.page) and in the published copy (site_releases.page), by booking_rename_project_slugs() (owner
--   only; run once here, and again by the owner after O.7b if needed).
--
-- The clock: every write and job reads public.booking_clock() (clock_timestamp()) after taking its lock, never now()
-- (the transaction's start, read before the wait). pgTAP replaces booking_clock() inside its rolled-back transaction
-- to fix the time for expiry, purge and AVV-grace fixtures. Reads (the offer, the hours) use now().
-- Codes: the 6-digit hold code and the notification-address code are made here (booking_code_new()), stored only as
-- SHA-256 over `<id>:<code>`, and handed to the mail through the code row's snapshot, which is emptied once the row
-- is sent, failed or expired; booking_code() and booking_notify_email_confirm() take the code typed by the person.
--
-- Mirrored numbers: every constant of booking_limit(name) equals apps/web/src/features/bookings/limits.ts
-- (limits.test.ts reads the newest migration that defines booking_limit); the reserved usernames and project slugs
-- equal packages/blocks/src/rules.ts (features/account/reserved.test.ts and features/bookings/reserved-slugs.test.ts);
-- the currencies equal CURRENCIES in rules.ts.
-- Tests: supabase/tests/bookings.test.sql; ai.test.sql's list of cron jobs gains the two jobs here. The race of the
-- tick against the owner's decision and the 55P03 of a held settings row need two connections:
-- apps/web/e2e/bookings-db-real.spec.ts (@real, local stack).
-- Go-live (owner steps O.7a/O.7b, docs/SUPABASE_SETUP.md): the read-only counts first; this file refuses to run while
-- a profile holds one of the five names. Needs 20261207100000_event_feeds.sql (public_page_extras reads the feeds).
-- Never apply it to the hosted project without the founder's go-ahead.
--
-- Rollback (btree_gist stays; the reserved names and the renamed project addresses stay, a renamed project keeps its
-- old address in `was`):
--   select cron.unschedule('linkyo-booking-tick');
--   select cron.unschedule('linkyo-booking-purge');
--   drop trigger bookings_cancel_on_account_delete on public.profiles;
--   drop function public.booking_rename_project_slugs(), public.booking_rename_slug_in(jsonb, text, text),
--     public.booking_profile_deleted(), public.bookings_tick(), public.booking_purge(),
--     public.my_booking_export(), public.my_booking_stats(date, date), public.my_booking_notifications(uuid),
--     public.my_booking(uuid), public.my_bookings(text, text, timestamptz, timestamptz, text), public.my_bookings_state(),
--     public.booking_owner_forget(uuid, boolean), public.booking_owner_no_show(uuid), public.booking_owner_resend(uuid),
--     public.booking_owner_decide(uuid, boolean, text), public.booking_owner_cancel(uuid, text),
--     public.booking_owner_move(uuid, timestamptz, uuid, uuid, boolean, text), public.booking_owner_add(jsonb),
--     public.booking_feed_rotate(), public.booking_notify_email_confirm(text), public.booking_notify_email_start(text),
--     public.booking_health_answer(text), public.booking_dpa_accept(text),
--     public.booking_holiday_override_save(date, boolean, integer), public.booking_time_off_delete(uuid, integer),
--     public.booking_time_off_save(jsonb, integer), public.booking_overrides_save(date, jsonb, integer),
--     public.booking_hours_save(jsonb, integer), public.booking_services_save(jsonb, integer),
--     public.booking_places_save(jsonb, integer), public.booking_settings_save(jsonb, integer),
--     public.booking_revision_bump(uuid), public.booking_cancel_all_future(uuid, text),
--     public.booking_notifications_claim_ids(uuid[], integer), public.booking_notifications_claim(integer, integer, boolean),
--     public.booking_limit_take(text, text, uuid, integer, integer),
--     public.booking_link_resend(text, text, text), public.booking_email_correct(uuid, smallint, text, text, text),
--     public.booking_visitor_forget(uuid, smallint), public.booking_visitor_reschedule(uuid, smallint, timestamptz, uuid, uuid, text),
--     public.booking_visitor_cancel(uuid, smallint, text, uuid), public.booking_for_manage(uuid, smallint),
--     public.booking_token_version(uuid), public.booking_id_by_reference(text), public.booking_code(uuid, text, text),
--     public.booking_status(text, uuid), public.booking_create(jsonb), public.booking_availability(text, date, date, uuid),
--     public.booking_slot_allowed(text, uuid, timestamptz, uuid), public.booking_offer(text),
--     public.public_page_extras(text, integer), public.booking_forget(uuid[], text, timestamptz),
--     public.booking_flag_outside(uuid, timestamptz), public.booking_settings_lock(uuid), public.booking_owner_id(),
--     public.booking_mailed(uuid), public.booking_answer(public.bookings, uuid, jsonb),
--     public.booking_expire_due(uuid, timestamptz), public.booking_reminders(public.bookings, timestamptz),
--     public.booking_notify(public.bookings, text, text, timestamptz, uuid, integer, jsonb, timestamptz),
--     public.booking_snapshot(public.bookings, text, text), public.booking_slot_problems(uuid, uuid, timestamptz, timestamptz, uuid),
--     public.booking_time_problems(uuid, timestamptz, timestamptz), public.booking_visitor_answer(text[]),
--     public.booking_offer_for(uuid, jsonb, timestamptz), public.booking_hours_for(uuid, jsonb), public.booking_hidden(uuid),
--     public.booking_dpa_ok(text, timestamptz), public.booking_zone_offsets(text, timestamptz, integer),
--     public.booking_zone_offset(text, timestamptz), public.booking_holidays(text, date, date), public.booking_easter(integer),
--     public.booking_reference_new(), public.booking_code_new(), public.booking_code_hash(uuid, text),
--     public.booking_day_start(timestamptz), public.booking_limit(text), public.booking_clock();
--   drop table public.booking_heartbeat, public.booking_limits, public.booking_notifications, public.booking_events,
--     public.bookings, public.booking_holiday_overrides, public.booking_time_off, public.booking_day_overrides,
--     public.booking_hours, public.booking_service_options, public.booking_services, public.booking_places,
--     public.booking_settings, public.booking_dpa_versions;

-- ── What this migration builds on, and the counts of ADR §1 ────────────────────────────────
do $$
declare
  names integer;
  working integer;
  published integer;
begin
  if to_regprocedure('public.public_page(text)') is null or to_regprocedure('public.shown_page(jsonb, jsonb)') is null
    or to_regclass('public.site_releases') is null or to_regprocedure('public.legal_is_complete(jsonb)') is null then
    raise exception 'bookings needs 20261204100000_manual_publishing.sql first (public_page, shown_page, site_releases or legal_is_complete is missing)';
  end if;
  if to_regclass('public.event_feeds') is null or to_regprocedure('public.page_names_feed(jsonb, text, text)') is null then
    raise exception 'bookings needs 20261207100000_event_feeds.sql first (public_page_extras reads the feeds)';
  end if;
  select count(*) into names from public.profiles
    where username::text in ('termin', 'termine', 'appointments', 'booking', 'bookings');
  select count(*) into working from public.sites s,
    jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end) b
    where b ->> 'type' = 'project' and b ->> 'slug' in ('termin', 'termine');
  select count(*) into published from public.site_releases r,
    jsonb_array_elements(case when jsonb_typeof(r.page -> 'blocks') = 'array' then r.page -> 'blocks' else '[]'::jsonb end) b
    where b ->> 'type' = 'project' and b ->> 'slug' in ('termin', 'termine');
  raise notice 'bookings: % profiles hold a name reserved here; projects at termin or termine: % working, % published',
    names, working, published;
  if names > 0 then
    raise exception 'bookings: % profiles hold termin, termine, appointments, booking or bookings (owner decision 15 first)', names;
  end if;
end;
$$;

create extension if not exists btree_gist with schema extensions;

-- ── The AVV versions (§17's grace reads them) ───────────────────────────────────────────────
-- One row per AVV text, written by the migration that ships that text; this one writes the first.
create table public.booking_dpa_versions (
  version text primary key constraint version_format check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  published_at timestamptz not null
);
alter table public.booking_dpa_versions enable row level security;
create policy "signed-in people read the AVV versions" on public.booking_dpa_versions
  for select to authenticated using (true);
revoke all on public.booking_dpa_versions from anon, authenticated;
grant select on public.booking_dpa_versions to authenticated;
insert into public.booking_dpa_versions (version, published_at) values ('2026-12-20', '2026-12-20 00:00:00+00');

-- ── One row per account: the rules of its bookings, and the lock of every booking write ─────
create table public.booking_settings (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  enabled boolean not null default false,
  time_zone text not null default 'Europe/Berlin' constraint time_zone_length check (char_length(time_zone) between 1 and 64),
  holiday_region text constraint holiday_region_known check (holiday_region is null or holiday_region in (
    'DE-BW', 'DE-BY', 'DE-BE', 'DE-BB', 'DE-HB', 'DE-HH', 'DE-HE', 'DE-MV', 'DE-NI', 'DE-NW', 'DE-RP', 'DE-SL', 'DE-SN',
    'DE-ST', 'DE-SH', 'DE-TH')),
  min_notice_minutes integer not null default 120 constraint min_notice_range check (min_notice_minutes between 0 and 10080),
  max_days_ahead integer not null default 60 constraint max_days_range check (max_days_ahead between 1 and 365),
  slot_step_minutes integer constraint slot_step_known check (slot_step_minutes is null or slot_step_minutes in (5, 10, 15, 20, 30, 60)),
  daily_cap integer constraint daily_cap_range check (daily_cap is null or daily_cap between 1 and 50),
  approval text not null default 'auto' constraint approval_known check (approval in ('auto', 'manual')),
  cancel_until_minutes integer not null default 1440 constraint cancel_until_range check (cancel_until_minutes between 0 and 10080),
  reschedule_max smallint not null default 3 constraint reschedule_max_range check (reschedule_max between 0 and 5),
  reminder_minutes integer[] not null default '{1440}' constraint reminder_minutes_valid check (
    coalesce(array_ndims(reminder_minutes), 1) = 1 and cardinality(reminder_minutes) <= 2
    and array_position(reminder_minutes, null) is null
    and 30 <= all (reminder_minutes) and 10080 >= all (reminder_minutes)
    and (cardinality(reminder_minutes) < 2 or reminder_minutes[1] <> reminder_minutes[2])),
  phone_field text not null default 'off' constraint phone_field_known check (phone_field in ('off', 'optional', 'required')),
  note_field boolean not null default false,
  discreet_emails boolean not null default false,
  -- Used only once notify_email_verified_at is set; until then owner e-mails go to the account's address (EW21).
  notify_email extensions.citext constraint notify_email_format check (
    notify_email is null or (char_length(notify_email::text) <= 254 and notify_email::text ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')),
  notify_email_verified_at timestamptz,
  notify_code_hash text constraint notify_code_hash_format check (notify_code_hash is null or notify_code_hash ~ '^[0-9a-f]{64}$'),
  notify_code_tries smallint not null default 0 constraint notify_code_tries_range check (notify_code_tries between 0 and 5),
  notify_code_expires_at timestamptz,
  owner_locale text not null default 'de' constraint owner_locale_known check (owner_locale in ('de', 'en', 'ar')),
  -- Privacy by default (Art. 25(2) GDPR).
  reply_to_visible boolean not null default false,
  policy text not null default '' constraint policy_length check (char_length(policy) <= 500),
  payment_note text not null default '' constraint payment_note_length check (char_length(payment_note) <= 200),
  page_action boolean not null default true,
  hours_are_opening boolean not null default false,
  busy_stale text not null default 'open' constraint busy_stale_known check (busy_stale in ('open', 'closed')),
  retention_days integer not null default 90 constraint retention_days_known check (retention_days in (30, 90, 365)),
  dpa_version text references public.booking_dpa_versions (version),
  dpa_accepted_at timestamptz,
  health_answer text constraint health_answer_known check (health_answer is null or health_answer in ('no', 'yes')),
  health_answered_at timestamptz,
  feed_token_hash text unique constraint feed_token_hash_format check (feed_token_hash is null or feed_token_hash ~ '^[0-9a-f]{64}$'),
  feed_includes_names boolean not null default false,
  revision integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Places (at most 6 per account) ──────────────────────────────────────────────────────────
-- A studio's address and a visit's area are public and required; a video link is private (only in the confirmation)
-- and null means "Link schicke ich selbst"; a phone place has no detail.
create table public.booking_places (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null constraint kind_known check (kind in ('studio', 'visit', 'video', 'phone')),
  label text not null constraint label_length check (char_length(label) between 1 and 60),
  detail text constraint detail_rule check (
    (kind in ('studio', 'visit') and detail is not null and char_length(detail) between 1 and 200)
    or (kind = 'video' and (detail is null or (char_length(detail) <= 200 and detail ~ '^https://[^\s/@:]+(/\S*)?$')))
    or (kind = 'phone' and detail is null)),
  travel_before integer not null default 0 constraint travel_before_range check (travel_before between 0 and 240),
  travel_after integer not null default 0 constraint travel_after_range check (travel_after between 0 and 240),
  -- Null: the service's, then the settings'. A visit place is created with 'manual' (booking_places_save).
  approval text constraint approval_known check (approval is null or approval in ('auto', 'manual')),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint travel_only_for_visits check (kind = 'visit' or (travel_before = 0 and travel_after = 0)),
  constraint booking_places_owner unique (id, profile_id)
);
create index booking_places_profile on public.booking_places (profile_id, position);

-- ── Services (at most 20 per account) and their options (1–8 each) ──────────────────────────
create table public.booking_services (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  title text not null constraint title_length check (char_length(title) between 1 and 80),
  description text not null default '' constraint description_length check (char_length(description) <= 300),
  -- CURRENCIES of packages/blocks/src/rules.ts.
  currency text not null default 'EUR' constraint currency_known check (currency in ('EUR', 'USD', 'GBP', 'CHF')),
  buffer_before integer not null default 0 constraint buffer_before_range check (buffer_before between 0 and 240),
  buffer_after integer not null default 0 constraint buffer_after_range check (buffer_after between 0 and 240),
  min_notice_minutes integer constraint min_notice_range check (min_notice_minutes is null or min_notice_minutes between 0 and 10080),
  max_days_ahead integer constraint max_days_range check (max_days_ahead is null or max_days_ahead between 1 and 365),
  approval text constraint approval_known check (approval is null or approval in ('auto', 'manual')),
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booking_services_owner unique (id, profile_id)
);
create index booking_services_profile on public.booking_services (profile_id, position);

create table public.booking_service_options (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null,
  profile_id uuid not null,
  minutes integer not null constraint minutes_range check (minutes between 5 and 480),
  place_id uuid not null,
  price_mode text not null constraint price_mode_known check (price_mode in ('fixed', 'from', 'free', 'on_request')),
  price_cents integer constraint price_cents_rule check (
    (price_mode in ('fixed', 'from') and price_cents is not null and price_cents between 0 and 1000000)
    or (price_mode in ('free', 'on_request') and price_cents is null)),
  position integer not null default 0,
  constraint booking_service_options_service foreign key (service_id, profile_id)
    references public.booking_services (id, profile_id) on delete cascade,
  constraint booking_service_options_place foreign key (place_id, profile_id)
    references public.booking_places (id, profile_id) on delete cascade,
  constraint booking_service_options_once unique (service_id, minutes, place_id)
);
create index booking_service_options_profile on public.booking_service_options (profile_id);
create index booking_service_options_place on public.booking_service_options (place_id);

-- ── Hours: the weekly pattern (gaps are breaks) and other hours on single dates ─────────────
-- Minutes of the creator's local day; at most 6 ranges per day (the save functions merge touching ranges).
create table public.booking_hours (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  weekday smallint not null constraint weekday_range check (weekday between 1 and 7),
  start_minute integer not null constraint start_minute_range check (start_minute between 0 and 1439),
  end_minute integer not null constraint end_minute_range check (end_minute between 1 and 1440),
  constraint range_order check (start_minute < end_minute),
  primary key (profile_id, weekday, start_minute),
  constraint booking_hours_no_overlap exclude using gist (
    profile_id with =, weekday with =, int4range(start_minute, end_minute) with &&)
);

-- Any row for a date replaces that weekday's hours; a closed date is time off, not an override without rows.
create table public.booking_day_overrides (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  start_minute integer not null constraint start_minute_range check (start_minute between 0 and 1439),
  end_minute integer not null constraint end_minute_range check (end_minute between 1 and 1440),
  constraint range_order check (start_minute < end_minute),
  primary key (profile_id, day, start_minute),
  constraint booking_day_overrides_no_overlap exclude using gist (
    profile_id with =, day with =, int4range(start_minute, end_minute) with &&)
);

-- ── Time off: whole local dates (a daylight-saving change never shifts them) or an exact span ─
create table public.booking_time_off (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  days daterange,
  span tstzrange,
  label text constraint label_length check (label is null or char_length(label) <= 80),
  created_at timestamptz not null default now(),
  constraint one_kind check ((days is null) <> (span is null)),
  constraint days_bounded check (days is null or (not isempty(days) and not lower_inf(days) and not upper_inf(days))),
  constraint span_bounded check (span is null or (not isempty(span) and not lower_inf(span) and not upper_inf(span)))
);
create index booking_time_off_span on public.booking_time_off using gist (profile_id, span);
create index booking_time_off_days on public.booking_time_off (profile_id, lower(days));

-- Holidays are computed (booking_holidays), never stored: open = true opens a statewide one, false closes a partial one.
create table public.booking_holiday_overrides (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  open boolean not null,
  primary key (profile_id, day)
);

-- ── Bookings ────────────────────────────────────────────────────────────────────────────────
-- The service, option and place are copied at commit, so renaming or repricing never rewrites a booking. No IP hash:
-- the daily-salted hash lives only in booking_limits (purged daily). The manage token and code are derived from id
-- and token_version and never stored; raising token_version revokes every link of the booking.
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null constraint reference_format check (reference ~ '^LY-[0-9A-HJKMNP-TV-Z]{6}$'),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  service_id uuid references public.booking_services (id) on delete set null,
  option_id uuid references public.booking_service_options (id) on delete set null,
  service_title text not null constraint service_title_length check (char_length(service_title) between 1 and 80),
  minutes integer not null constraint minutes_range check (minutes between 5 and 480),
  price_mode text not null constraint price_mode_known check (price_mode in ('fixed', 'from', 'free', 'on_request')),
  price_cents integer constraint price_cents_range check (price_cents is null or price_cents between 0 and 1000000),
  currency text not null constraint currency_known check (currency in ('EUR', 'USD', 'GBP', 'CHF')),
  place_kind text not null constraint place_kind_known check (place_kind in ('studio', 'visit', 'video', 'phone')),
  place_label text not null constraint place_label_length check (char_length(place_label) between 1 and 60),
  place_detail text constraint place_detail_length check (place_detail is null or char_length(place_detail) <= 200),
  buffer_before integer not null default 0 constraint buffer_before_range check (buffer_before between 0 and 240),
  buffer_after integer not null default 0 constraint buffer_after_range check (buffer_after between 0 and 240),
  travel_before integer not null default 0 constraint travel_before_range check (travel_before between 0 and 240),
  travel_after integer not null default 0 constraint travel_after_range check (travel_after between 0 and 240),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  slot tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  status text not null constraint status_known check (status in ('pending_code', 'requested', 'confirmed',
    'cancelled_visitor', 'cancelled_owner', 'declined', 'expired', 'completed', 'no_show')),
  source text not null constraint source_known check (source in ('visitor', 'owner')),
  visitor_name text constraint visitor_name_length check (visitor_name is null or char_length(visitor_name) between 1 and 80),
  visitor_email extensions.citext constraint visitor_email_format check (visitor_email is null or (
    char_length(visitor_email::text) <= 254 and visitor_email::text ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')),
  visitor_phone text constraint visitor_phone_length check (visitor_phone is null or char_length(visitor_phone) between 1 and 32),
  visitor_address text constraint visitor_address_rule check (
    visitor_address is null or (place_kind = 'visit' and char_length(visitor_address) between 1 and 200)),
  visitor_note text constraint visitor_note_length check (visitor_note is null or char_length(visitor_note) <= 500),
  visitor_locale text not null default 'de' constraint visitor_locale_known check (visitor_locale in ('de', 'en', 'ar')),
  visitor_time_zone text constraint visitor_time_zone_length check (visitor_time_zone is null or char_length(visitor_time_zone) <= 64),
  -- HMAC of the normalised address under the account's subkey (computed by the route; purged with the personal fields).
  email_hmac text constraint email_hmac_format check (email_hmac is null or email_hmac ~ '^[0-9a-f]{64}$'),
  token_version smallint not null default 1 constraint token_version_positive check (token_version >= 1),
  -- The 6-digit code of a pending_code hold (never the 10-character manage code, which is never stored).
  hold_code_hash text constraint hold_code_hash_format check (hold_code_hash is null or hold_code_hash ~ '^[0-9a-f]{64}$'),
  hold_code_tries smallint not null default 0 constraint hold_code_tries_range check (hold_code_tries between 0 and 5),
  hold_code_sends smallint not null default 0 constraint hold_code_sends_range check (hold_code_sends between 0 and 4),
  extensions smallint not null default 0 constraint extensions_range check (extensions between 0 and 1),
  expires_at timestamptz,
  email_corrected boolean not null default false,
  -- The iCalendar SEQUENCE: +1 on every move or cancel, the owner's and the visitor's.
  sequence integer not null default 0 constraint sequence_positive check (sequence >= 0),
  -- The visitor's moves only (against reschedule_max); the owner's moves never use it up.
  reschedules smallint not null default 0 constraint reschedules_range check (reschedules between 0 and 5),
  idempotency_key uuid not null,
  request_hash text not null constraint request_hash_format check (request_hash ~ '^[0-9a-f]{64}$'),
  cancel_reason text constraint cancel_reason_length check (cancel_reason is null or char_length(cancel_reason) <= 300),
  -- Outside the hours (an owner entry with override, or after a later change of hours or zone).
  flagged boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  constraint ends_after_start check (ends_at > starts_at),
  constraint bookings_reference_key unique (reference),
  constraint bookings_idempotency unique (profile_id, idempotency_key)
);
-- No double booking, guaranteed by Postgres: live bookings of one account never overlap (buffers are checked under
-- the settings lock by booking_slot_problems).
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (profile_id with =, slot with &&)
  where (status in ('pending_code', 'requested', 'confirmed'));
create index bookings_profile_start on public.bookings (profile_id, starts_at);
create index bookings_status_expiry on public.bookings (status, expires_at) where expires_at is not null;
create index bookings_profile_email on public.bookings (profile_id, email_hmac);

-- ── The status history (no personal data) ───────────────────────────────────────────────────
create table public.booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  profile_id uuid not null,
  at timestamptz not null default clock_timestamp(),
  actor text not null constraint actor_known check (actor in ('owner', 'visitor', 'system', 'team')),
  action text not null constraint action_known check (action in ('created', 'code_confirmed', 'accepted', 'declined',
    'expired', 'moved', 'cancelled', 'no_show', 'completed', 'email_corrected', 'forgotten', 'resent')),
  old_starts_at timestamptz,
  new_starts_at timestamptz,
  idempotency_key uuid,
  request_hash text constraint request_hash_format check (request_hash is null or request_hash ~ '^[0-9a-f]{64}$'),
  constraint booking_events_once unique (booking_id, idempotency_key)
);
create index booking_events_booking on public.booking_events (booking_id, at);
create index booking_events_profile on public.booking_events (profile_id, at);

-- ── The outbox ──────────────────────────────────────────────────────────────────────────────
-- (booking_id, kind, recipient, sequence, nth) is unique: two reminders differ in nth, each code send has its own nth,
-- and a write that would repeat a key resets the row (booking_notify). Rows without a booking never collide on it
-- (nulls are distinct); their dedupe_key makes a repeated send of the same admitting limit row a no-op.
-- profile_id has no foreign key, so a row outlives the account (the deletion trigger's cancellations).
create table public.booking_notifications (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete set null,
  profile_id uuid not null,
  kind text not null constraint kind_known check (kind in ('confirmation', 'request_received', 'code', 'updated',
    'cancelled', 'declined', 'reminder', 'link_resend', 'owner_new', 'owner_request', 'owner_changed', 'owner_cancelled',
    'notify_email_code', 'calendar_stale')),
  recipient text not null constraint recipient_known check (recipient in ('visitor', 'owner')),
  sequence integer not null default 0,
  nth smallint not null default 0 constraint nth_range check (nth between 0 and 99),
  dedupe_key text constraint dedupe_key_unique unique constraint dedupe_key_length check (
    dedupe_key is null or char_length(dedupe_key) <= 200),
  due_at timestamptz not null,
  expires_at timestamptz not null,
  state text not null default 'queued' constraint state_known check (state in ('queued', 'sent', 'failed', 'expired', 'superseded')),
  delivery text constraint delivery_known check (delivery is null or delivery in ('accepted', 'delivered', 'undeliverable')),
  provider_id text constraint provider_id_length check (provider_id is null or char_length(provider_id) <= 200),
  attempts smallint not null default 0 constraint attempts_range check (attempts between 0 and 20),
  -- A code, never an address.
  last_error text constraint last_error_format check (last_error is null or last_error ~ '^[a-z0-9_]{1,40}$'),
  permanent boolean not null default false,
  claim uuid,
  claimed_until timestamptz,
  -- What the mail needs if the booking or the account is gone; emptied to {} once the row is no longer queued.
  snapshot jsonb not null default '{}'::jsonb constraint snapshot_object check (jsonb_typeof(snapshot) = 'object'),
  sent_at timestamptz,
  -- When the row left 'queued' (sent, failed, expired or superseded): rows without a booking go 7 days later.
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  constraint dedupe_only_without_booking check (dedupe_key is null or booking_id is null),
  constraint bookingless_kinds check (kind not in ('link_resend', 'notify_email_code', 'calendar_stale')
    or (booking_id is null and dedupe_key is not null)),
  constraint booking_notifications_once unique (booking_id, kind, recipient, sequence, nth)
);
create index booking_notifications_due on public.booking_notifications (due_at) where state = 'queued';
create index booking_notifications_booking on public.booking_notifications (booking_id);
create index booking_notifications_profile on public.booking_notifications (profile_id, created_at);

-- ── Service only: the limits' counters (purged daily) and the jobs' heartbeat ───────────────
-- key: the daily-salted IP key, an address HMAC, an account id or a reference with an IP key, by scope. booking_id
-- ties a counted booking to the IP key that made it for that day only (open holds per IP key and account).
create table public.booking_limits (
  id bigint generated always as identity primary key,
  key text not null constraint key_length check (char_length(key) between 1 and 200),
  profile_id uuid,
  booking_id uuid references public.bookings (id) on delete cascade,
  scope text not null constraint scope_known check (scope in ('booking_ip', 'booking_email', 'owner_email',
    'link_resend', 'link_resend_ip', 'notify_code', 'manage_code')),
  at timestamptz not null default now()
);
create index booking_limits_key on public.booking_limits (scope, key, at);
create index booking_limits_profile on public.booking_limits (scope, profile_id, at);

create table public.booking_heartbeat (
  job text primary key constraint job_format check (job ~ '^[a-z][a-z-]{0,39}$'),
  last_run_at timestamptz,
  last_ok_at timestamptz
);

-- ── Row level security: owners read their own rows; nobody writes from a client ─────────────
alter table public.booking_settings enable row level security;
alter table public.booking_places enable row level security;
alter table public.booking_services enable row level security;
alter table public.booking_service_options enable row level security;
alter table public.booking_hours enable row level security;
alter table public.booking_day_overrides enable row level security;
alter table public.booking_time_off enable row level security;
alter table public.booking_holiday_overrides enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_events enable row level security;
alter table public.booking_notifications enable row level security;
alter table public.booking_limits enable row level security;
alter table public.booking_heartbeat enable row level security;

create policy "owners read their booking settings" on public.booking_settings
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking places" on public.booking_places
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking services" on public.booking_services
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking options" on public.booking_service_options
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking hours" on public.booking_hours
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking day overrides" on public.booking_day_overrides
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking time off" on public.booking_time_off
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking holiday overrides" on public.booking_holiday_overrides
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their bookings" on public.bookings
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "owners read their booking events" on public.booking_events
  for select to authenticated using (profile_id = (select auth.uid()));

revoke all on public.booking_settings, public.booking_places, public.booking_services, public.booking_service_options,
  public.booking_hours, public.booking_day_overrides, public.booking_time_off, public.booking_holiday_overrides,
  public.bookings, public.booking_events, public.booking_notifications, public.booking_limits, public.booking_heartbeat
  from anon, authenticated;
-- Never the code hashes (a 6-digit code's hash is guessed in milliseconds) or the feed token's hash.
grant select (profile_id, enabled, time_zone, holiday_region, min_notice_minutes, max_days_ahead, slot_step_minutes,
    daily_cap, approval, cancel_until_minutes, reschedule_max, reminder_minutes, phone_field, note_field, discreet_emails,
    notify_email, notify_email_verified_at, owner_locale, reply_to_visible, policy, payment_note, page_action,
    hours_are_opening, busy_stale, retention_days, dpa_version, dpa_accepted_at, health_answer, health_answered_at,
    feed_includes_names, revision, created_at, updated_at)
  on public.booking_settings to authenticated;
grant select on public.booking_places, public.booking_services, public.booking_service_options, public.booking_hours,
  public.booking_day_overrides, public.booking_time_off, public.booking_holiday_overrides, public.booking_events
  to authenticated;
grant select (id, reference, profile_id, service_id, option_id, service_title, minutes, price_mode, price_cents, currency,
    place_kind, place_label, place_detail, buffer_before, buffer_after, travel_before, travel_after, starts_at, ends_at,
    slot, status, source, visitor_name, visitor_email, visitor_phone, visitor_address, visitor_note, visitor_locale,
    visitor_time_zone, email_hmac, token_version, extensions, expires_at, email_corrected, sequence, reschedules,
    idempotency_key, request_hash, cancel_reason, flagged, created_at, updated_at, confirmed_at, cancelled_at)
  on public.bookings to authenticated;
-- Nor the identity sequences behind booking_events and booking_limits (Supabase's default privileges grant every new
-- sequence to the client roles; billing.sql revokes order_number_seq the same way).
revoke all on sequence public.booking_events_id_seq, public.booking_limits_id_seq from anon, authenticated;

-- ── Helpers: the clock, the numbers, codes and references ───────────────────────────────────
/**
 * The time every booking write and job judges by, read after its lock (ADR §5 step 2): clock_timestamp(), never now(),
 * so a request that queued behind another is never judged on an earlier time. pgTAP replaces this function inside its
 * rolled-back transaction to fix the clock.
 */
create function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select pg_catalog.clock_timestamp();
$$;

/**
 * Every number of the bookings in SQL (ADR §5, §10, §12, §17). apps/web/src/features/bookings/limits.ts holds the
 * same values; limits.test.ts reads this case map in the newest migration that defines booking_limit.
 */
create function public.booking_limit(limit_name text) returns integer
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

/** The start of the Berlin day that holds `moment` (the limits count per Berlin day, as the IP salt changes). */
create function public.booking_day_start(moment timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select pg_catalog.date_trunc('day', moment at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
$$;

/** SHA-256 over `<id>:<code>`: how a hold code (and the notification-address code, with the account id) is stored. */
create function public.booking_code_hash(owner_id uuid, code text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(owner_id::text || ':' || code, 'sha256'), 'hex');
$$;

/** A new 6-digit code from 32 random bits. */
create function public.booking_code_new() returns text
language sql volatile set search_path = '' as $$
  select lpad((((get_byte(r.b, 0)::bigint << 24) | (get_byte(r.b, 1)::bigint << 16) | (get_byte(r.b, 2)::bigint << 8)
    | get_byte(r.b, 3)::bigint) % 1000000)::text, 6, '0')
  from (select extensions.gen_random_bytes(4) as b) r;
$$;

/** A new reference: LY- and 6 characters of Crockford base32 (30 random bits). booking_create retries a collision. */
create function public.booking_reference_new() returns text
language sql volatile set search_path = '' as $$
  select 'LY-' || string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (get_byte(r.b, i) % 32) + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(6) as b) r cross join generate_series(0, 5) as i;
$$;

revoke execute on function public.booking_clock(), public.booking_limit(text), public.booking_day_start(timestamptz),
  public.booking_code_hash(uuid, text), public.booking_code_new(), public.booking_reference_new()
  from public, anon, authenticated;

-- ── Holidays (computed, never inserted) and zone offsets (ADR §6) ───────────────────────────
/** Easter Sunday of a Gregorian year (the anonymous computus of Meeus, Jones and Butcher). */
create function public.booking_easter(easter_year integer) returns date
language plpgsql immutable set search_path = '' as $$
declare
  a integer := easter_year % 19;
  b integer := easter_year / 100;
  c integer := easter_year % 100;
  d integer;
  e integer;
  f integer;
  g integer;
  h integer;
  i integer;
  k integer;
  l integer;
  m integer;
begin
  d := b / 4;
  e := b % 4;
  f := (b + 8) / 25;
  g := (b - f + 1) / 3;
  h := (19 * a + b - d - g + 15) % 30;
  i := c / 4;
  k := c % 4;
  l := (32 + 2 * e + 2 * i - h - k) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  return make_date(easter_year, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
end;
$$;

/**
 * The public holidays of one German state (DE-xx) between two dates, any year: fixed dates and the Easter computus.
 * `partial` marks holidays kept only in parts of a state (Fronleichnam in parts of Saxony and Thuringia, Mariä
 * Himmelfahrt in Bavaria's Catholic-majority municipalities, Augsburg's Hohes Friedensfest): those are open unless the
 * creator closes them. Statewide ones are closed unless opened (booking_holiday_overrides). Names are keys the
 * interface translates. Any other region (or null) has none in wave 1. Mirrored by features/bookings/holidays.ts
 * (plan B3), whose 2026–2035 fixture pgTAP compares.
 */
create function public.booking_holidays(region text, from_day date, to_day date)
returns table (day date, name text, partial boolean)
language sql immutable set search_path = '' as $$
  with years as (
    select y, public.booking_easter(y) as easter
    from generate_series(extract(year from from_day)::integer, extract(year from to_day)::integer) as y
  ),
  candidates (day, name, partial, regions, since) as (
    select make_date(y, 1, 1), 'neujahr', false, null::text[], null::integer from years
    union all select make_date(y, 1, 6), 'heilige_drei_koenige', false, array['DE-BW', 'DE-BY', 'DE-ST'], null from years
    union all select make_date(y, 3, 8), 'frauentag', false, array['DE-BE'], 2019 from years
    union all select make_date(y, 3, 8), 'frauentag', false, array['DE-MV'], 2023 from years
    union all select easter - 2, 'karfreitag', false, null, null from years
    union all select easter, 'ostersonntag', false, array['DE-BB'], null from years
    union all select easter + 1, 'ostermontag', false, null, null from years
    union all select make_date(y, 5, 1), 'tag_der_arbeit', false, null, null from years
    union all select make_date(y, 5, 8), 'tag_der_befreiung', false, array['DE-BE'], null from years where y in (2020, 2025)
    union all select easter + 39, 'christi_himmelfahrt', false, null, null from years
    union all select easter + 49, 'pfingstsonntag', false, array['DE-BB'], null from years
    union all select easter + 50, 'pfingstmontag', false, null, null from years
    union all select easter + 60, 'fronleichnam', false, array['DE-BW', 'DE-BY', 'DE-HE', 'DE-NW', 'DE-RP', 'DE-SL'], null from years
    union all select easter + 60, 'fronleichnam', true, array['DE-SN', 'DE-TH'], null from years
    union all select make_date(y, 8, 8), 'augsburger_friedensfest', true, array['DE-BY'], null from years
    union all select make_date(y, 8, 15), 'mariae_himmelfahrt', false, array['DE-SL'], null from years
    union all select make_date(y, 8, 15), 'mariae_himmelfahrt', true, array['DE-BY'], null from years
    union all select make_date(y, 9, 20), 'weltkindertag', false, array['DE-TH'], 2019 from years
    union all select make_date(y, 10, 3), 'tag_der_deutschen_einheit', false, null, 1990 from years
    union all select make_date(y, 10, 31), 'reformationstag', false, array['DE-BB', 'DE-MV', 'DE-SN', 'DE-ST', 'DE-TH'], null from years
    union all select make_date(y, 10, 31), 'reformationstag', false, array['DE-HB', 'DE-HH', 'DE-NI', 'DE-SH'], 2018 from years
    union all select make_date(y, 10, 31), 'reformationstag', false,
      array['DE-BW', 'DE-BY', 'DE-BE', 'DE-HE', 'DE-NW', 'DE-RP', 'DE-SL'], null from years where y = 2017
    union all select make_date(y, 11, 1), 'allerheiligen', false, array['DE-BW', 'DE-BY', 'DE-NW', 'DE-RP', 'DE-SL'], null from years
    -- Buß- und Bettag: the Wednesday before 23 November.
    union all select make_date(y, 11, 22) - ((extract(isodow from make_date(y, 11, 22))::integer - 3 + 7) % 7),
      'buss_und_bettag', false, array['DE-SN'], null from years
    union all select make_date(y, 12, 25), 'erster_weihnachtstag', false, null, null from years
    union all select make_date(y, 12, 26), 'zweiter_weihnachtstag', false, null, null from years
  )
  select c.day, c.name, c.partial
  from candidates c
  where region in ('DE-BW', 'DE-BY', 'DE-BE', 'DE-BB', 'DE-HB', 'DE-HH', 'DE-HE', 'DE-MV', 'DE-NI', 'DE-NW', 'DE-RP',
      'DE-SL', 'DE-SN', 'DE-ST', 'DE-SH', 'DE-TH')
    and (c.regions is null or region = any (c.regions))
    and (c.since is null or extract(year from c.day) >= c.since)
    and c.day between from_day and to_day
  order by c.day, c.name;
$$;

/** A zone's offset from UTC at one instant, in minutes. */
create function public.booking_zone_offset(zone text, moment timestamptz) returns integer
language sql stable set search_path = '' as $$
  select (extract(epoch from (moment at time zone zone) - (moment at time zone 'UTC')) / 60)::integer;
$$;

/**
 * A zone's offsets from `from_at` for `days` days: the first row is the offset at `from_at`, every further row the
 * first minute of a new offset. scripts/check-zone-parity.mjs (plan B3) compares it with Node's tzdata.
 */
create function public.booking_zone_offsets(zone text, from_at timestamptz, days integer)
returns table (valid_from timestamptz, offset_minutes integer)
language plpgsql stable set search_path = '' as $$
declare
  previous integer;
  probe_offset integer;
  probe timestamptz;
  total_hours integer;
begin
  if zone is null or from_at is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then
    raise exception 'linkyo:zone' using errcode = 'P0001';
  end if;
  if days is null or days < 1 or days > 800 then
    raise exception 'linkyo:range' using errcode = 'P0001';
  end if;
  previous := public.booking_zone_offset(zone, from_at);
  valid_from := from_at;
  offset_minutes := previous;
  return next;
  total_hours := days * 24;
  for step in 1 .. total_hours loop
    probe_offset := public.booking_zone_offset(zone, from_at + make_interval(hours => step));
    if probe_offset <> previous then
      -- The first minute of the new offset inside the last hour.
      probe := from_at + make_interval(hours => step - 1);
      loop
        probe := probe + interval '1 minute';
        exit when public.booking_zone_offset(zone, probe) = probe_offset;
      end loop;
      valid_from := probe;
      offset_minutes := probe_offset;
      return next;
      previous := probe_offset;
    end if;
  end loop;
end;
$$;

revoke execute on function public.booking_easter(integer), public.booking_holidays(text, date, date),
  public.booking_zone_offset(text, timestamptz), public.booking_zone_offsets(text, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.booking_holidays(text, date, date), public.booking_zone_offsets(text, timestamptz, integer)
  to service_role;

-- ── The gate: AVV, moderation, the offer and the hours (ADR §4, §17) ────────────────────────
/**
 * An accepted AVV still counts: it is the newest published version, or the one before it while the newest is younger
 * than 30 days (the grace, counted in hours so no daylight-saving change shifts it).
 */
create function public.booking_dpa_ok(accepted text, moment timestamptz) returns boolean
language sql stable set search_path = '' as $$
  with ordered as (
    select v.version, v.published_at, row_number() over (order by v.published_at desc, v.version desc) as n
    from public.booking_dpa_versions v
    where v.published_at <= moment
  )
  select coalesce(accepted is not null and (
    exists (select 1 from ordered o where o.n = 1 and o.version = accepted)
    or exists (
      select 1 from ordered o, ordered newest
      where o.n = 2 and o.version = accepted and newest.n = 1
        and moment < newest.published_at + make_interval(hours => 24 * public.booking_limit('dpa_grace_days')))), false);
$$;

/** The team hid the bookings (moderation target `profile.bookings`, ADR §15). */
create function public.booking_hidden(account uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.moderation_decisions d
    where d.profile_id = account and d.action = 'hide_block' and d.lifted_at is null and d.block_id = 'profile.bookings'
  );
$$;

/**
 * The weekly hours in the account's zone, without date overrides ({timeZone, days: [{weekday, ranges: [[start, end],
 * …]}]}): not personal and not live, so a booking block with `hours: true` shows them even while the offer is null for
 * a reason of the account's own. Null when `shown` (public_page()) is null, the bookings are hidden, or no hours exist.
 */
create function public.booking_hours_for(account uuid, shown jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when shown is null or jsonb_typeof(shown -> 'page') is distinct from 'object' or public.booking_hidden(account) then null
    else (
      select jsonb_build_object('timeZone', s.time_zone, 'days', d.days)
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

/**
 * The offer visitors may book from, or null. `shown` is public_page(handle) of the same account: null for an
 * unpublished, unconfirmed, un-onboarded, suspended or team-unpublished page. Null as well while the shown page is
 * paused, the bookings are hidden by the team, bookings are switched off, the live legal notice is incomplete, the
 * AVV acceptance does not count (booking_dpa_ok), the health question is not answered "no", or no active service has
 * an option. Never a video link (only whether the creator sends it); approval per option: place, then service, then
 * settings. Never granted: callers resolve the account and call public_page() themselves.
 */
create function public.booking_offer_for(account uuid, shown jsonb, moment timestamptz default null) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'displayName', shown #>> '{page,profile,displayName}',
    'avatar', shown #> '{page,profile,avatar}',
    'timeZone', s.time_zone,
    'rules', jsonb_build_object('minNoticeMinutes', s.min_notice_minutes, 'maxDaysAhead', s.max_days_ahead,
      'slotStepMinutes', s.slot_step_minutes, 'cancelUntilMinutes', s.cancel_until_minutes,
      'rescheduleMax', s.reschedule_max, 'policy', s.policy, 'paymentNote', s.payment_note),
    'fields', jsonb_build_object('phone', s.phone_field, 'note', s.note_field),
    'pageAction', s.page_action,
    'hoursAreOpening', s.hours_are_opening,
    'services', svc.list,
    'places', pl.list,
    'legal', jsonb_build_object('name', shown #>> '{legal,name}', 'address', shown #>> '{legal,address}',
      'email', shown #>> '{legal,email}'))
  from public.booking_settings s
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'description', v.description, 'currency', v.currency,
        'minNoticeMinutes', coalesce(v.min_notice_minutes, s.min_notice_minutes),
        'maxDaysAhead', coalesce(v.max_days_ahead, s.max_days_ahead), 'options', o.list)
      order by v.position, v.created_at, v.id) as list
    from public.booking_services v
    cross join lateral (
      select jsonb_agg(jsonb_build_object('id', so.id, 'minutes', so.minutes, 'placeId', so.place_id,
          'priceMode', so.price_mode, 'priceCents', so.price_cents,
          'approval', coalesce(p.approval, v.approval, s.approval))
        order by so.position, so.minutes, so.id) as list
      from public.booking_service_options so
      join public.booking_places p on p.id = so.place_id
      where so.service_id = v.id
    ) o
    where v.profile_id = s.profile_id and v.active and o.list is not null
  ) svc
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'label', p.label,
        'detail', case when p.kind = 'video' then null else p.detail end,
        'sendsLinkSelf', case when p.kind = 'video' then p.detail is null end,
        'travel', p.travel_before > 0 or p.travel_after > 0)
      order by p.position, p.created_at, p.id) as list
    from public.booking_places p
    where p.profile_id = s.profile_id
      and exists (
        select 1 from public.booking_service_options so join public.booking_services v on v.id = so.service_id
        where so.place_id = p.id and v.active)
  ) pl
  where s.profile_id = account
    and shown is not null and jsonb_typeof(shown -> 'page') = 'object'
    and coalesce(shown #> '{page,profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
    and not public.booking_hidden(account)
    and s.enabled
    and public.legal_is_complete(shown -> 'legal')
    and public.booking_dpa_ok(s.dpa_version, coalesce(moment, now()))
    and s.health_answer = 'no'
    and svc.list is not null;
$$;

revoke execute on function public.booking_dpa_ok(text, timestamptz), public.booking_hidden(uuid),
  public.booking_hours_for(uuid, jsonb), public.booking_offer_for(uuid, jsonb, timestamptz)
  from public, anon, authenticated;

/**
 * The creator page's one extra read (ADR §4): the account by username and public_page(handle) once; for a page that is
 * not public {feeds: null, offer: null, hours: null}; otherwise the tour dates exactly as public_event_feeds returns
 * them, the offer and the hours. Called by the page loader only while bookings are switched on.
 */
create function public.public_page_extras(handle text, stale_days integer default 14) returns jsonb
language sql stable security definer set search_path = '' as $$
  with shown as (select public.public_page(handle) as v),
  account as (select p.id from public.profiles p where p.username = lower(trim(handle))::extensions.citext)
  select case
    when shown.v is null or account.id is null then jsonb_build_object('feeds', null, 'offer', null, 'hours', null)
    else jsonb_build_object(
      'feeds', (
        select coalesce(jsonb_agg(jsonb_build_object('provider', f.provider, 'id', f.external_id, 'items', f.items,
            'total', f.upstream_total, 'syncedAt', f.synced_at) order by f.provider, f.external_id), '[]'::jsonb)
        from public.event_feeds f
        where f.profile_id = account.id
          and coalesce(shown.v #> '{page,profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
          and f.status <> 'gone'
          and f.synced_at > now() - make_interval(days => least(greatest(coalesce(stale_days, 14), 1), 14))
          and public.page_names_feed(shown.v -> 'page', f.provider, f.external_id)),
      'offer', public.booking_offer_for(account.id, shown.v),
      'hours', public.booking_hours_for(account.id, shown.v))
  end
  from shown left join account on true;
$$;
revoke execute on function public.public_page_extras(text, integer) from public;
grant execute on function public.public_page_extras(text, integer) to anon, authenticated, service_role;

/**
 * The booking flow's read: null when the page is not public (the route answers 404), else {offer, hours}; an offer of
 * null on a public page is the "Buchungen sind gerade nicht möglich" state (423 for the API).
 */
create function public.booking_offer(handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with shown as (select public.public_page(handle) as v),
  account as (select p.id from public.profiles p where p.username = lower(trim(handle))::extensions.citext)
  select case
    when shown.v is null or account.id is null then null
    else jsonb_build_object('offer', public.booking_offer_for(account.id, shown.v),
      'hours', public.booking_hours_for(account.id, shown.v))
  end
  from shown left join account on true;
$$;
revoke execute on function public.booking_offer(text) from public;
grant execute on function public.booking_offer(text) to anon, authenticated, service_role;

-- ── Is a time bookable? (ADR §5 step 7, §6) ─────────────────────────────────────────────────
/**
 * The calendar reasons a span of the account is closed: 'hours' (outside the date's ranges, or past midnight),
 * 'time_off', 'holiday'. The integer rule: the local date and start minute come from `from_at` in the account's zone,
 * the end minute is the start minute plus the elapsed minutes (never the end's wall clock, which would refuse valid
 * slots on the fall-back day), and a range of that date must hold both: range.start <= start and end <= range.end <=
 * 1440. An instant never lies in a spring-forward gap, so no gap check happens here. Independent of the session zone.
 */
create function public.booking_time_problems(account uuid, from_at timestamptz, to_at timestamptz) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  zone text;
  region text;
  local_start timestamp;
  first_day date;
  last_day date;
  slot_start integer;
  slot_end integer;
  problems text[] := '{}'::text[];
begin
  select s.time_zone, s.holiday_region into zone, region from public.booking_settings s where s.profile_id = account;
  if zone is null then
    return array['hours'];
  end if;
  local_start := from_at at time zone zone;
  first_day := local_start::date;
  last_day := ((to_at - interval '1 microsecond') at time zone zone)::date;
  slot_start := extract(hour from local_start)::integer * 60 + extract(minute from local_start)::integer;
  slot_end := slot_start + (extract(epoch from to_at - from_at) / 60)::integer;
  if slot_end > 1440 or not exists (
    select 1 from public.booking_day_overrides o
    where o.profile_id = account and o.day = first_day and o.start_minute <= slot_start and slot_end <= o.end_minute
    union all
    select 1 from public.booking_hours h
    where h.profile_id = account and h.weekday = extract(isodow from first_day)::smallint
      and h.start_minute <= slot_start and slot_end <= h.end_minute
      and not exists (select 1 from public.booking_day_overrides o2 where o2.profile_id = account and o2.day = first_day)
  ) then
    problems := problems || 'hours'::text;
  end if;
  if exists (
    select 1 from public.booking_time_off x
    where x.profile_id = account and (
      (x.days is not null and x.days && daterange(first_day, last_day, '[]'))
      or (x.span is not null and x.span && tstzrange(from_at, to_at, '[)')))
  ) then
    problems := problems || 'time_off'::text;
  end if;
  if region is not null and exists (
    select 1 from public.booking_holidays(region, first_day, last_day) hd
    left join public.booking_holiday_overrides ho on ho.profile_id = account and ho.day = hd.day
    where (not hd.partial and coalesce(ho.open, false) = false) or (hd.partial and ho.open = false)
  ) then
    problems := problems || 'holiday'::text;
  end if;
  return problems;
end;
$$;

/**
 * Every reason a start of an option is not bookable at `moment` (ADR §5 step 7): 'option' (no such option of the
 * account), 'notice', 'window', the calendar's ('hours', 'time_off', 'holiday'), 'cap' (the local day's cap) and
 * 'taken' (another live booking with the buffers and travel times: A and B are valid only when B.starts_at >=
 * A.ends_at + greatest(after(A), before(B)) or the same with A and B swapped). `except_booking` leaves a booking out,
 * so a move is never refused for overlapping its own old time. Busy spans of connected calendars join in slice 7.
 */
create function public.booking_slot_problems(account uuid, slot_option uuid, from_at timestamptz, moment timestamptz,
  except_booking uuid) returns text[]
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
  return problems;
end;
$$;

/** The one answer a visitor gets for a list of problems (ADR §5's map): hours, time off and holidays read 'closed'. */
create function public.booking_visitor_answer(problems text[]) returns text
language sql immutable set search_path = '' as $$
  select case
    when problems is null or cardinality(problems) = 0 then null
    when 'option' = any (problems) then 'option'
    when 'notice' = any (problems) then 'notice'
    when 'window' = any (problems) then 'window'
    when 'hours' = any (problems) or 'time_off' = any (problems) or 'holiday' = any (problems) then 'closed'
    when 'cap' = any (problems) then 'cap'
    when 'busy' = any (problems) then 'busy'
    else 'taken'
  end;
$$;

revoke execute on function public.booking_time_problems(uuid, timestamptz, timestamptz),
  public.booking_slot_problems(uuid, uuid, timestamptz, timestamptz, uuid), public.booking_visitor_answer(text[])
  from public, anon, authenticated;

-- ── The outbox's writers (ADR §3, §12) ──────────────────────────────────────────────────────
/**
 * What a mail needs if the booking or the account is gone: the booking as copied, the visitor's details and the
 * creator's name, zone, language, address for owner mail (notify_email only once verified, else the account's) and
 * legal contact. Read only by the server's sender; never by an owner (my_booking_notifications leaves it out).
 */
create function public.booking_snapshot(b public.bookings, mail_kind text, mail_to text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'kind', mail_kind,
    'recipient', mail_to,
    'booking', jsonb_build_object('id', b.id, 'reference', b.reference, 'status', b.status, 'sequence', b.sequence,
      'tokenVersion', b.token_version, 'startsAt', b.starts_at, 'endsAt', b.ends_at, 'minutes', b.minutes,
      'serviceTitle', b.service_title, 'priceMode', b.price_mode, 'priceCents', b.price_cents, 'currency', b.currency,
      'placeKind', b.place_kind, 'placeLabel', b.place_label, 'placeDetail', b.place_detail, 'expiresAt', b.expires_at,
      'source', b.source),
    'visitor', jsonb_build_object('name', b.visitor_name, 'email', b.visitor_email::text, 'phone', b.visitor_phone,
      'address', b.visitor_address, 'note', b.visitor_note, 'locale', b.visitor_locale, 'timeZone', b.visitor_time_zone),
    'owner', (
      select jsonb_build_object('username', p.username::text,
        'displayName', coalesce(r.page, si.page) #>> '{profile,displayName}',
        'email', case when s.notify_email_verified_at is not null then s.notify_email::text else u.email::text end,
        'locale', coalesce(s.owner_locale, p.locale), 'timeZone', s.time_zone, 'discreet', s.discreet_emails,
        'replyTo', case when s.reply_to_visible and s.notify_email_verified_at is not null then s.notify_email::text end,
        'policy', s.policy, 'paymentNote', s.payment_note, 'cancelUntilMinutes', s.cancel_until_minutes,
        'legal', case when public.legal_is_complete(si.legal) then jsonb_build_object('name', si.legal ->> 'name',
          'address', si.legal ->> 'address', 'email', si.legal ->> 'email') end)
      from public.profiles p
      left join public.booking_settings s on s.profile_id = p.id
      left join public.sites si on si.profile_id = p.id
      left join public.site_releases r on r.profile_id = p.id
      left join auth.users u on u.id = p.id
      where p.id = b.profile_id));
$$;

/**
 * Writes one outbox row of a booking, or resets the row with the same (booking, kind, recipient, sequence, nth) to
 * queued with attempts 0, a fresh snapshot and the given claim (the owner's resend and the visitor's correction never
 * insert a second row). Each kind's expiry (ADR §12): code with the hold; reminders 15 minutes before the start;
 * cancellations and declines at the end; every other kind at the start. A claim makes it a first send: leased for two
 * minutes to the caller, so the job never sends it as well.
 */
create function public.booking_notify(b public.bookings, mail_kind text, mail_to text, moment timestamptz, mail_claim uuid,
  mail_nth integer default 0, mail_extra jsonb default '{}'::jsonb, mail_due timestamptz default null) returns uuid
language plpgsql set search_path = '' as $$
declare
  row_id uuid;
  expiry timestamptz;
begin
  expiry := case
    when mail_kind = 'code' then b.expires_at
    when mail_kind = 'reminder' then b.starts_at - make_interval(mins => public.booking_limit('reminder_cutoff_minutes'))
    when mail_kind in ('cancelled', 'declined', 'owner_cancelled') then b.ends_at
    else b.starts_at
  end;
  insert into public.booking_notifications as n (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at,
      claim, claimed_until, snapshot, created_at)
    values (b.id, b.profile_id, mail_kind, mail_to, b.sequence, mail_nth::smallint, coalesce(mail_due, moment), expiry,
      mail_claim,
      case when mail_claim is not null then moment + make_interval(secs => public.booking_limit('first_send_lease_seconds')) end,
      public.booking_snapshot(b, mail_kind, mail_to) || coalesce(mail_extra, '{}'::jsonb), moment)
  on conflict on constraint booking_notifications_once do update set
    state = 'queued', attempts = 0, last_error = null, permanent = false, delivery = null, provider_id = null,
    sent_at = null, finished_at = null, due_at = excluded.due_at, expires_at = excluded.expires_at,
    claim = excluded.claim, claimed_until = excluded.claimed_until, snapshot = excluded.snapshot
  returning n.id into row_id;
  return row_id;
end;
$$;

/**
 * Rewrites a booking's reminders: queued reminders of an earlier sequence are superseded; a confirmed booking whose
 * visitor has had a first e-mail gets one row per reminder_minutes value (nth 0 or 1) whose due time is at least 5
 * minutes ahead; any other booking keeps none (an owner entry added over the e-mail cap gets no mail at all).
 */
create function public.booking_reminders(b public.bookings, moment timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  lead_minutes integer;
  slot_index integer := 0;
  wanted boolean := b.status = 'confirmed' and b.visitor_email is not null and public.booking_mailed(b.id);
begin
  update public.booking_notifications n
    set state = 'superseded', last_error = 'moved', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.kind = 'reminder' and n.state = 'queued' and (n.sequence <> b.sequence or not wanted);
  if not wanted then
    return;
  end if;
  foreach lead_minutes in array coalesce(
    (select s.reminder_minutes from public.booking_settings s where s.profile_id = b.profile_id), '{}'::integer[])
  loop
    if b.starts_at - make_interval(mins => lead_minutes)
        >= moment + make_interval(mins => public.booking_limit('reminder_lead_minutes')) then
      perform public.booking_notify(b, 'reminder', 'visitor', moment, null, slot_index,
        jsonb_build_object('reminderMinutes', lead_minutes), b.starts_at - make_interval(mins => lead_minutes));
    end if;
    slot_index := slot_index + 1;
  end loop;
end;
$$;

/**
 * Ends the account's (or, with null, every account's) lapsed holds and requests (ADR §5 step 4, §12's tick), taking
 * each row `for update skip locked`, so the tick and a write of the account never both act on one row: a hold past
 * its expiry becomes 'expired'; a request past its expiry becomes 'declined' and its visitor gets the declined e-mail
 * (unclaimed, for the job). Answers how many rows changed.
 */
create function public.booking_expire_due(account uuid, moment timestamptz) returns integer
language plpgsql set search_path = '' as $$
declare
  b public.bookings;
  changed integer := 0;
begin
  for b in
    select * from public.bookings x
    where (account is null or x.profile_id = account) and x.status in ('pending_code', 'requested') and x.expires_at < moment
    order by x.expires_at
    for update skip locked
  loop
    if b.status = 'pending_code' then
      update public.bookings x set status = 'expired', updated_at = moment where x.id = b.id returning * into b;
      insert into public.booking_events (booking_id, profile_id, at, actor, action)
        values (b.id, b.profile_id, moment, 'system', 'expired');
      update public.booking_notifications n
        set state = 'superseded', last_error = 'lapsed', snapshot = '{}'::jsonb, finished_at = moment
        where n.booking_id = b.id and n.state = 'queued';
    else
      update public.bookings x set status = 'declined', updated_at = moment where x.id = b.id returning * into b;
      insert into public.booking_events (booking_id, profile_id, at, actor, action)
        values (b.id, b.profile_id, moment, 'system', 'declined');
      update public.booking_notifications n
        set state = 'superseded', last_error = 'lapsed', snapshot = '{}'::jsonb, finished_at = moment
        where n.booking_id = b.id and n.state = 'queued';
      if b.visitor_email is not null then
        perform public.booking_notify(b, 'declined', 'visitor', moment, null, 0, jsonb_build_object('reason', 'lapsed'));
      end if;
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

/** The answer of every visitor write: the booking's state and, for a first send, the claim and its rows. */
create function public.booking_answer(b public.bookings, mail_claim uuid, notes jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'reference', b.reference, 'status', b.status, 'token_version', b.token_version,
    'starts_at', b.starts_at, 'ends_at', b.ends_at, 'expires_at', b.expires_at, 'sequence', b.sequence,
    'claim', case when coalesce(jsonb_array_length(notes), 0) > 0 then mail_claim end,
    'notifications', coalesce(notes, '[]'::jsonb));
$$;

/** Whether the visitor has had a first e-mail of this booking (an owner entry over the e-mail cap has not). */
create function public.booking_mailed(booking uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.booking_notifications n
    where n.booking_id = booking and n.recipient = 'visitor' and n.kind in ('confirmation', 'request_received', 'code')
  );
$$;

/** The signed-in, active account, or 'linkyo:forbidden'. */
create function public.booking_owner_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not public.is_active(me) then
    raise exception 'linkyo:forbidden' using errcode = 'P0001';
  end if;
  return me;
end;
$$;

/**
 * The account's settings row, created on first use (owner_locale from the profile; discreet e-mails for the lawyer and
 * business kinds, ADR §11) and locked: the lock that serialises every booking write of one account. Callers declare
 * `set lock_timeout = '3s'`.
 */
create function public.booking_settings_lock(account uuid) returns public.booking_settings
language plpgsql set search_path = '' as $$
declare
  s public.booking_settings;
begin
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
 * After a change of hours, overrides, time off, holidays or zone: future live bookings outside the calendar get
 * flagged ("Außerhalb deiner Zeiten"), the others lose the flag. Nothing is moved or cancelled.
 */
create function public.booking_flag_outside(account uuid, moment timestamptz) returns void
language sql set search_path = '' as $$
  update public.bookings b
    set flagged = cardinality(public.booking_time_problems(account, b.starts_at, b.ends_at)) > 0
    where b.profile_id = account and b.status in ('pending_code', 'requested', 'confirmed') and b.ends_at > moment
      and b.flagged is distinct from (cardinality(public.booking_time_problems(account, b.starts_at, b.ends_at)) > 0);
$$;

/**
 * Forgets the visitor of these bookings (ADR §9 "Meine Angaben löschen", §17's erasure): name, e-mail, phone,
 * address, note, cancel_reason, HMAC and zone set to null; every outbox snapshot of them emptied and their queued rows
 * superseded (nothing about a forgotten visitor leaves any more); a 'forgotten' event each; the manage links revoked
 * (token_version + 1).
 */
create function public.booking_forget(ids uuid[], actor text, moment timestamptz) returns integer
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
      visitor_note = null, cancel_reason = null, email_hmac = null, visitor_time_zone = null,
      token_version = b.token_version + 1, updated_at = moment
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

revoke execute on function public.booking_snapshot(public.bookings, text, text),
  public.booking_notify(public.bookings, text, text, timestamptz, uuid, integer, jsonb, timestamptz),
  public.booking_reminders(public.bookings, timestamptz), public.booking_expire_due(uuid, timestamptz),
  public.booking_answer(public.bookings, uuid, jsonb), public.booking_mailed(uuid), public.booking_owner_id(),
  public.booking_settings_lock(uuid), public.booking_flag_outside(uuid, timestamptz),
  public.booking_forget(uuid[], text, timestamptz)
  from public, anon, authenticated;

-- ── For the server: the engine's read and the stale-time check (ADR §4, §8) ─────────────────
/**
 * Everything the slot engine (features/bookings/slots.ts, plan B3) needs for the account's local dates `from_day` to
 * `to_day` (at most 31): hours, overrides, time off, holidays with the account's overrides, live bookings with their
 * buffers and travel times (minus `except_booking`), busy spans (slice 7) and the live bookings per local day. Null
 * while the account has no offer.
 */
create function public.booking_availability(handle text, from_day date, to_day date, except_booking uuid default null)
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

/** Re-checks a time read from an address (a stale `?start=`, ADR §8) without writing: true while it is bookable. */
create function public.booking_slot_allowed(handle text, slot_option uuid, slot_start timestamptz,
  except_booking uuid default null) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  account uuid;
begin
  select p.id into account from public.profiles p where p.username = lower(trim(handle))::extensions.citext;
  if account is null or public.booking_offer_for(account, public.public_page(handle)) is null then
    return false;
  end if;
  return cardinality(public.booking_slot_problems(account, slot_option, slot_start, public.booking_clock(), except_booking)) = 0;
end;
$$;

-- ── For the server: a visitor books (ADR §5) ───────────────────────────────────────────────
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
 * note, locale, time_zone, email_hmac and global_hmac (64 hex, computed by the route), ip_key, escalate,
 * idempotency_key and request_hash (SHA-256 of the normalised request).
 */
create function public.booking_create(input jsonb) returns jsonb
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
  -- 1. The lock of every booking write of this account, then 2. the clock.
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
  select z.name into in_zone from pg_catalog.pg_timezone_names z where z.name = input ->> 'time_zone';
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
          visitor_note, visitor_locale, visitor_time_zone, email_hmac, hold_code_hash, hold_code_sends, expires_at,
          idempotency_key, request_hash, confirmed_at, created_at, updated_at)
        values (new_id, public.booking_reference_new(), account, o.service_id, o.id, o.title, o.minutes, o.price_mode,
          o.price_cents, o.currency, o.kind, o.label, o.detail, o.buffer_before, o.buffer_after, o.travel_before,
          o.travel_after, start_at, start_at + make_interval(mins => o.minutes), new_status, 'visitor', in_name, in_email,
          in_phone, in_address, in_note, in_locale, in_zone, address_hmac,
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
 * The flow's status poll (POST, the key in the body): {status, mail} for the booking of this account with this
 * idempotency key; mail is 'queued', 'accepted' or 'failed' for the visitor's newest first-send row. Never an address,
 * a provider id or a receipt.
 */
create function public.booking_status(handle text, request_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', b.status, 'mail', (
      select case
        when n.state = 'sent' and n.delivery is distinct from 'undeliverable' then 'accepted'
        when n.state in ('failed', 'expired') or n.delivery = 'undeliverable' then 'failed'
        else 'queued' end
      from public.booking_notifications n
      where n.booking_id = b.id and n.recipient = 'visitor' and n.kind in ('confirmation', 'request_received', 'code')
      order by n.created_at desc, n.nth desc
      limit 1))
  from public.bookings b
  join public.profiles p on p.id = b.profile_id
  where p.username = lower(trim(handle))::extensions.citext and b.idempotency_key = request_key;
$$;

/**
 * The code screen of a pending_code hold (ADR §5, §8, §10): 'confirm' with the 6 digits the visitor typed (5 tries in
 * total, kept across sends; the hold then moves on by the option's approval at this moment: auto → confirmed, manual →
 * requested expiring at least(t + 24 h, starts_at − 30 min), or expired with answer 'notice' when that is under 15
 * minutes away), 'resend' (a new code; 1 send + 3 resends), 'extend' ("Mehr Zeit", once, +10 minutes) and 'release'
 * ("Andere E-Mail-Adresse": the hold ends). A booking no longer on hold answers its state.
 */
create function public.booking_code(hold_id uuid, code_action text, code text default null) returns jsonb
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

-- ── For the server: the manage page (ADR §9) ────────────────────────────────────────────────
/** {id, token_version} of a reference (LY-XXXXXX), for the code form; the route derives and compares the code. */
create function public.booking_id_by_reference(ref text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'token_version', b.token_version)
  from public.bookings b where b.reference = upper(trim(ref));
$$;

/** The token_version of a booking, for the token check. */
create function public.booking_token_version(manage_id uuid) returns smallint
language sql stable security definer set search_path = '' as $$
  select b.token_version from public.bookings b where b.id = manage_id;
$$;

/**
 * The visitor's own booking for the manage page, after the route verified the token or code; a version that moved on
 * answers null. The video link only once confirmed.
 */
create function public.booking_for_manage(manage_id uuid, manage_version smallint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id, 'reference', b.reference, 'status', b.status, 'starts_at', b.starts_at, 'ends_at', b.ends_at,
    'minutes', b.minutes, 'service_id', b.service_id, 'option_id', b.option_id, 'service_title', b.service_title,
    'price_mode', b.price_mode, 'price_cents', b.price_cents, 'currency', b.currency,
    'place', jsonb_build_object('kind', b.place_kind, 'label', b.place_label,
      'detail', case when b.place_kind <> 'video' or b.status = 'confirmed' then b.place_detail end),
    'visitor', jsonb_build_object('name', b.visitor_name, 'email', b.visitor_email::text, 'phone', b.visitor_phone,
      'address', b.visitor_address, 'note', b.visitor_note, 'locale', b.visitor_locale, 'time_zone', b.visitor_time_zone),
    'expires_at', b.expires_at, 'sequence', b.sequence, 'token_version', b.token_version,
    'reschedules', b.reschedules, 'reschedule_max', s.reschedule_max,
    'cancel_until', b.starts_at - make_interval(mins => coalesce(s.cancel_until_minutes, 0)),
    'account', jsonb_build_object('username', p.username::text,
      'display_name', coalesce(r.page, si.page) #>> '{profile,displayName}', 'time_zone', s.time_zone,
      'policy', s.policy, 'payment_note', s.payment_note,
      'legal', case when public.legal_is_complete(si.legal) then jsonb_build_object('name', si.legal ->> 'name',
        'address', si.legal ->> 'address', 'email', si.legal ->> 'email', 'phone', si.legal ->> 'phone') end))
  from public.bookings b
  join public.profiles p on p.id = b.profile_id
  left join public.booking_settings s on s.profile_id = b.profile_id
  left join public.sites si on si.profile_id = b.profile_id
  left join public.site_releases r on r.profile_id = b.profile_id
  where b.id = manage_id and b.token_version = manage_version;
$$;

/**
 * The visitor cancels (or withdraws a request) until cancel_until_minutes before the start: cancelled_visitor,
 * sequence + 1, the reason kept (personal, purged with the rest), reminders superseded, the visitor's and the owner's
 * mails claimed. A retried key answers the state.
 */
create function public.booking_visitor_cancel(manage_id uuid, manage_version smallint, reason text, request_key uuid)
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
 * as a new booking with the booking itself left out (a 15-minute move onto its own old time is allowed). A move to
 * the same time and option changes nothing. The key and its request hash are kept in booking_events: a retry answers
 * the first result, another payload 'linkyo:key_reuse'. sequence + 1, reminders rewritten, both mails claimed.
 */
create function public.booking_visitor_reschedule(manage_id uuid, manage_version smallint, move_to timestamptz,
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
  target_option := coalesce(move_option, b.option_id);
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
create function public.booking_visitor_forget(manage_id uuid, manage_version smallint) returns jsonb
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
 * detail 'email' or 'email_account'); the address and its HMAC are replaced, token_version rises (the old link is
 * dead), and the first-send row (confirmation, request or code; a hold gets a new code) is reset and claimed again:
 * no second row. Queued reminders follow the new address.
 */
create function public.booking_email_correct(manage_id uuid, manage_version smallint, new_email text, address_hmac text,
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
  update public.bookings x set visitor_email = email, email_hmac = address_hmac, email_corrected = true,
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
 * "Link erneut senden" (ADR §9): one e-mail listing the upcoming and recent bookings of this address with this account
 * (manage links rebuilt by the sender from id and token_version). At most 3 per address and account a Berlin day and
 * 10 per IP key an hour; every attempt counts, matched or not. The row has no booking; its dedupe_key comes from the
 * admitting counter (`link_resend:<hmac>:<Berlin day>:<n>`), so the same admission never sends twice. The route
 * answers the same for every outcome.
 */
create function public.booking_link_resend(handle text, hmac text, ip_key text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  account uuid;
  moment timestamptz := public.booking_clock();
  day_start timestamptz;
  admitted integer;
  first_claim uuid := gen_random_uuid();
  listed jsonb;
  locale text;
  row_id uuid;
begin
  select p.id into account from public.profiles p where p.username = lower(trim(handle))::extensions.citext;
  if account is null or coalesce(hmac, '') !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('sent', false);
  end if;
  day_start := public.booking_day_start(moment);
  if ip_key is not null and (select count(*) from public.booking_limits l where l.scope = 'link_resend_ip' and l.key = ip_key
      and l.at > moment - interval '1 hour') >= public.booking_limit('link_resend_ip_hour') then
    return jsonb_build_object('sent', false);
  end if;
  if (select count(*) from public.booking_limits l where l.scope = 'link_resend' and l.key = hmac and l.profile_id = account
      and l.at >= day_start) >= public.booking_limit('link_resend_email_day') then
    return jsonb_build_object('sent', false);
  end if;
  if ip_key is not null then
    insert into public.booking_limits (key, profile_id, scope, at) values (ip_key, account, 'link_resend_ip', moment);
  end if;
  insert into public.booking_limits (key, profile_id, scope, at) values (hmac, account, 'link_resend', moment);
  select count(*) into admitted from public.booking_limits l
    where l.scope = 'link_resend' and l.key = hmac and l.profile_id = account and l.at >= day_start;
  select jsonb_agg(jsonb_build_object('id', b.id, 'reference', b.reference, 'tokenVersion', b.token_version,
        'status', b.status, 'startsAt', b.starts_at, 'endsAt', b.ends_at, 'serviceTitle', b.service_title,
        'email', b.visitor_email::text) order by b.starts_at),
      (array_agg(b.visitor_locale order by b.created_at desc))[1]
    into listed, locale
    from public.bookings b
    where b.profile_id = account and b.email_hmac = hmac and b.visitor_email is not null
      and b.ends_at > moment - interval '720 hours';
  if listed is null then
    return jsonb_build_object('sent', false);
  end if;
  insert into public.booking_notifications (booking_id, profile_id, kind, recipient, sequence, nth, dedupe_key, due_at,
      expires_at, claim, claimed_until, snapshot, created_at)
    values (null, account, 'link_resend', 'visitor', 0, least(admitted, 99)::smallint,
      'link_resend:' || hmac || ':' || to_char(moment at time zone 'Europe/Berlin', 'YYYY-MM-DD') || ':' || admitted,
      moment, moment + make_interval(mins => public.booking_limit('link_resend_expiry_minutes')), first_claim,
      moment + make_interval(secs => public.booking_limit('first_send_lease_seconds')),
      jsonb_build_object('kind', 'link_resend', 'recipient', 'visitor', 'locale', locale, 'bookings', listed,
        'owner', (public.booking_snapshot((select x from public.bookings x where x.id = (listed -> 0 ->> 'id')::uuid), 'link_resend', 'visitor') -> 'owner')),
      moment)
  on conflict on constraint dedupe_key_unique do nothing
  returning id into row_id;
  if row_id is null then
    return jsonb_build_object('sent', false);
  end if;
  return jsonb_build_object('sent', true, 'claim', first_claim,
    'notifications', jsonb_build_array(jsonb_build_object('id', row_id, 'kind', 'link_resend', 'recipient', 'visitor')));
end;
$$;

/**
 * A counter for the route's own limits (the manage code's 5 tries per reference and IP key an hour): false when
 * `max_count` attempts of this scope and key fall within `window_seconds`, else the attempt is counted and true.
 */
create function public.booking_limit_take(limit_scope text, limit_key text, account uuid, max_count integer,
  window_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
begin
  if (select count(*) from public.booking_limits l where l.scope = limit_scope and l.key = limit_key
      and l.at > moment - make_interval(secs => window_seconds)) >= max_count then
    return false;
  end if;
  insert into public.booking_limits (key, profile_id, scope, at) values (limit_key, account, limit_scope, moment);
  return true;
end;
$$;

-- ── For the job: claims (ADR §12) ───────────────────────────────────────────────────────────
/**
 * Claims up to `max_rows` (at most 100) due rows for `lease_seconds`: only queued rows with due_at <= now, expires_at
 * > now and no live lease (so a first send leased to its route is never taken), `for update skip locked`. Before
 * that, rows past their expiry become 'expired', and due reminders become 'superseded': all of them while reminders
 * are off (`reminders_on`, the job passes LINKYO_BOOKING_REMINDERS; last_error 'reminders_off'), else those whose
 * booking is no longer confirmed, has moved on, or starts within 15 minutes.
 */
create function public.booking_notifications_claim(max_rows integer, lease_seconds integer, reminders_on boolean)
returns table (id uuid, claim uuid, kind text, recipient text, booking_id uuid, profile_id uuid, sequence integer,
  nth smallint, attempts smallint, snapshot jsonb)
language sql volatile security definer set search_path = '' as $$
  update public.booking_notifications n
    set state = 'expired', snapshot = '{}'::jsonb, finished_at = public.booking_clock()
    where n.state = 'queued' and n.expires_at <= public.booking_clock()
      and (n.claimed_until is null or n.claimed_until < public.booking_clock());

  update public.booking_notifications n
    set state = 'superseded', last_error = 'reminders_off', snapshot = '{}'::jsonb, finished_at = public.booking_clock()
    where not coalesce(reminders_on, false) and n.kind = 'reminder' and n.state = 'queued'
      and n.due_at <= public.booking_clock() and (n.claimed_until is null or n.claimed_until < public.booking_clock());

  update public.booking_notifications n
    set state = 'superseded', last_error = 'stale', snapshot = '{}'::jsonb, finished_at = public.booking_clock()
    where coalesce(reminders_on, false) and n.kind = 'reminder' and n.state = 'queued'
      and n.due_at <= public.booking_clock() and (n.claimed_until is null or n.claimed_until < public.booking_clock())
      and not exists (
        select 1 from public.bookings b
        where b.id = n.booking_id and b.status = 'confirmed' and b.sequence = n.sequence
          and public.booking_clock() < b.starts_at - make_interval(mins => public.booking_limit('reminder_cutoff_minutes')));

  with picked as (
    select n.id from public.booking_notifications n
    where n.state = 'queued' and n.due_at <= public.booking_clock() and n.expires_at > public.booking_clock()
      and (n.claimed_until is null or n.claimed_until < public.booking_clock())
    order by n.due_at, n.created_at, n.id
    limit greatest(least(coalesce(max_rows, 0), 100), 0)
    for update of n skip locked
  )
  update public.booking_notifications n
    set claim = gen_random_uuid(),
      claimed_until = public.booking_clock() + make_interval(secs => greatest(coalesce(lease_seconds, 60), 1))
    from picked
    where n.id = picked.id
    returning n.id, n.claim, n.kind, n.recipient, n.booking_id, n.profile_id, n.sequence, n.nth, n.attempts, n.snapshot;
$$;

/** Claims the given rows (the owner's and the team's routes, by the ids their call returned): queued, live, unleased. */
create function public.booking_notifications_claim_ids(ids uuid[], lease_seconds integer)
returns table (id uuid, claim uuid, kind text, recipient text, booking_id uuid, profile_id uuid, sequence integer,
  nth smallint, attempts smallint, snapshot jsonb)
language sql volatile security definer set search_path = '' as $$
  with picked as (
    select n.id from public.booking_notifications n
    where n.id = any (ids) and n.state = 'queued' and n.expires_at > public.booking_clock()
      and (n.claimed_until is null or n.claimed_until < public.booking_clock())
    for update of n skip locked
  )
  update public.booking_notifications n
    set claim = gen_random_uuid(),
      claimed_until = public.booking_clock() + make_interval(secs => greatest(coalesce(lease_seconds, 60), 1))
    from picked
    where n.id = picked.id
    returning n.id, n.claim, n.kind, n.recipient, n.booking_id, n.profile_id, n.sequence, n.nth, n.attempts, n.snapshot;
$$;

/**
 * Cancels every future live booking of an account (a team decision, ADR §15): holds end, requests and confirmed
 * bookings become cancelled_owner with sequence + 1, each mailed visitor gets a cancellation (unclaimed, for the job).
 * `reason` is a code ('moderation', …), never free text. Answers how many changed.
 */
create function public.booking_cancel_all_future(account uuid, reason text) returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  b public.bookings;
  moment timestamptz;
  changed integer := 0;
begin
  if coalesce(reason, '') !~ '^[a-z_]{1,40}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'reason';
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

revoke execute on function public.booking_availability(text, date, date, uuid),
  public.booking_slot_allowed(text, uuid, timestamptz, uuid), public.booking_create(jsonb),
  public.booking_status(text, uuid), public.booking_code(uuid, text, text), public.booking_id_by_reference(text),
  public.booking_token_version(uuid), public.booking_for_manage(uuid, smallint),
  public.booking_visitor_cancel(uuid, smallint, text, uuid),
  public.booking_visitor_reschedule(uuid, smallint, timestamptz, uuid, uuid, text),
  public.booking_visitor_forget(uuid, smallint), public.booking_email_correct(uuid, smallint, text, text, text),
  public.booking_link_resend(text, text, text), public.booking_limit_take(text, text, uuid, integer, integer),
  public.booking_notifications_claim(integer, integer, boolean), public.booking_notifications_claim_ids(uuid[], integer),
  public.booking_cancel_all_future(uuid, text)
  from public, anon, authenticated;
grant execute on function public.booking_availability(text, date, date, uuid),
  public.booking_slot_allowed(text, uuid, timestamptz, uuid), public.booking_create(jsonb),
  public.booking_status(text, uuid), public.booking_code(uuid, text, text), public.booking_id_by_reference(text),
  public.booking_token_version(uuid), public.booking_for_manage(uuid, smallint),
  public.booking_visitor_cancel(uuid, smallint, text, uuid),
  public.booking_visitor_reschedule(uuid, smallint, timestamptz, uuid, uuid, text),
  public.booking_visitor_forget(uuid, smallint), public.booking_email_correct(uuid, smallint, text, text, text),
  public.booking_link_resend(text, text, text), public.booking_limit_take(text, text, uuid, integer, integer),
  public.booking_notifications_claim(integer, integer, boolean), public.booking_notifications_claim_ids(uuid[], integer),
  public.booking_cancel_all_future(uuid, text)
  to service_role;

-- ── For owners: configuration (no mail; each bumps `revision`, the dashboard's conflict check) ─
/**
 * Saves the settings named in `patch` (unknown keys: 'linkyo:invalid' with the key as detail; an outdated
 * `expected_revision`: 'linkyo:conflict'). The zone is checked against pg_timezone_names (features/bookings/zones.ts
 * canonicalises it first); a change of zone or holiday region re-flags future bookings, never moves them. The
 * notification address, the AVV and the health answer have functions of their own.
 */
create function public.booking_settings_save(patch jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  unknown text;
  calendar_changed boolean;
begin
  if jsonb_typeof(patch) is distinct from 'object' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'patch';
  end if;
  select k into unknown from jsonb_object_keys(patch) k
    where k not in ('enabled', 'time_zone', 'holiday_region', 'min_notice_minutes', 'max_days_ahead', 'slot_step_minutes',
      'daily_cap', 'approval', 'cancel_until_minutes', 'reschedule_max', 'reminder_minutes', 'phone_field', 'note_field',
      'discreet_emails', 'owner_locale', 'reply_to_visible', 'policy', 'payment_note', 'page_action', 'hours_are_opening',
      'busy_stale', 'retention_days', 'feed_includes_names')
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
  return jsonb_build_object('revision', s.revision);
end;
$$;

/** Bumps the revision of a locked settings row and answers it. */
create function public.booking_revision_bump(account uuid) returns integer
language sql set search_path = '' as $$
  update public.booking_settings x set revision = x.revision + 1, updated_at = now() where x.profile_id = account
  returning x.revision;
$$;

/**
 * Replaces the account's places (at most 6, in order): rows with a known id are updated, others inserted (a new home
 * visit asks for approval unless `approval` is given), missing ones deleted with their options. Answers {revision,
 * ids}.
 */
create function public.booking_places_save(places jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  item jsonb;
  row_id uuid;
  kept uuid[] := '{}'::uuid[];
  idx integer := 0;
begin
  if jsonb_typeof(places) is distinct from 'array' or jsonb_array_length(places) > public.booking_limit('max_places') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'places';
  end if;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  begin
    for item in select e from jsonb_array_elements(places) e loop
      row_id := nullif(item ->> 'id', '')::uuid;
      if row_id is not null and exists (select 1 from public.booking_places p where p.id = row_id and p.profile_id = me) then
        update public.booking_places p set kind = item ->> 'kind', label = trim(item ->> 'label'),
            detail = nullif(trim(item ->> 'detail'), ''), travel_before = coalesce((item ->> 'travel_before')::integer, 0),
            travel_after = coalesce((item ->> 'travel_after')::integer, 0),
            approval = case when item ? 'approval' then item ->> 'approval' else p.approval end,
            position = idx, updated_at = now()
          where p.id = row_id;
      else
        insert into public.booking_places (profile_id, kind, label, detail, travel_before, travel_after, approval, position)
          values (me, item ->> 'kind', trim(item ->> 'label'), nullif(trim(item ->> 'detail'), ''),
            coalesce((item ->> 'travel_before')::integer, 0), coalesce((item ->> 'travel_after')::integer, 0),
            case when item ? 'approval' then item ->> 'approval' when item ->> 'kind' = 'visit' then 'manual' end, idx)
          returning id into row_id;
      end if;
      kept := kept || row_id;
      idx := idx + 1;
    end loop;
    delete from public.booking_places p where p.profile_id = me and p.id <> all (kept);
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
      or unique_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'places';
  end;
  return jsonb_build_object('revision', public.booking_revision_bump(me), 'ids', to_jsonb(kept));
end;
$$;

/**
 * Replaces the account's services (at most 20) with their options (1–8 each, a place of the account each): known ids
 * are updated, others inserted, missing ones deleted (bookings keep their copies). Answers {revision, ids}.
 */
create function public.booking_services_save(services jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  item jsonb;
  opt jsonb;
  service_row uuid;
  option_row uuid;
  kept uuid[] := '{}'::uuid[];
  kept_options uuid[];
  idx integer := 0;
  option_idx integer;
begin
  if jsonb_typeof(services) is distinct from 'array' or jsonb_array_length(services) > public.booking_limit('max_services') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'services';
  end if;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  begin
    for item in select e from jsonb_array_elements(services) e loop
      if jsonb_typeof(item -> 'options') is distinct from 'array' or jsonb_array_length(item -> 'options') < 1
        or jsonb_array_length(item -> 'options') > public.booking_limit('max_options') then
        raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'options';
      end if;
      service_row := nullif(item ->> 'id', '')::uuid;
      if service_row is not null and exists (select 1 from public.booking_services v where v.id = service_row and v.profile_id = me) then
        update public.booking_services v set title = trim(item ->> 'title'), description = coalesce(trim(item ->> 'description'), ''),
            currency = coalesce(item ->> 'currency', 'EUR'), buffer_before = coalesce((item ->> 'buffer_before')::integer, 0),
            buffer_after = coalesce((item ->> 'buffer_after')::integer, 0),
            min_notice_minutes = (item ->> 'min_notice_minutes')::integer, max_days_ahead = (item ->> 'max_days_ahead')::integer,
            approval = item ->> 'approval', active = coalesce((item ->> 'active')::boolean, true), position = idx,
            updated_at = now()
          where v.id = service_row;
      else
        insert into public.booking_services (profile_id, title, description, currency, buffer_before, buffer_after,
            min_notice_minutes, max_days_ahead, approval, active, position)
          values (me, trim(item ->> 'title'), coalesce(trim(item ->> 'description'), ''), coalesce(item ->> 'currency', 'EUR'),
            coalesce((item ->> 'buffer_before')::integer, 0), coalesce((item ->> 'buffer_after')::integer, 0),
            (item ->> 'min_notice_minutes')::integer, (item ->> 'max_days_ahead')::integer, item ->> 'approval',
            coalesce((item ->> 'active')::boolean, true), idx)
          returning id into service_row;
      end if;
      -- Options: those not named again go first, so a reordering never collides on (service, minutes, place).
      kept_options := array(select nullif(x ->> 'id', '')::uuid from jsonb_array_elements(item -> 'options') x
        where nullif(x ->> 'id', '') is not null);
      delete from public.booking_service_options so where so.service_id = service_row and so.id <> all (kept_options);
      option_idx := 0;
      for opt in select x from jsonb_array_elements(item -> 'options') x loop
        option_row := nullif(opt ->> 'id', '')::uuid;
        if option_row is not null and exists (
          select 1 from public.booking_service_options so where so.id = option_row and so.service_id = service_row) then
          update public.booking_service_options so set minutes = (opt ->> 'minutes')::integer,
              place_id = (opt ->> 'place_id')::uuid, price_mode = opt ->> 'price_mode',
              price_cents = (opt ->> 'price_cents')::integer, position = option_idx
            where so.id = option_row;
        else
          insert into public.booking_service_options (service_id, profile_id, minutes, place_id, price_mode, price_cents, position)
            values (service_row, me, (opt ->> 'minutes')::integer, (opt ->> 'place_id')::uuid, opt ->> 'price_mode',
              (opt ->> 'price_cents')::integer, option_idx);
        end if;
        option_idx := option_idx + 1;
      end loop;
      kept := kept || service_row;
      idx := idx + 1;
    end loop;
    delete from public.booking_services v where v.profile_id = me and v.id <> all (kept);
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
      or unique_violation or foreign_key_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'services';
  end;
  return jsonb_build_object('revision', public.booking_revision_bump(me), 'ids', to_jsonb(kept));
end;
$$;

/**
 * Replaces the weekly hours with `week` ([{weekday 1–7 (ISO, Monday 1), start, end}], minutes of the local day):
 * overlapping and touching ranges are merged, at most 6 per day remain. Future bookings outside get flagged.
 */
create function public.booking_hours_save(week jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
begin
  if jsonb_typeof(week) is distinct from 'array' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'week';
  end if;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  begin
    if exists (
      select 1 from jsonb_array_elements(week) e
      where (e ->> 'weekday')::integer is null or (e ->> 'weekday')::integer not between 1 and 7
        or (e ->> 'start')::integer is null or (e ->> 'end')::integer is null
        or (e ->> 'start')::integer < 0 or (e ->> 'end')::integer > 1440 or (e ->> 'start')::integer >= (e ->> 'end')::integer
    ) then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'week';
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'week';
  end;
  delete from public.booking_hours h where h.profile_id = me;
  insert into public.booking_hours (profile_id, weekday, start_minute, end_minute)
    select me, g.weekday, min(g.s0), max(g.e0)
    from (
      select o.weekday, o.s0, o.e0,
        sum(case when o.prev_end is null or o.s0 > o.prev_end then 1 else 0 end)
          over (partition by o.weekday order by o.s0, o.e0 rows unbounded preceding) as grp
      from (
        select r.weekday, r.s0, r.e0,
          max(r.e0) over (partition by r.weekday order by r.s0, r.e0 rows between unbounded preceding and 1 preceding) as prev_end
        from (
          select (e ->> 'weekday')::smallint as weekday, (e ->> 'start')::integer as s0, (e ->> 'end')::integer as e0
          from jsonb_array_elements(week) e
        ) r
      ) o
    ) g
    group by g.weekday, g.grp;
  if exists (select 1 from public.booking_hours h where h.profile_id = me group by h.weekday
      having count(*) > public.booking_limit('max_ranges_per_day')) then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'ranges';
  end if;
  perform public.booking_flag_outside(me, public.booking_clock());
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/**
 * Other hours on one local date ([{start, end}], merged like the week); an empty list removes the date's override, so
 * the weekday's hours apply again. A closed date is time off.
 */
create function public.booking_overrides_save(override_day date, ranges jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
begin
  if override_day is null or jsonb_typeof(ranges) is distinct from 'array' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'ranges';
  end if;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  begin
    if exists (
      select 1 from jsonb_array_elements(ranges) e
      where (e ->> 'start')::integer is null or (e ->> 'end')::integer is null or (e ->> 'start')::integer < 0
        or (e ->> 'end')::integer > 1440 or (e ->> 'start')::integer >= (e ->> 'end')::integer
    ) then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'ranges';
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'ranges';
  end;
  delete from public.booking_day_overrides o where o.profile_id = me and o.day = override_day;
  insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute)
    select me, override_day, min(g.s0), max(g.e0)
    from (
      select o.s0, o.e0, sum(case when o.prev_end is null or o.s0 > o.prev_end then 1 else 0 end)
          over (order by o.s0, o.e0 rows unbounded preceding) as grp
      from (
        select r.s0, r.e0, max(r.e0) over (order by r.s0, r.e0 rows between unbounded preceding and 1 preceding) as prev_end
        from (select (e ->> 'start')::integer as s0, (e ->> 'end')::integer as e0 from jsonb_array_elements(ranges) e) r
      ) o
    ) g
    group by g.grp;
  if (select count(*) from public.booking_day_overrides o where o.profile_id = me and o.day = override_day)
      > public.booking_limit('max_ranges_per_day') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'ranges';
  end if;
  perform public.booking_flag_outside(me, public.booking_clock());
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/**
 * Adds or changes one time off: {id?, from_day, to_day} (whole local dates, both included) or {id?, starts_at,
 * ends_at}, with an optional label. Answers {id, revision}.
 */
create function public.booking_time_off_save(entry jsonb, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  entry_id uuid;
  entry_days daterange;
  entry_span tstzrange;
  entry_label text;
begin
  if jsonb_typeof(entry) is distinct from 'object' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'entry';
  end if;
  begin
    entry_id := nullif(entry ->> 'id', '')::uuid;
    if entry ? 'from_day' then
      entry_days := daterange((entry ->> 'from_day')::date, (entry ->> 'to_day')::date, '[]');
    else
      entry_span := tstzrange((entry ->> 'starts_at')::timestamptz, (entry ->> 'ends_at')::timestamptz, '[)');
    end if;
    entry_label := nullif(trim(entry ->> 'label'), '');
  exception when others then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'entry';
  end;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  begin
    if entry_id is not null then
      update public.booking_time_off x set days = entry_days, span = entry_span, label = entry_label
        where x.id = entry_id and x.profile_id = me;
      if not found then
        raise exception 'linkyo:notFound' using errcode = 'P0001';
      end if;
    else
      insert into public.booking_time_off (profile_id, days, span, label) values (me, entry_days, entry_span, entry_label)
        returning id into entry_id;
    end if;
  exception when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'entry';
  end;
  perform public.booking_flag_outside(me, public.booking_clock());
  return jsonb_build_object('id', entry_id, 'revision', public.booking_revision_bump(me));
end;
$$;

create function public.booking_time_off_delete(time_off_id uuid, expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
begin
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  delete from public.booking_time_off x where x.id = time_off_id and x.profile_id = me;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.booking_flag_outside(me, public.booking_clock());
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/** Opens a statewide holiday (true), closes a partial one (false), or forgets the choice (null) for one date. */
create function public.booking_holiday_override_save(override_day date, is_open boolean, expected_revision integer)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
begin
  if override_day is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'day';
  end if;
  s := public.booking_settings_lock(me);
  if expected_revision is distinct from s.revision then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  if is_open is null then
    delete from public.booking_holiday_overrides x where x.profile_id = me and x.day = override_day;
  else
    insert into public.booking_holiday_overrides (profile_id, day, open) values (me, override_day, is_open)
      on conflict (profile_id, day) do update set open = excluded.open;
  end if;
  perform public.booking_flag_outside(me, public.booking_clock());
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/** Accepts the newest AVV version (ADR §17); any other: 'linkyo:invalid'. */
create function public.booking_dpa_accept(accepted_version text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  newest text;
begin
  select v.version into newest from public.booking_dpa_versions v where v.published_at <= now()
    order by v.published_at desc, v.version desc limit 1;
  if accepted_version is null or accepted_version is distinct from newest then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'version';
  end if;
  perform public.booking_settings_lock(me);
  update public.booking_settings x set dpa_version = accepted_version, dpa_accepted_at = now() where x.profile_id = me;
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/** The health question (ADR §17): 'no' opens the way, 'yes' keeps the offer closed. */
create function public.booking_health_answer(answer text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
begin
  if answer is null or answer not in ('no', 'yes') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'answer';
  end if;
  perform public.booking_settings_lock(me);
  update public.booking_settings x set health_answer = answer, health_answered_at = now() where x.profile_id = me;
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/**
 * Starts proving a notification address (ADR §3, §11): the address is stored unverified (owner mail keeps going to the
 * account's address until it is proven), a 6-digit code valid 10 minutes is stored as its hash, and a
 * notify_email_code row is written unclaimed for the route to claim by id. At most 3 sends a Berlin day
 * ('linkyo:limit', detail 'notify_code').
 */
create function public.booking_notify_email_start(email text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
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
  s := public.booking_settings_lock(me);
  moment := public.booking_clock();
  day_start := public.booking_day_start(moment);
  if (select count(*) from public.booking_limits l where l.scope = 'notify_code' and l.key = me::text and l.at >= day_start)
      >= public.booking_limit('notify_code_sends_day') then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'notify_code';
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

/** Proves the notification address with its code: 5 tries, 10 minutes; answers {ok, tries_left} or {ok: false, reason}. */
create function public.booking_notify_email_confirm(code text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  moment timestamptz;
begin
  s := public.booking_settings_lock(me);
  moment := public.booking_clock();
  if s.notify_code_hash is null or s.notify_code_expires_at is null or s.notify_code_expires_at <= moment then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if s.notify_code_tries >= public.booking_limit('notify_code_tries') then
    return jsonb_build_object('ok', false, 'reason', 'tries');
  end if;
  if code is null or public.booking_code_hash(me, trim(code)) <> s.notify_code_hash then
    update public.booking_settings x set notify_code_tries = x.notify_code_tries + 1 where x.profile_id = me returning * into s;
    return jsonb_build_object('ok', false, 'reason', 'wrong',
      'tries_left', public.booking_limit('notify_code_tries') - s.notify_code_tries);
  end if;
  update public.booking_settings x set notify_email_verified_at = moment, notify_code_hash = null, notify_code_tries = 0,
      notify_code_expires_at = null
    where x.profile_id = me;
  return jsonb_build_object('ok', true, 'revision', public.booking_revision_bump(me));
end;
$$;

/** A new secret address for the creator's calendar feed (slice 7 serves it): only its SHA-256 is stored. */
create function public.booking_feed_rotate() returns text
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform public.booking_settings_lock(me);
  update public.booking_settings x set feed_token_hash = encode(extensions.digest(token, 'sha256'), 'hex'),
      revision = x.revision + 1, updated_at = now()
    where x.profile_id = me;
  return token;
end;
$$;

revoke execute on function public.booking_revision_bump(uuid) from public, anon, authenticated;

-- ── For owners, through POST /api/bookings/owner: writes that send mail (rows unclaimed) ────
/**
 * "Buchung eintragen" (ADR §5 "The owner's own entries", §14): a phone or walk-in booking, confirmed at once. Only the
 * overlap and the buffers are hard ('linkyo:taken'); notice, window, cap, hours, time off and holidays come back as
 * {saved: false, warnings} unless input.override is true, and a booking saved outside the calendar is flagged. An
 * e-mail needs both HMACs (only the route computes them, 'linkyo:invalid' detail 'hmac'); it is mailed while the
 * account's owner-added e-mails of the Berlin day stay under 20 (5 for an account younger than 7 days) and the
 * address's global cap allows, else the booking is saved without an e-mail (mailed: false). The confirmation is
 * written unclaimed; the route claims it by id. Input: option_id, starts_at, name, email, email_hmac, global_hmac,
 * phone, address, note, locale, override, idempotency_key and (optional) request_hash.
 */
create function public.booking_owner_add(input jsonb) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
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
          visitor_note, visitor_locale, email_hmac, idempotency_key, request_hash, flagged, confirmed_at, created_at,
          updated_at)
        values (new_id, public.booking_reference_new(), me, o.service_id, o.id, o.title, o.minutes, o.price_mode,
          o.price_cents, o.currency, o.kind, o.label, o.detail, o.buffer_before, o.buffer_after, o.travel_before,
          o.travel_after, start_at, start_at + make_interval(mins => o.minutes), 'confirmed', 'owner', in_name, in_email,
          in_phone, in_address, in_note, in_locale, address_hmac, request_key, request_digest,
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
 * mail unclaimed (only for a visitor who had a first e-mail).
 */
create function public.booking_owner_move(booking uuid, move_to timestamptz, move_option uuid, move_key uuid,
  override boolean default false, move_hash text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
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
    notes := jsonb_build_array(jsonb_build_object('kind', 'updated', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'updated', 'visitor', moment, null)));
  end if;
  return public.booking_answer(b, null, notes) || jsonb_build_object('saved', true, 'warnings', to_jsonb(problems));
end;
$$;

/**
 * The creator cancels (ADR §14 "Absagen"): any live booking becomes cancelled_owner with sequence + 1; a visitor who
 * had a first e-mail gets the cancellation (unclaimed) with the optional message (plain text, at most 500
 * characters, never stored on the booking). A hold's unproven address gets nothing.
 */
create function public.booking_owner_cancel(booking uuid, message text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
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
    notes := jsonb_build_array(jsonb_build_object('kind', 'cancelled', 'recipient', 'visitor',
      'id', public.booking_notify(b, 'cancelled', 'visitor', moment, null, 0,
        jsonb_build_object('reason', 'owner', 'message', note_text))));
  end if;
  return public.booking_answer(b, null, notes) || jsonb_build_object('mailed', jsonb_array_length(notes) > 0);
end;
$$;

/**
 * Annehmen / Ablehnen of a request (ADR §5 "The tick and the owner's decision cannot both win"): the settings lock,
 * then the row lock (waiting for a tick that holds it), then one conditional update `where status = 'requested' and
 * expires_at > booking_clock()`. Zero rows answer {decided: false, expired} and send nothing, so the visitor gets
 * exactly one e-mail whichever wins. Accepting writes the confirmation and the reminders, declining the decline (with
 * the optional message), both unclaimed.
 */
create function public.booking_owner_decide(booking uuid, accept boolean, message text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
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
    if accept then
      notes := jsonb_build_array(jsonb_build_object('kind', 'confirmation', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'confirmation', 'visitor', moment, null, 0, jsonb_build_object('message', note_text))));
    else
      notes := jsonb_build_array(jsonb_build_object('kind', 'declined', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'declined', 'visitor', moment, null, 0,
          jsonb_build_object('reason', 'owner', 'message', note_text))));
    end if;
  end if;
  perform public.booking_reminders(b, moment);
  return public.booking_answer(b, null, notes) || jsonb_build_object('decided', true);
end;
$$;

/**
 * "Erneut senden" for one visitor e-mail of the current state (ADR §12 "Resend"): the row is reset (queued, attempts
 * 0, due now, snapshot rebuilt from the booking), never duplicated; unclaimed for the route. A row of an earlier
 * sequence answers 'linkyo:state', one past its expiry 'linkyo:too_late'; a row being sent right now is left alone.
 * Codes are resent by the visitor only. (A message given with the first send is not kept: snapshots are emptied once
 * sent.)
 */
create function public.booking_owner_resend(notification uuid) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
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
  row_id := public.booking_notify(b, row_before.kind, 'visitor', moment, null, row_before.nth);
  insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, me, moment, 'owner', 'resent');
  return jsonb_build_object('notifications', jsonb_build_array(jsonb_build_object('id', row_id, 'kind', row_before.kind,
    'recipient', 'visitor')));
end;
$$;

/** "Nicht erschienen" after the start of a confirmed (or completed) booking; no e-mail. */
create function public.booking_owner_no_show(booking uuid) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  b public.bookings;
  moment timestamptz;
begin
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = booking and x.profile_id = me for update;
  if b.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if b.status not in ('confirmed', 'completed') or b.starts_at > moment then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  update public.bookings x set status = 'no_show', updated_at = moment where x.id = b.id returning * into b;
  update public.booking_notifications n set state = 'superseded', last_error = 'no_show', snapshot = '{}'::jsonb, finished_at = moment
    where n.booking_id = b.id and n.state = 'queued';
  insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, me, moment, 'owner', 'no_show');
  return public.booking_answer(b, null, '[]'::jsonb);
end;
$$;

/**
 * "Angaben löschen" (ADR §17 erasure, EG18a): the creator, as controller, forgets the visitor of this booking, or of
 * every booking of the same address with them (by HMAC or address), except live bookings still ahead (those are
 * cancelled first). Clears what the purge clears and empties the outbox snapshots.
 */
create function public.booking_owner_forget(booking uuid, all_of_visitor boolean default false) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  b public.bookings;
  moment timestamptz;
  ids uuid[];
begin
  perform public.booking_settings_lock(me);
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = booking and x.profile_id = me for update;
  if b.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if b.status in ('pending_code', 'requested', 'confirmed') and b.ends_at > moment then
    raise exception 'linkyo:state' using errcode = 'P0001';
  end if;
  if coalesce(all_of_visitor, false) then
    select array_agg(x.id) into ids from public.bookings x
      where x.profile_id = me
        and (x.id = b.id or (b.email_hmac is not null and x.email_hmac = b.email_hmac)
          or (b.visitor_email is not null and x.visitor_email = b.visitor_email))
        and not (x.status in ('pending_code', 'requested', 'confirmed') and x.ends_at > moment);
  else
    ids := array[b.id];
  end if;
  return jsonb_build_object('forgotten', public.booking_forget(ids, 'owner', moment));
end;
$$;

-- ── For owners: reads (§14); never a snapshot, a code hash or a feed token ──────────────────
/**
 * The dashboard's poll (on focus and every 2 minutes): the settings (without the hidden columns), whether the offer is
 * open and every reason it is not ('disabled', 'not_public', 'paused', 'hidden', 'legal', 'dpa', 'health',
 * 'services'), the AVV state with its grace, the notification address, and counts.
 */
create function public.my_bookings_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  handle text;
  shown jsonb;
  newest public.booking_dpa_versions;
  reasons text[] := '{}'::text[];
  moment timestamptz := now();
begin
  select * into s from public.booking_settings x where x.profile_id = me;
  select p.username::text into handle from public.profiles p where p.id = me;
  shown := public.public_page(handle);
  select * into newest from public.booking_dpa_versions v where v.published_at <= moment
    order by v.published_at desc, v.version desc limit 1;
  if s.profile_id is null or not s.enabled then
    reasons := reasons || 'disabled'::text;
  end if;
  if shown is null or jsonb_typeof(shown -> 'page') is distinct from 'object' then
    reasons := reasons || 'not_public'::text;
  elsif coalesce(shown #> '{page,profile,visibility,paused}', 'false'::jsonb) = 'true'::jsonb then
    reasons := reasons || 'paused'::text;
  end if;
  if public.booking_hidden(me) then
    reasons := reasons || 'hidden'::text;
  end if;
  if not public.legal_is_complete(coalesce(shown -> 'legal', (select si.legal from public.sites si where si.profile_id = me))) then
    reasons := reasons || 'legal'::text;
  end if;
  if not public.booking_dpa_ok(s.dpa_version, moment) then
    reasons := reasons || 'dpa'::text;
  end if;
  if s.health_answer is distinct from 'no' then
    reasons := reasons || 'health'::text;
  end if;
  if not exists (
    select 1 from public.booking_services v join public.booking_service_options so on so.service_id = v.id
    where v.profile_id = me and v.active) then
    reasons := reasons || 'services'::text;
  end if;
  return jsonb_build_object(
    'settings', case when s.profile_id is not null then to_jsonb(s) - 'notify_code_hash' - 'notify_code_tries'
      - 'notify_code_expires_at' - 'feed_token_hash' || jsonb_build_object('feed', s.feed_token_hash is not null) end,
    'open', public.booking_offer_for(me, shown, moment) is not null,
    'reasons', to_jsonb(reasons),
    'dpa', jsonb_build_object('accepted', s.dpa_version, 'newest', newest.version, 'ok', public.booking_dpa_ok(s.dpa_version, moment),
      'graceUntil', case when s.dpa_version is not null and s.dpa_version is distinct from newest.version
        and public.booking_dpa_ok(s.dpa_version, moment)
        then newest.published_at + make_interval(hours => 24 * public.booking_limit('dpa_grace_days')) end),
    'notifyEmail', jsonb_build_object('address', s.notify_email::text, 'verified', s.notify_email_verified_at is not null,
      'codePending', coalesce(s.notify_code_expires_at > moment, false)),
    'counts', (
      select jsonb_build_object(
        'requested', count(*) filter (where b.status = 'requested'),
        'upcoming', count(*) filter (where b.status in ('requested', 'confirmed') and b.ends_at > moment),
        'flagged', count(*) filter (where b.flagged and b.status in ('requested', 'confirmed') and b.ends_at > moment),
        'holds', count(*) filter (where b.status = 'pending_code'))
      from public.bookings b where b.profile_id = me));
end;
$$;

/**
 * The list (ADR §14): `list_filter` 'upcoming' (live, not ended, soonest first), 'requests', 'past', 'cancelled'
 * (cancelled, declined, expired) or 'all' (newest first); `search` matches the visitor's name or e-mail, the
 * reference or the service (it travels in the RPC body, never in an address); `from_at`/`to_at` bound the start;
 * `list_cursor` is the previous page's next_cursor (`<starts_at>|<id>`). 50 a page.
 */
create function public.my_bookings(list_filter text default 'upcoming', search text default null,
  from_at timestamptz default null, to_at timestamptz default null, list_cursor text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
  moment timestamptz := now();
  ascending boolean := coalesce(list_filter, 'upcoming') in ('upcoming', 'requests');
  after_start timestamptz;
  after_id uuid;
  pattern text;
  page jsonb;
  last_row record;
begin
  if coalesce(list_filter, 'upcoming') not in ('upcoming', 'requests', 'past', 'cancelled', 'all') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'filter';
  end if;
  if list_cursor is not null then
    begin
      after_start := split_part(list_cursor, '|', 1)::timestamptz;
      after_id := split_part(list_cursor, '|', 2)::uuid;
    exception when others then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'cursor';
    end;
  end if;
  if nullif(trim(search), '') is not null then
    pattern := '%' || replace(replace(replace(left(trim(search), 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  with picked as (
    select b.*
    from public.bookings b
    where b.profile_id = me
      and case coalesce(list_filter, 'upcoming')
        when 'upcoming' then b.status in ('pending_code', 'requested', 'confirmed') and b.ends_at > moment
        when 'requests' then b.status = 'requested'
        when 'past' then b.status in ('confirmed', 'completed', 'no_show') and b.ends_at <= moment
        when 'cancelled' then b.status in ('cancelled_visitor', 'cancelled_owner', 'declined', 'expired')
        else true end
      and (pattern is null or b.visitor_name ilike pattern or b.visitor_email::text ilike pattern
        or b.reference ilike pattern or b.service_title ilike pattern)
      and (from_at is null or b.starts_at >= from_at)
      and (to_at is null or b.starts_at < to_at)
      and (after_id is null
        or (ascending and (b.starts_at, b.id) > (after_start, after_id))
        or (not ascending and (b.starts_at, b.id) < (after_start, after_id)))
    order by case when ascending then b.starts_at end asc, case when ascending then b.id end asc,
      case when not ascending then b.starts_at end desc, case when not ascending then b.id end desc
    limit 51
  )
  select jsonb_agg(jsonb_build_object('id', p.id, 'reference', p.reference, 'status', p.status, 'source', p.source,
      'starts_at', p.starts_at, 'ends_at', p.ends_at, 'minutes', p.minutes, 'service_title', p.service_title,
      'place_kind', p.place_kind, 'place_label', p.place_label, 'price_mode', p.price_mode, 'price_cents', p.price_cents,
      'currency', p.currency, 'visitor_name', p.visitor_name, 'visitor_email', p.visitor_email::text,
      'visitor_phone', p.visitor_phone, 'flagged', p.flagged, 'expires_at', p.expires_at, 'created_at', p.created_at)
      order by case when ascending then p.starts_at end asc, case when ascending then p.id end asc,
        case when not ascending then p.starts_at end desc, case when not ascending then p.id end desc)
    into page
    from (select * from picked order by case when ascending then starts_at end asc, case when ascending then id end asc,
      case when not ascending then starts_at end desc, case when not ascending then id end desc limit 50) p;
  if (select count(*) from (
      select 1 from public.bookings b
      where b.profile_id = me
        and case coalesce(list_filter, 'upcoming')
          when 'upcoming' then b.status in ('pending_code', 'requested', 'confirmed') and b.ends_at > moment
          when 'requests' then b.status = 'requested'
          when 'past' then b.status in ('confirmed', 'completed', 'no_show') and b.ends_at <= moment
          when 'cancelled' then b.status in ('cancelled_visitor', 'cancelled_owner', 'declined', 'expired')
          else true end
        and (pattern is null or b.visitor_name ilike pattern or b.visitor_email::text ilike pattern
          or b.reference ilike pattern or b.service_title ilike pattern)
        and (from_at is null or b.starts_at >= from_at)
        and (to_at is null or b.starts_at < to_at)
        and (after_id is null
          or (ascending and (b.starts_at, b.id) > (after_start, after_id))
          or (not ascending and (b.starts_at, b.id) < (after_start, after_id)))
      limit 51) more) > 50 then
    select (x ->> 'starts_at')::timestamptz as starts_at, (x ->> 'id')::uuid as id into last_row
      from jsonb_array_elements(page) with ordinality as t(x, n) order by t.n desc limit 1;
    return jsonb_build_object('items', page, 'next_cursor', last_row.starts_at::text || '|' || last_row.id::text);
  end if;
  return jsonb_build_object('items', coalesce(page, '[]'::jsonb), 'next_cursor', null);
end;
$$;

/** One booking of the account with its status history and the visitor's past no-shows (null for another's). */
create function public.my_booking(booking uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) - 'hold_code_hash' - 'hold_code_tries' - 'hold_code_sends' - 'idempotency_key' - 'request_hash'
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

/** The state of each e-mail of one booking (ADR §12 "What sent means"): never the snapshot, never an address. */
create function public.my_booking_notifications(booking uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'recipient', n.recipient, 'state', n.state,
      'delivery', n.delivery, 'attempts', n.attempts, 'last_error', n.last_error, 'permanent', n.permanent,
      'sequence', n.sequence, 'nth', n.nth, 'due_at', n.due_at, 'expires_at', n.expires_at, 'sent_at', n.sent_at,
      'finished_at', n.finished_at, 'created_at', n.created_at) order by n.created_at, n.nth), '[]'::jsonb)
  from public.booking_notifications n
  where n.booking_id = booking and n.profile_id = public.booking_owner_id();
$$;

/**
 * Conversions per creator-local day of booking (ADR §21): visitor bookings made that day ('booked', never-confirmed
 * holds left out), and how they stand ('requested', 'confirmed', 'cancelled', 'declined', 'no_show', 'completed'),
 * plus the creator's own entries ('added'). At most 366 days.
 */
create function public.my_booking_stats(from_day date, to_day date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
  zone text;
begin
  if from_day is null or to_day is null or to_day < from_day or to_day - from_day > 365 then
    raise exception 'linkyo:range' using errcode = 'P0001';
  end if;
  select coalesce((select s.time_zone from public.booking_settings s where s.profile_id = me), 'Europe/Berlin') into zone;
  return coalesce((
    select jsonb_agg(jsonb_build_object('day', d.local_day, 'booked', d.booked, 'requested', d.requested,
        'confirmed', d.confirmed, 'cancelled', d.cancelled, 'declined', d.declined, 'no_show', d.no_show,
        'completed', d.completed, 'added', d.added) order by d.local_day)
    from (
      select (b.created_at at time zone zone)::date as local_day,
        count(*) filter (where b.source = 'visitor' and not (b.status = 'expired' and b.confirmed_at is null)) as booked,
        count(*) filter (where b.source = 'visitor' and b.status = 'requested') as requested,
        count(*) filter (where b.source = 'visitor' and b.confirmed_at is not null) as confirmed,
        count(*) filter (where b.source = 'visitor' and b.status in ('cancelled_visitor', 'cancelled_owner')) as cancelled,
        count(*) filter (where b.source = 'visitor' and b.status = 'declined') as declined,
        count(*) filter (where b.status = 'no_show') as no_show,
        count(*) filter (where b.status = 'completed') as completed,
        count(*) filter (where b.source = 'owner') as added
      from public.bookings b
      where b.profile_id = me and (b.created_at at time zone zone)::date between from_day and to_day
      group by 1
    ) d), '[]'::jsonb);
end;
$$;

/** Every booking of the account for the CSV export (Art. 15 and 20), without codes, keys or HMACs. */
create function public.my_booking_export() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('reference', b.reference, 'status', b.status, 'source', b.source,
      'starts_at', b.starts_at, 'ends_at', b.ends_at, 'minutes', b.minutes, 'service_title', b.service_title,
      'price_mode', b.price_mode, 'price_cents', b.price_cents, 'currency', b.currency, 'place_kind', b.place_kind,
      'place_label', b.place_label, 'visitor_name', b.visitor_name, 'visitor_email', b.visitor_email::text,
      'visitor_phone', b.visitor_phone, 'visitor_address', b.visitor_address, 'visitor_note', b.visitor_note,
      'cancel_reason', b.cancel_reason, 'created_at', b.created_at, 'confirmed_at', b.confirmed_at,
      'cancelled_at', b.cancelled_at) order by b.starts_at, b.id), '[]'::jsonb)
  from public.bookings b
  where b.profile_id = public.booking_owner_id();
$$;

-- ── Jobs (pg_cron, as postgres) ─────────────────────────────────────────────────────────────
/**
 * Every minute (ADR §12): lapsed holds → expired, lapsed requests → declined with their e-mail
 * (booking_expire_due, rows `for update skip locked`), confirmed bookings past their end → completed.
 */
create function public.bookings_tick() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
  lapsed integer;
  finished integer := 0;
  b public.bookings;
begin
  lapsed := public.booking_expire_due(null, moment);
  for b in
    select * from public.bookings x where x.status = 'confirmed' and x.ends_at <= moment order by x.ends_at
    for update skip locked
  loop
    update public.bookings x set status = 'completed', updated_at = moment where x.id = b.id;
    update public.booking_notifications n set state = 'superseded', last_error = 'completed', snapshot = '{}'::jsonb, finished_at = moment
      where n.booking_id = b.id and n.state = 'queued' and n.kind = 'reminder';
    insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, b.profile_id, moment, 'system', 'completed');
    finished := finished + 1;
  end loop;
  return jsonb_build_object('lapsed', lapsed, 'completed', finished);
end;
$$;

/**
 * Daily at 03:57 UTC (ADR §12, §17), with the clock of booking_clock(): queued rows past their expiry → expired;
 * snapshots of rows no longer queued emptied; the personal fields of bookings that ended more than retention_days ago
 * (default 90) cleared, with their outbox rows; holds that expired without ever being confirmed deleted after 1 day;
 * cancelled, declined and other expired bookings deleted 30 days after they closed; booking_limits after 1 day; rows
 * without a booking 7 days after they were sent, failed or expired.
 */
create function public.booking_purge() returns jsonb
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
        or b.email_hmac is not null or b.visitor_time_zone is not null);
  update public.bookings b set visitor_name = null, visitor_email = null, visitor_phone = null, visitor_address = null,
      visitor_note = null, cancel_reason = null, email_hmac = null, visitor_time_zone = null, updated_at = moment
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

-- ── Account deletion (ADR §17, EG19) ────────────────────────────────────────────────────────
/**
 * Before a profile goes (every path: delete_my_account, a team deletion, auth.users' cascade): its queued rows are
 * superseded, and every future request or confirmed booking whose visitor had a first e-mail gets one cancellation,
 * unclaimed, written with sequence + 1 in the row and in its snapshot (RFC 5546 wants a CANCEL with a higher SEQUENCE,
 * and the booking itself is about to go). The rows outlive the account (no foreign key on profile_id) and leave with
 * the job; auth.users may already be gone in a cascade, so the snapshot reads it with a left join.
 */
create function public.booking_profile_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
  moment timestamptz := public.booking_clock();
begin
  update public.booking_notifications n set state = 'superseded', last_error = 'account_deleted', snapshot = '{}'::jsonb,
      finished_at = moment
    where n.profile_id = old.id and n.state = 'queued';
  for b in
    select * from public.bookings x
    where x.profile_id = old.id and x.status in ('requested', 'confirmed') and x.starts_at > moment
      and x.visitor_email is not null
    order by x.starts_at
  loop
    if public.booking_mailed(b.id) then
      b.sequence := b.sequence + 1;
      b.status := 'cancelled_owner';
      b.cancelled_at := moment;
      perform public.booking_notify(b, 'cancelled', 'visitor', moment, null, 0, jsonb_build_object('reason', 'account_deleted'));
    end if;
  end loop;
  return old;
end;
$$;
create trigger bookings_cancel_on_account_delete before delete on public.profiles
  for each row execute function public.booking_profile_deleted();

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on function public.bookings_tick(), public.booking_purge(), public.booking_profile_deleted()
  from public, anon, authenticated;
revoke execute on function public.booking_settings_save(jsonb, integer), public.booking_places_save(jsonb, integer),
  public.booking_services_save(jsonb, integer), public.booking_hours_save(jsonb, integer),
  public.booking_overrides_save(date, jsonb, integer), public.booking_time_off_save(jsonb, integer),
  public.booking_time_off_delete(uuid, integer), public.booking_holiday_override_save(date, boolean, integer),
  public.booking_dpa_accept(text), public.booking_health_answer(text), public.booking_notify_email_start(text),
  public.booking_notify_email_confirm(text), public.booking_feed_rotate(), public.booking_owner_add(jsonb),
  public.booking_owner_move(uuid, timestamptz, uuid, uuid, boolean, text), public.booking_owner_cancel(uuid, text),
  public.booking_owner_decide(uuid, boolean, text), public.booking_owner_resend(uuid), public.booking_owner_no_show(uuid),
  public.booking_owner_forget(uuid, boolean), public.my_bookings_state(),
  public.my_bookings(text, text, timestamptz, timestamptz, text), public.my_booking(uuid),
  public.my_booking_notifications(uuid), public.my_booking_stats(date, date), public.my_booking_export()
  from public, anon;
grant execute on function public.booking_settings_save(jsonb, integer), public.booking_places_save(jsonb, integer),
  public.booking_services_save(jsonb, integer), public.booking_hours_save(jsonb, integer),
  public.booking_overrides_save(date, jsonb, integer), public.booking_time_off_save(jsonb, integer),
  public.booking_time_off_delete(uuid, integer), public.booking_holiday_override_save(date, boolean, integer),
  public.booking_dpa_accept(text), public.booking_health_answer(text), public.booking_notify_email_start(text),
  public.booking_notify_email_confirm(text), public.booking_feed_rotate(), public.booking_owner_add(jsonb),
  public.booking_owner_move(uuid, timestamptz, uuid, uuid, boolean, text), public.booking_owner_cancel(uuid, text),
  public.booking_owner_decide(uuid, boolean, text), public.booking_owner_resend(uuid), public.booking_owner_no_show(uuid),
  public.booking_owner_forget(uuid, boolean), public.my_bookings_state(),
  public.my_bookings(text, text, timestamptz, timestamptz, text), public.my_booking(uuid),
  public.my_booking_notifications(uuid), public.my_booking_stats(date, date), public.my_booking_export()
  to authenticated;

-- ── Reserved words (ADR §1) ─────────────────────────────────────────────────────────────────
-- Mirrors RESERVED_USERNAMES in packages/blocks/src/rules.ts (features/account/reserved.test.ts compares them).
insert into public.reserved_usernames (username) values
  ('appointments'), ('booking'), ('bookings'), ('termin'), ('termine')
on conflict do nothing;

/** The blocks with the project at `old_slug` moved to `new_slug`, the old address first in `was` (at most 3). */
create function public.booking_rename_slug_in(blocks jsonb, old_slug text, new_slug text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when t.bl ->> 'type' = 'project' and t.bl ->> 'slug' = old_slug
      then t.bl || jsonb_build_object('slug', new_slug, 'was', (
        select coalesce(jsonb_agg(k.address order by k.ord), '[]'::jsonb)
        from (
          select e.address, e.ord from (
            select old_slug as address, 0::bigint as ord
            union all
            select w.value, w.ordinality
            from jsonb_array_elements_text(case when jsonb_typeof(t.bl -> 'was') = 'array' then t.bl -> 'was' else '[]'::jsonb end)
              with ordinality as w
            where w.value not in (old_slug, new_slug)
          ) e order by e.ord limit 3
        ) k))
      else t.bl end order by t.n), '[]'::jsonb)
  from jsonb_array_elements(blocks) with ordinality as t(bl, n);
$$;

-- The project addresses /<username>/termin and /termine become the booking flow's. A project there moves to the first
-- free <slug>-N (N >= 2) on its page, in the working copy and the published copy alike, with the old address first in
-- `was` (at most 3 kept; the creator path's `was` redirect then leads old links to it, ADR §1). A function, not a
-- one-off block: pgTAP runs it on fixtures, and the owner runs it again after O.7b should a project have taken one of
-- the two addresses between the migration and the deploy of rules.ts. The slug list mirrors BOOKING_SEGMENTS in
-- packages/blocks/src/rules.ts (features/bookings/reserved-slugs.test.ts reads it).
/** Renames every project at a booking address; answers {renamed, pages}. Owner-only (postgres). */
create function public.booking_rename_project_slugs() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  site record;
  working jsonb;
  published jsonb;
  taken text[];
  old_slug text;
  new_slug text;
  suffix integer;
  renamed integer := 0;
  pages integer := 0;
begin
  for site in
    select s.profile_id, s.page as working_page, r.page as published_page
    from public.sites s
    left join public.site_releases r on r.profile_id = s.profile_id
    where exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end) bl
        where bl ->> 'type' = 'project' and bl ->> 'slug' = any (array['termin', 'termine']))
      or exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(r.page -> 'blocks') = 'array' then r.page -> 'blocks' else '[]'::jsonb end) bl
        where bl ->> 'type' = 'project' and bl ->> 'slug' = any (array['termin', 'termine']))
    order by s.profile_id
    for update of s
  loop
    working := site.working_page;
    published := site.published_page;
    -- Every address a project of either copy holds now or held before.
    select coalesce(array_agg(distinct a.address), '{}'::text[]) into taken
      from (
        select bl ->> 'slug' as address
        from jsonb_array_elements(case when jsonb_typeof(working -> 'blocks') = 'array' then working -> 'blocks' else '[]'::jsonb end
          || case when jsonb_typeof(published -> 'blocks') = 'array' then published -> 'blocks' else '[]'::jsonb end) bl
        where bl ->> 'type' = 'project'
        union all
        select w.value
        from jsonb_array_elements(case when jsonb_typeof(working -> 'blocks') = 'array' then working -> 'blocks' else '[]'::jsonb end
          || case when jsonb_typeof(published -> 'blocks') = 'array' then published -> 'blocks' else '[]'::jsonb end) bl
        cross join lateral jsonb_array_elements_text(case when jsonb_typeof(bl -> 'was') = 'array' then bl -> 'was' else '[]'::jsonb end) w
        where bl ->> 'type' = 'project'
      ) a
      where a.address is not null;
    foreach old_slug in array array['termin', 'termine'] loop
      if not exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(working -> 'blocks') = 'array' then working -> 'blocks' else '[]'::jsonb end
          || case when jsonb_typeof(published -> 'blocks') = 'array' then published -> 'blocks' else '[]'::jsonb end) bl
        where bl ->> 'type' = 'project' and bl ->> 'slug' = old_slug) then
        continue;
      end if;
      suffix := 2;
      while (old_slug || '-' || suffix) = any (taken) loop
        suffix := suffix + 1;
      end loop;
      new_slug := old_slug || '-' || suffix;
      taken := taken || new_slug;
      renamed := renamed + 1;
      if jsonb_typeof(working -> 'blocks') = 'array' then
        working := jsonb_set(working, '{blocks}', public.booking_rename_slug_in(working -> 'blocks', old_slug, new_slug));
      end if;
      if jsonb_typeof(published -> 'blocks') = 'array' then
        published := jsonb_set(published, '{blocks}', public.booking_rename_slug_in(published -> 'blocks', old_slug, new_slug));
      end if;
    end loop;
    if working is distinct from site.working_page then
      update public.sites x set page = working where x.profile_id = site.profile_id;
    end if;
    if published is distinct from site.published_page then
      update public.site_releases x set page = published where x.profile_id = site.profile_id;
    end if;
    pages := pages + 1;
  end loop;
  return jsonb_build_object('renamed', renamed, 'pages', pages);
end;
$$;

revoke execute on function public.booking_rename_slug_in(jsonb, text, text), public.booking_rename_project_slugs()
  from public, anon, authenticated, service_role;
do $$
declare
  result jsonb := public.booking_rename_project_slugs();
begin
  raise notice 'bookings: % project addresses renamed on % pages', result ->> 'renamed', result ->> 'pages';
end;
$$;

-- ── Jobs ────────────────────────────────────────────────────────────────────────────────────
-- Every minute: pure SQL, nothing leaves the database. 03:57 UTC: after the other purges (03:17–03:53).
select cron.schedule('linkyo-booking-tick', '* * * * *', 'select public.bookings_tick()');
select cron.schedule('linkyo-booking-purge', '57 3 * * *', 'select public.booking_purge()');
