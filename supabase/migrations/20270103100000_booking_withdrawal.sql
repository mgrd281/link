-- Appointment booking: paid appointments for consumers (ADR 0110; §§ 312g, 312j, 355, 356, 356a, 357a BGB). What was
-- agreed is kept as it was shown, and anybody can withdraw from a contract without an account.
--
-- 1. The offer. A paid option (a fixed price) is offered only while the public legal notice has a phone number and the
--    creator says how to pay (payment_note); free ones as before. Prices that are not fixed ("from", "on request") are no
--    longer saved and no longer offered; a booking that has one keeps it. Each paid option names the visitor's right
--    (booking_services.withdrawal: 'standard' = 14 days, 'leisure' and 'urgent' = § 312g (2) no. 9 and 11 BGB, the last
--    only for a home visit) and carries a digest of everything the page shows of it (`agreed`), which the form sends back:
--    if it differs by then, nothing is booked ('linkyo:changed').
-- 2. booking_agreements: one row per paid booking a visitor made, with the words, the price, the trader and the terms as
--    shown, the consent to begin early in the words that were read, the day of the contract and the end of the right to
--    withdraw. It outlives the booking and goes 13 months after the contract. A later change of the service, the terms or
--    the legal notice touches none of it; a move keeps the agreed price.
-- 3. booking_withdrawals: one row per declaration ("Vertrag widerrufen", § 356a BGB), whether or not it fits a booking.
--    booking_withdraw() takes it, says when it arrived, tells the visitor and the creator by e-mail, and cancels the
--    booking only when it is sure who withdraws from what and the right is open. The visitor's answer never says whether a
--    booking was found. Rows go 13 months after they arrived.
-- 4. team_settings.bookings_stopped: one switch, set in the SQL editor alone, that stops new bookings and moves on every
--    page, while withdrawals, cancellations, "Dein Termin" and the e-mails go on.
--
-- Rights: booking_withdraw for the service role alone; my_booking_withdrawals, my_booking_agreements and
-- booking_withdrawal_done for the signed-in creator, about their own rows; every other new function for nobody. Both
-- tables have row level security, no policy, and select for the service role alone.
--
-- Copied whole, each changed only as its comment says: booking_offer_for, public_page_extras, booking_services_save and
-- booking_for_manage from 20261220100000_bookings.sql; booking_create, booking_owner_decide, booking_visitor_cancel,
-- booking_visitor_reschedule and booking_owner_move from 20261220120000_booking_review.sql; booking_snapshot from
-- 20261222100000_booking_send_review.sql; booking_limit from 20261223100000_booking_calendars.sql; admin_bookings_summary
-- and booking_profile_deleted from 20261225100000_booking_team.sql; my_bookings_state and booking_purge from
-- 20270101100000_booking_ready.sql. All keep signature, security definer, search_path, lock_timeout and grants.
--
-- The web release before this file goes on working with it: a free booking sends what it always sent, and a paid one,
-- which needs `agreed`, is refused with 'linkyo:changed'. New answers have more keys, none is gone. The web release after
-- it needs it.
--
-- It may run while the site is in use: no table is rewritten, and what has to wait goes on once the file is through (well
-- under a second). It takes its tables at the start, in the order in which a deletion of an account and a booking take
-- them: profiles (nobody writes to them until the end: a sign-up or a changed profile waits), booking_services (neither
-- read nor written: creator pages wait), bookings (not written); then the small ones it changes. If a lock is not free
-- within 5 seconds, or the file ends with "deadlock detected", nothing has changed: run it again.
--
-- Tests: supabase/tests/bookings_withdrawal.test.sql; the lists of tables and functions in bookings.test.sql. Never apply
-- it to the hosted project without the founder's go-ahead.
--
-- Rollback (as one transaction, only while no paid booking and no withdrawal exists: afterwards the two tables are proof
-- that has to be kept):
--   begin;
--   set local lock_timeout = '5s';
--   run the fifteen functions' definitions from the files named above again, as "create or replace";
--   drop trigger booking_agreement_follows on public.bookings;
--   drop function public.booking_withdraw(jsonb), public.my_booking_withdrawals(), public.my_booking_agreements(uuid),
--     public.booking_withdrawal_done(uuid, boolean), public.booking_agreement_follows(),
--     public.booking_withdraw_until(timestamptz), public.booking_numbers(text), public.booking_numbered(text[]),
--     public.booking_creators_named(text), public.booking_handle_in(text), public.legal_has_phone(jsonb),
--     public.booking_cutoff_minutes(uuid, uuid),
--     public.booking_withdrawal_mail(public.booking_withdrawals, text, text, text, uuid, uuid, jsonb);
--   drop table public.booking_withdrawals, public.booking_agreements;
--   delete from public.booking_notifications where kind in ('withdrawal', 'owner_withdrawal');
--   delete from public.booking_events where action = 'withdrawn';
--   delete from public.booking_limits where scope like 'withdraw%';
--   put the checks kind_known, bookingless_kinds, action_known and scope_known back as they were before this file;
--   alter table public.booking_services drop column withdrawal;
--   alter table public.team_settings drop column bookings_stopped;
--   commit;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.booking_dpa_acceptances') is null
    or not exists (select 1 from public.booking_dpa_versions v where v.version = '2026-12-25') then
    raise exception 'booking_withdrawal needs 20270102100000_booking_release.sql first (the version 2026-12-25)';
  end if;
  if to_regclass('public.team_settings') is null then
    raise exception 'booking_withdrawal needs the migration that makes public.team_settings first';
  end if;
  if to_regclass('public.booking_agreements') is not null then
    raise exception 'booking_withdrawal: public.booking_agreements exists already';
  end if;
end;
$$;

-- The locks, in the order the header names.
do $$
begin
  lock table public.profiles in share row exclusive mode;
  lock table public.booking_services in access exclusive mode;
  lock table public.bookings in share row exclusive mode;
end;
$$;

-- ── 1. Columns and lists ────────────────────────────────────────────────────────────────────
-- The visitor's right to withdraw from a paid booking of this service, chosen by the creator. The select grant of the
-- table covers it.
alter table public.booking_services add column withdrawal text not null default 'standard'
  constraint withdrawal_known check (withdrawal in ('standard', 'leisure', 'urgent'));

-- Stops every new booking and every move by a visitor (booking_offer_for). Written in the SQL editor alone:
--   update public.team_settings set bookings_stopped = true, updated_at = now();
alter table public.team_settings add column bookings_stopped boolean not null default false;

alter table public.booking_events drop constraint action_known, add constraint action_known check (action in ('created',
  'code_confirmed', 'accepted', 'declined', 'expired', 'moved', 'cancelled', 'no_show', 'completed', 'email_corrected',
  'forgotten', 'resent', 'withdrawn'));
alter table public.booking_notifications
  drop constraint kind_known, drop constraint bookingless_kinds,
  add constraint kind_known check (kind in ('confirmation', 'request_received', 'code', 'updated', 'cancelled', 'declined',
    'reminder', 'link_resend', 'owner_new', 'owner_request', 'owner_changed', 'owner_cancelled', 'notify_email_code',
    'calendar_stale', 'withdrawal', 'owner_withdrawal')),
  add constraint bookingless_kinds check (kind not in ('link_resend', 'notify_email_code', 'calendar_stale', 'withdrawal',
    'owner_withdrawal') or (booking_id is null and dedupe_key is not null));
alter table public.booking_limits drop constraint scope_known, add constraint scope_known check (scope in ('booking_ip',
  'booking_email', 'owner_email', 'link_resend', 'link_resend_ip', 'notify_code', 'manage_code', 'calendar_add',
  'withdraw_ip', 'withdraw_number', 'withdraw_miss', 'withdraw_email', 'withdraw_owner', 'withdraw_unknown'));

-- ── 2. What was agreed ──────────────────────────────────────────────────────────────────────
-- One row per paid booking a visitor made. booking_id has no foreign key: the row outlives the booking.
-- service_description: the service in the creator's words, null where there are none. trader (name, address, phone, email)
-- and terms (policy, paymentNote, cancelUntilMinutes) as the page showed them; early_text: the words beside the box, with
-- the trader's name, exactly where there is a right to withdraw; notice_version: the law's text that was shown.
-- contract_at and withdraw_until come with the first confirmation (booking_agreement_follows).
create table public.booking_agreements (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null constraint booking_agreements_booking_key unique,
  reference text not null constraint booking_agreements_reference_key unique
    constraint reference_format check (reference ~ '^LY-[0-9A-HJKMNP-TV-Z]{6}$'),
  profile_id uuid references public.profiles (id) on delete set null,
  username text not null constraint username_length check (char_length(username) between 1 and 60),
  service_title text not null constraint service_title_length check (char_length(service_title) between 1 and 80),
  service_description text constraint service_description_length check (char_length(service_description) between 1 and 300),
  place text not null constraint place_length check (char_length(place) between 1 and 300),
  minutes integer not null constraint minutes_positive check (minutes > 0),
  price_cents integer not null constraint price_range check (price_cents >= 0),
  currency text not null constraint currency_format check (currency ~ '^[A-Z]{3}$'),
  starts_at timestamptz not null,
  withdrawal text not null constraint withdrawal_known check (withdrawal in ('standard', 'leisure', 'urgent')),
  trader jsonb not null constraint trader_object check (jsonb_typeof(trader) = 'object'),
  terms jsonb not null constraint terms_object check (jsonb_typeof(terms) = 'object'),
  notice_version text constraint notice_with_right check ((withdrawal = 'standard') = (notice_version is not null)),
  early_text text constraint early_text_length check (char_length(early_text) between 1 and 1000),
  early_at timestamptz,
  locale text not null constraint locale_known check (locale in ('de', 'en', 'ar')),
  visitor_name text,
  visitor_email extensions.citext,
  agreed_at timestamptz not null,
  contract_at timestamptz,
  withdraw_until timestamptz,
  withdrawn_at timestamptz,
  constraint early_with_right check ((withdrawal = 'standard') = (early_text is not null)
    and (early_text is null) = (early_at is null)),
  constraint until_with_contract check (withdraw_until is null
    or (withdrawal = 'standard' and contract_at is not null and withdraw_until > contract_at))
);
create index booking_agreements_profile on public.booking_agreements (profile_id, agreed_at);
create index booking_agreements_username on public.booking_agreements (username);
-- public_page_extras asks on every read of a creator page whether a period still runs.
create index booking_agreements_open on public.booking_agreements (profile_id, withdraw_until) where withdrawal = 'standard';

-- ── 3. The declarations ─────────────────────────────────────────────────────────────────────
-- One row per declaration, as typed. sure: it is known who withdraws from which booking; one such row per booking, but for
-- those that changed nothing ('recorded'): a later one for a new day stands beside them.
-- booking_id has no foreign key and stands also where only the number fits. mailed: whether the receipt went to the typed
-- address. name, contract, creator and email are cleared with the creator's account.
create table public.booking_withdrawals (
  id uuid primary key default gen_random_uuid(),
  request_key uuid not null,
  request_hash text not null constraint request_hash_format check (request_hash ~ '^[0-9a-f]{64}$'),
  profile_id uuid references public.profiles (id) on delete set null,
  agreement_id uuid references public.booking_agreements (id) on delete set null,
  booking_id uuid,
  reference text,
  name text constraint name_length check (char_length(name) between 1 and 120),
  contract text constraint contract_length check (char_length(contract) between 1 and 500),
  creator text constraint creator_length check (char_length(creator) between 1 and 200),
  email extensions.citext constraint email_length check (char_length(email::text) <= 254),
  locale text not null constraint locale_known check (locale in ('de', 'en', 'ar')),
  received_at timestamptz not null,
  sure boolean not null,
  outcome text not null constraint outcome_known check (outcome in ('cancelled', 'already', 'recorded', 'unmatched')),
  mailed boolean not null,
  done_at timestamptz,
  constraint booking_withdrawals_once unique (request_key, request_hash),
  constraint sure_has_booking check (not sure or booking_id is not null),
  constraint unmatched_when_unsure check (sure = (outcome <> 'unmatched'))
);
create unique index booking_withdrawals_sure on public.booking_withdrawals (booking_id) where sure and outcome <> 'recorded';
create index booking_withdrawals_booking on public.booking_withdrawals (booking_id);
create index booking_withdrawals_profile on public.booking_withdrawals (profile_id, received_at);
create index booking_withdrawals_agreement on public.booking_withdrawals (agreement_id);

alter table public.booking_agreements enable row level security;
alter table public.booking_withdrawals enable row level security;
revoke all on public.booking_agreements, public.booking_withdrawals from public, anon, authenticated, service_role;
grant select on public.booking_agreements, public.booking_withdrawals to service_role;

-- ── 4. The numbers and the small functions ──────────────────────────────────────────────────
/**
 * Every number of the bookings in SQL (ADR §5, §10, §12, §13, §17), with the calendars' (slice 7): at most 3 calendars
 * and 10 adds a day, a read every 15 minutes (the owner's own at most once a minute), stale after 30 minutes without a
 * good read, the alert after 6 hours, at most 5000 spans, a read window 8 days past the furthest bookable day, and the
 * feed's last 30 days. The withdrawals' (20270103100000): 14 days of right, a day at most 20 declarations of one connection
 * that fit no booking surely, 5 wrong addresses for one number, 20 texts whose numbers do not fit one address, 5 receipts
 * to one address, 10 e-mails to one creator about such declarations and 100 declarations whose form named no active
 * creator; at most 10 numbers are read from one text; the proof stays 13 months.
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
    when 'withdraw_days' then 14
    when 'withdraw_ip_day' then 20
    when 'withdraw_number_day' then 5
    when 'withdraw_miss_day' then 20
    when 'withdraw_text_numbers' then 10
    when 'withdraw_receipt_email_day' then 5
    when 'withdraw_owner_unsure_day' then 10
    when 'withdraw_unknown_day' then 100
    when 'purge_proof_months' then 13
  end;
  if value is null then
    raise exception 'linkyo:unknownLimit' using errcode = 'P0001', detail = coalesce(limit_name, 'null');
  end if;
  return value;
end;
$$;

/** Whether a legal notice carries what a paid offer needs: it is complete, and its phone number has at least 6 digits. */
create function public.legal_has_phone(legal jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select public.legal_is_complete(legal)
    and char_length(regexp_replace(coalesce(legal ->> 'phone', ''), '[^0-9]', '', 'g')) >= 6;
$$;

/**
 * The first moment after the right to withdraw from a contract of `contract_at` has ended: the Berlin day of the contract
 * is not counted (§ 187 (1) BGB), the right ends with the 14th day after it (§ 188 (1)), and with the next working day
 * where that is a Saturday, a Sunday or a public holiday (§ 193). Holidays of all 16 states count, those kept only in
 * parts of one too: where the visitor lives is unknown. The last day people see is the Berlin day before this moment.
 */
create function public.booking_withdraw_until(contract_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  with last as (
    select (contract_at at time zone 'Europe/Berlin')::date + public.booking_limit('withdraw_days') as day
  ),
  holidays as (
    select h.day from last
    cross join unnest(array['DE-BW', 'DE-BY', 'DE-BE', 'DE-BB', 'DE-HB', 'DE-HH', 'DE-HE', 'DE-MV', 'DE-NI', 'DE-NW',
      'DE-RP', 'DE-SL', 'DE-SN', 'DE-ST', 'DE-SH', 'DE-TH']) as state
    cross join lateral public.booking_holidays(state, last.day, last.day + 14) h
  )
  select (min(last.day + n) + 1)::timestamp at time zone 'Europe/Berlin'
  from last cross join generate_series(0, 14) as n
  where extract(isodow from last.day + n) < 6 and last.day + n not in (select h.day from holidays h);
$$;

/**
 * The agreement goes with its booking: the first confirmation (at once, by code or by the creator) is the day of the
 * contract and sets the end of the right to withdraw, once; a move brings the new start; a corrected address the new one.
 * An address that is deleted with the booking's details stays here, with the proof.
 */
create function public.booking_agreement_follows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.booking_agreements a
    set contract_at = coalesce(a.contract_at, new.confirmed_at),
      withdraw_until = coalesce(a.withdraw_until,
        case when a.withdrawal = 'standard' then public.booking_withdraw_until(coalesce(a.contract_at, new.confirmed_at)) end),
      starts_at = new.starts_at,
      visitor_email = coalesce(new.visitor_email, a.visitor_email)
    where a.booking_id = new.id;
  return null;
end;
$$;
create trigger booking_agreement_follows after update of confirmed_at, starts_at, visitor_email on public.bookings
  for each row when (new.confirmed_at is distinct from old.confirmed_at or new.starts_at <> old.starts_at
    or new.visitor_email is distinct from old.visitor_email)
  execute function public.booking_agreement_follows();

/**
 * How long before the start the visitor may still cancel or move: what was agreed for a paid booking, whatever the
 * creator has set since; the settings for any other.
 */
create function public.booking_cutoff_minutes(booking uuid, account uuid) returns integer
language sql stable set search_path = '' as $$
  select coalesce((select (a.terms ->> 'cancelUntilMinutes')::integer from public.booking_agreements a where a.booking_id = booking),
    (select s.cancel_until_minutes from public.booking_settings s where s.profile_id = account), 0);
$$;

/**
 * Every booking number that may stand in a text, read as the forms read one (features/bookings/reference.ts): LY and six
 * characters, in any case, with a dash, spaces or nothing between them, O as 0, I and L as 1; also with Arabic digits.
 * At most withdraw_text_numbers of them: those first that begin a word and have a dash, as our e-mails write them. Whether
 * there is such a booking is for the caller to look up.
 */
create function public.booking_numbers(words text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(f.number order by f.number), '{}'::text[])
  from (
    select 'LY-' || translate(upper(left(c.rest, 6)), 'OIL', '011') as number
    from (
      select regexp_replace(substr(w.line, spot + 2), '[^0-9A-Za-z]', '', 'g') as rest, spot,
        spot = 1 or substr(w.line, spot - 1, 1) !~ '[0-9A-Za-z]' as begins, substr(w.line, spot + 2, 1) ~ '[-–—]' as dashed
      from (select translate(coalesce(words, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') as line) w
      cross join lateral generate_series(1, char_length(w.line) - 7) as spot
      where lower(substr(w.line, spot, 2)) = 'ly'
    ) c
    where char_length(c.rest) >= 6
    group by 1
    order by bool_or(c.begins) desc, bool_or(c.dashed) desc, min(c.spot)
    limit public.booking_limit('withdraw_text_numbers')
  ) f;
$$;

/**
 * What stands behind booking numbers: the agreement, or the booking that has none (free, or entered by the creator).
 * `creator` tells creators apart, those too whose account is gone (profile_id null). email: the visitor's, lower case.
 */
create function public.booking_numbered(numbers text[])
returns table (reference text, agreement_id uuid, booking_id uuid, profile_id uuid, creator text, email text)
language sql stable set search_path = '' as $$
  select a.reference, a.id, a.booking_id, a.profile_id,
      coalesce(a.profile_id::text, a.username || ' ' || lower(coalesce(a.trader ->> 'email', ''))), lower(a.visitor_email::text)
    from public.booking_agreements a
    where a.reference = any (numbers)
  union all
  select b.reference, null, b.id, b.profile_id, b.profile_id::text, lower(b.visitor_email::text)
    from public.bookings b
    where b.reference = any (numbers) and not exists (select 1 from public.booking_agreements a where a.booking_id = b.id);
$$;

/**
 * The creators a page address may mean, one row each: the account that has it now, and those whose paid bookings were made
 * under it. Names are free again at once after a change or a deletion, so more than one row means that nobody can tell. A
 * creator whose account is gone has no profile_id and the newest of the agreements.
 */
create function public.booking_creators_named(handle text) returns table (profile_id uuid, agreement_id uuid)
language sql stable set search_path = '' as $$
  select p.id, null::uuid from public.profiles p where p.username = handle::extensions.citext
  union
  select a.profile_id, null::uuid from public.booking_agreements a where a.username = handle and a.profile_id is not null
  union all
  select null::uuid, (array_agg(a.id order by a.agreed_at desc, a.id))[1] from public.booking_agreements a
    where a.username = handle and a.profile_id is null
    group by lower(coalesce(a.trader ->> 'email', ''));
$$;

/**
 * The page address in what somebody typed as the creator: a name with or without @, or an address on linkyo.app; null for
 * anything else ("the studio in Berlin").
 */
create function public.booking_handle_in(words text) returns text
language sql immutable set search_path = '' as $$
  select case when char_length(h.name) between 3 and 30 and h.name ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' then h.name end
  from (
    select regexp_replace(regexp_replace(lower(trim(words)), '^(https?://)?(www\.)?linkyo\.app/((de|en|ar)/)?', ''),
      '^@|[/?#].*$', '', 'g') as name
  ) h;
$$;

-- ── 5. The offer and the creator's services ─────────────────────────────────────────────────
/**
 * The offer visitors may book from, or null. `shown` is public_page(handle) of the same account: null for an
 * unpublished, unconfirmed, un-onboarded, suspended or team-unpublished page. Null as well while the shown page is
 * paused, the bookings are hidden by the team, bookings are switched off, the live legal notice is incomplete, the
 * AVV acceptance does not count (booking_dpa_ok), the health question is not answered "no", or no active service has
 * an option. Never a video link (only whether the creator sends it); approval per option: place, then service, then
 * settings. Never granted: callers resolve the account and call public_page() themselves.
 *
 * Null too while the team has stopped bookings (team_settings.bookings_stopped). An option is there only while it can be
 * booked: a free one always, one with a fixed price while the shown legal notice has a phone number and the creator says
 * how to pay. A paid option names the visitor's right to withdraw (`withdrawal`; 'urgent' fits only a home visit and is
 * 'standard' elsewhere) and carries `agreed`, a digest of everything the page shows of it: booking_create takes the booking
 * only with the digest of what it would agree to now.
 */
create or replace function public.booking_offer_for(account uuid, shown jsonb, moment timestamptz default null) returns jsonb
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
      'email', shown #>> '{legal,email}', 'phone', shown #>> '{legal,phone}'))
  from public.booking_settings s
  cross join lateral (
    select public.legal_has_phone(shown -> 'legal') and btrim(s.payment_note) <> '' as open
  ) paid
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
          || case when so.price_mode = 'fixed' then jsonb_build_object('withdrawal', r.kind,
            'agreed', left(encode(extensions.digest(jsonb_build_array(v.title, v.description, so.minutes, p.kind, p.label,
              case when p.kind <> 'video' then p.detail end, so.price_cents, v.currency,
              coalesce(p.approval, v.approval, s.approval), r.kind, s.policy, s.payment_note, s.cancel_until_minutes,
              shown #>> '{legal,name}', shown #>> '{legal,address}', shown #>> '{legal,email}',
              shown #>> '{legal,phone}')::text, 'sha256'), 'hex'), 16)) else '{}'::jsonb end
        order by so.position, so.minutes, so.id) as list
      from public.booking_service_options so
      join public.booking_places p on p.id = so.place_id
      cross join lateral (
        select case when v.withdrawal = 'urgent' and p.kind <> 'visit' then 'standard' else v.withdrawal end as kind
      ) r
      where so.service_id = v.id and (so.price_mode = 'free' or (so.price_mode = 'fixed' and paid.open))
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
        where so.place_id = p.id and v.active and (so.price_mode = 'free' or (so.price_mode = 'fixed' and paid.open)))
  ) pl
  where s.profile_id = account
    and shown is not null and jsonb_typeof(shown -> 'page') = 'object'
    and coalesce(shown #> '{page,profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
    and not public.booking_hidden(account)
    and not exists (select 1 from public.team_settings t where t.bookings_stopped)
    and s.enabled
    and public.legal_is_complete(shown -> 'legal')
    and public.booking_dpa_ok(s.dpa_version, coalesce(moment, now()))
    and s.health_answer = 'no'
    and svc.list is not null;
$$;

/**
 * The creator page's one extra read (ADR §4): the account by username and public_page(handle) once; for a page that is
 * not public {feeds: null, offer: null, hours: null, withdraw: false}; otherwise the tour dates exactly as
 * public_event_feeds returns them, the offer and the hours. Called by the page loader only while bookings are switched on.
 * `withdraw`: whether the page shows the way to withdraw from a contract: while it offers something paid, and as long as a
 * right to withdraw from a booking of this account may run, also when the offer is closed. The key is always there: the web
 * server tells by it that this file has run (features/bookings/server/migration.ts).
 */
create or replace function public.public_page_extras(handle text, stale_days integer default 14) returns jsonb
language sql stable security definer set search_path = '' as $$
  with shown as (select public.public_page(handle) as v),
  account as (select p.id from public.profiles p where p.username = lower(trim(handle))::extensions.citext),
  offered as (select public.booking_offer_for(account.id, shown.v) as v from shown cross join account)
  select case
    when shown.v is null or account.id is null then jsonb_build_object('feeds', null, 'offer', null, 'hours', null, 'withdraw', false)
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
      'offer', offered.v,
      'hours', public.booking_hours_for(account.id, shown.v),
      'withdraw', coalesce(jsonb_path_exists(offered.v, '$.services[*].options[*] ? (@.priceMode == "fixed")'), false)
        or exists (select 1 from public.booking_agreements a where a.profile_id = account.id and a.withdrawal = 'standard'
          and (a.withdraw_until is null or a.withdraw_until > public.booking_clock())))
  end
  from shown left join account on true left join offered on true;
$$;

/**
 * Replaces the account's services (at most 20) with their options (1–8 each, a place of the account each): known ids
 * are updated, others inserted, missing ones deleted (bookings keep their copies). Answers {revision, ids}.
 * Each service says which right visitors have to withdraw from a paid booking (`withdrawal`; without it 'standard', the 14
 * days). A price is fixed or free: 'from' and 'on_request' are 'linkyo:invalid', detail 'price'. An option that has such a
 * price already and is sent unchanged stays as it is, not bookable, so the creator can give the services a price one by one.
 */
create or replace function public.booking_services_save(services jsonb, expected_revision integer) returns jsonb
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
      if exists (select 1 from jsonb_array_elements(item -> 'options') x where x ->> 'price_mode' in ('from', 'on_request')
          and not exists (select 1 from public.booking_service_options so
            where so.profile_id = me and so.id::text = lower(x ->> 'id') and so.service_id::text = lower(item ->> 'id')
              and so.price_mode = x ->> 'price_mode' and so.price_cents::text is not distinct from x ->> 'price_cents')) then
        raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'price';
      end if;
      service_row := nullif(item ->> 'id', '')::uuid;
      if service_row is not null and exists (select 1 from public.booking_services v where v.id = service_row and v.profile_id = me) then
        update public.booking_services v set title = trim(item ->> 'title'), description = coalesce(trim(item ->> 'description'), ''),
            currency = coalesce(item ->> 'currency', 'EUR'), buffer_before = coalesce((item ->> 'buffer_before')::integer, 0),
            buffer_after = coalesce((item ->> 'buffer_after')::integer, 0),
            min_notice_minutes = (item ->> 'min_notice_minutes')::integer, max_days_ahead = (item ->> 'max_days_ahead')::integer,
            approval = item ->> 'approval', active = coalesce((item ->> 'active')::boolean, true), position = idx,
            withdrawal = coalesce(item ->> 'withdrawal', 'standard'), updated_at = now()
          where v.id = service_row;
      else
        insert into public.booking_services (profile_id, title, description, currency, buffer_before, buffer_after,
            min_notice_minutes, max_days_ahead, approval, active, position, withdrawal)
          values (me, trim(item ->> 'title'), coalesce(trim(item ->> 'description'), ''), coalesce(item ->> 'currency', 'EUR'),
            coalesce((item ->> 'buffer_before')::integer, 0), coalesce((item ->> 'buffer_after')::integer, 0),
            (item ->> 'min_notice_minutes')::integer, (item ->> 'max_days_ahead')::integer, item ->> 'approval',
            coalesce((item ->> 'active')::boolean, true), idx, coalesce(item ->> 'withdrawal', 'standard'))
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
 * The bookings place's state (ADR §14; Home's card reads `next`). dpa.graceUntil: until when an earlier version that was
 * accepted still counts (booking_dpa_until), null for the newest and for one that counts no longer.
 *
 * reasons, besides those of before: 'stopped' while the team has stopped bookings; 'phone' and 'payment' when there are
 * services, none of them free, and only the phone number in the legal notice or the words on how to pay are missing.
 * paid: whether visitors can book something paid now, and what an active paid option still waits for: 'phone', 'payment'
 * or null (also null while the legal notice itself is unfinished, which 'legal' says).
 */
create or replace function public.my_bookings_state() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  handle text;
  shown jsonb;
  newest public.booking_dpa_versions;
  reasons text[] := '{}'::text[];
  moment timestamptz := now();
  -- The card's window reads the bookings' own clock, as the slots and the cut-offs do (a test fixes it).
  clock timestamptz := public.booking_clock();
  offer jsonb;
  notice jsonb;
  has_free boolean;
  has_paid boolean;
  paid_lacks text[] := '{}'::text[];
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
  if exists (select 1 from public.team_settings t where t.bookings_stopped) then
    reasons := reasons || 'stopped'::text;
  end if;
  notice := coalesce(shown -> 'legal', (select si.legal from public.sites si where si.profile_id = me));
  if not public.legal_is_complete(notice) then
    reasons := reasons || 'legal'::text;
  end if;
  if not public.booking_dpa_ok(s.dpa_version, moment) then
    reasons := reasons || 'dpa'::text;
  end if;
  if s.health_answer is distinct from 'no' then
    reasons := reasons || 'health'::text;
  end if;
  select coalesce(bool_or(so.price_mode = 'free'), false), coalesce(bool_or(so.price_mode = 'fixed'), false)
    into has_free, has_paid
    from public.booking_services v join public.booking_service_options so on so.service_id = v.id
    where v.profile_id = me and v.active;
  if has_paid and public.legal_is_complete(notice) and not public.legal_has_phone(notice) then
    paid_lacks := paid_lacks || 'phone'::text;
  end if;
  if has_paid and btrim(s.payment_note) = '' then
    paid_lacks := paid_lacks || 'payment'::text;
  end if;
  if not has_free and not has_paid then
    reasons := reasons || 'services'::text;
  elsif not has_free then
    reasons := reasons || paid_lacks;
  end if;
  offer := public.booking_offer_for(me, shown, moment);
  return jsonb_build_object(
    'settings', case when s.profile_id is not null then to_jsonb(s) - 'notify_code_hash' - 'notify_code_tries'
      - 'notify_code_expires_at' - 'feed_token_hash' || jsonb_build_object('feed', s.feed_token_hash is not null) end,
    'open', offer is not null,
    'reasons', to_jsonb(reasons),
    'paid', jsonb_build_object(
      'open', coalesce(jsonb_path_exists(offer, '$.services[*].options[*] ? (@.priceMode == "fixed")'), false),
      'reason', paid_lacks[1]),
    'dpa', jsonb_build_object('accepted', s.dpa_version, 'newest', newest.version, 'ok', public.booking_dpa_ok(s.dpa_version, moment),
      'graceUntil', case when public.booking_dpa_ok(s.dpa_version, moment)
        then nullif(public.booking_dpa_until(s.dpa_version, moment), 'infinity'::timestamptz) end),
    'notifyEmail', jsonb_build_object('address', s.notify_email::text, 'verified', s.notify_email_verified_at is not null,
      'codePending', coalesce(s.notify_code_expires_at > moment, false)),
    'counts', (
      select jsonb_build_object(
        'requested', count(*) filter (where b.status = 'requested'),
        'upcoming', count(*) filter (where b.status in ('requested', 'confirmed') and b.ends_at > moment),
        'flagged', count(*) filter (where b.flagged and b.status in ('requested', 'confirmed') and b.ends_at > moment),
        'holds', count(*) filter (where b.status = 'pending_code'))
      from public.bookings b where b.profile_id = me),
    'next', (
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'reference', n.reference, 'status', n.status,
          'starts_at', n.starts_at, 'ends_at', n.ends_at, 'minutes', n.minutes, 'service_title', n.service_title,
          'place_kind', n.place_kind, 'visitor_name', n.visitor_name) order by n.starts_at, n.id), '[]'::jsonb)
      from (select b.* from public.bookings b
        where b.profile_id = me and b.status in ('requested', 'confirmed') and b.ends_at > clock
          and b.starts_at < clock + interval '7 days'
        order by b.starts_at, b.id limit 2) n));
end;
$$;

-- ── 6. Booking, deciding, moving, and what the e-mails and the visitor's page say ───────────
/**
 * What a mail needs if the booking or the account is gone: the booking as copied, the visitor's details and the
 * creator's name, zone, language, address for owner mail (notify_email only once verified, else the account's) and
 * legal contact. Read only by the server's sender; never by an owner (my_booking_notifications leaves it out).
 * B5 review F3: the creator's copy of a cancellation the visitor made carries the reason they gave (visitorReason),
 * which the manage page promises the creator sees.
 * A visitor's e-mail about a paid booking carries what was agreed (`agreement`, from booking_agreements by the booking's
 * id), so a confirmation that is sent again says the same as the first; cancelUntilMinutes is the agreed one then too.
 */
create or replace function public.booking_snapshot(b public.bookings, mail_kind text, mail_to text) returns jsonb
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
        'policy', s.policy, 'paymentNote', s.payment_note, 'cancelUntilMinutes', public.booking_cutoff_minutes(b.id, b.profile_id),
        'legal', case when public.legal_is_complete(si.legal) then jsonb_build_object('name', si.legal ->> 'name',
          'address', si.legal ->> 'address', 'email', si.legal ->> 'email') end)
      from public.profiles p
      left join public.booking_settings s on s.profile_id = p.id
      left join public.sites si on si.profile_id = p.id
      left join public.site_releases r on r.profile_id = p.id
      left join auth.users u on u.id = p.id
      where p.id = b.profile_id))
    || case when mail_kind = 'owner_cancelled' and b.status = 'cancelled_visitor' and b.cancel_reason is not null
      then jsonb_build_object('visitorReason', b.cancel_reason) else '{}'::jsonb end
    || coalesce((
      select jsonb_build_object('agreement', jsonb_build_object('username', a.username, 'description', a.service_description,
        'withdrawal', a.withdrawal, 'priceCents', a.price_cents, 'currency', a.currency, 'trader', a.trader, 'terms', a.terms, 'earlyText', a.early_text,
        'earlyAt', a.early_at, 'contractAt', a.contract_at, 'withdrawUntil', a.withdraw_until, 'withdrawnAt', a.withdrawn_at))
      from public.booking_agreements a
      where a.booking_id = b.id and mail_to = 'visitor'), '{}'::jsonb);
$$;

/**
 * The visitor's own booking for the manage page, after the route verified the token or code; a version that moved on
 * answers null. The video link only once confirmed. cancel_until: the agreed cut-off of a paid booking. `agreement` of a paid booking: which right there is to withdraw, since
 * when there is a contract, the first moment after the right has ended, and when it was used; null for any other booking.
 */
create or replace function public.booking_for_manage(manage_id uuid, manage_version smallint) returns jsonb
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
    'cancel_until', b.starts_at - make_interval(mins => public.booking_cutoff_minutes(b.id, b.profile_id)),
    'account', jsonb_build_object('username', p.username::text,
      'display_name', coalesce(r.page, si.page) #>> '{profile,displayName}', 'time_zone', s.time_zone,
      'policy', s.policy, 'payment_note', s.payment_note,
      'legal', case when public.legal_is_complete(si.legal) then jsonb_build_object('name', si.legal ->> 'name',
        'address', si.legal ->> 'address', 'email', si.legal ->> 'email', 'phone', si.legal ->> 'phone') end),
    'agreement', (
      select jsonb_build_object('withdrawal', a.withdrawal, 'contract_at', a.contract_at, 'withdraw_until', a.withdraw_until,
        'withdrawn_at', a.withdrawn_at)
      from public.booking_agreements a where a.booking_id = b.id))
  from public.bookings b
  join public.profiles p on p.id = b.profile_id
  left join public.booking_settings s on s.profile_id = b.profile_id
  left join public.sites si on si.profile_id = b.profile_id
  left join public.site_releases r on r.profile_id = b.profile_id
  where b.id = manage_id and b.token_version = manage_version;
$$;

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
 *
 * Only what the offer holds at this moment can be booked (else 'linkyo:option'). A paid option needs `agreed`, the digest
 * the offer gave it: missing or another one, because a price, a condition or the legal notice has changed since, is
 * 'linkyo:changed'. Where there is a right to withdraw it needs `early_text` too, the words the visitor agreed to beside
 * the box, with the literal {name} where the name of the legal notice goes ('linkyo:invalid', detail 'early'). A paid
 * booking writes its booking_agreements row before its e-mails, a hold's too, so the first one already says what was agreed.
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
  offer jsonb;
  chosen jsonb;
  in_early text := nullif(trim(input ->> 'early_text'), '');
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
  offer := public.booking_offer_for(account, public.public_page(handle), moment);
  if s.profile_id is null or offer is null then
    raise exception 'linkyo:unavailable' using errcode = 'P0001';
  end if;
  -- 6. The option: duration, place and price come from the rows, never from the client.
  select so.id, so.service_id, so.minutes, so.price_mode, so.price_cents, v.title, v.description, v.currency, v.active,
      v.buffer_before, v.buffer_after, coalesce(p.approval, v.approval, s.approval) as approval, p.kind, p.label, p.detail,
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
  -- What was seen is what is agreed: the option as the offer has it now, and for a paid one the digest the page was given.
  chosen := jsonb_path_query_first(offer, '$.services[*].options[*] ? (@.id == $id)', jsonb_build_object('id', o.id));
  if chosen is null then
    raise exception 'linkyo:option' using errcode = 'P0001';
  end if;
  if chosen ->> 'priceMode' = 'fixed' then
    if input ->> 'agreed' is distinct from chosen ->> 'agreed' then
      raise exception 'linkyo:changed' using errcode = 'P0001';
    end if;
    if chosen ->> 'withdrawal' = 'standard' then
      in_early := replace(in_early, '{name}', offer #>> '{legal,name}');
      if in_early is null or char_length(in_early) > 1000 then
        raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'early';
      end if;
    else
      in_early := null;
    end if;
  end if;
  -- The fields the settings and the place ask for.
  if in_name is null or char_length(in_name) > 80 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'name';
  end if;
  if in_email is null or char_length(in_email) > 254
    or in_email !~ '^[^\s[:cntrl:]@<>"(),;:\\\[\]]+@[^\s[:cntrl:]@<>"(),;:\\\[\]]+\.[^\s[:cntrl:]@<>"(),;:\\\[\]]{2,}$' then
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
      if chosen ->> 'priceMode' = 'fixed' then
        insert into public.booking_agreements (booking_id, reference, profile_id, username, service_title,
            service_description, place, minutes, price_cents, currency, starts_at, withdrawal, trader, terms, notice_version,
            early_text, early_at, locale, visitor_name, visitor_email, agreed_at, contract_at, withdraw_until)
          values (b.id, b.reference, account, handle, b.service_title, nullif(o.description, ''),
            concat_ws(', ', b.place_label, case when b.place_kind <> 'video' then nullif(b.place_detail, '') end), b.minutes,
            b.price_cents, b.currency, b.starts_at, chosen ->> 'withdrawal',
            jsonb_build_object('name', offer #> '{legal,name}', 'address', offer #> '{legal,address}',
              'phone', offer #> '{legal,phone}', 'email', offer #> '{legal,email}'),
            jsonb_build_object('policy', s.policy, 'paymentNote', s.payment_note, 'cancelUntilMinutes', s.cancel_until_minutes),
            -- The version of the law's notice the page shows (NOTICE_VERSION in features/legal/visitor-withdrawal.ts).
            case when chosen ->> 'withdrawal' = 'standard' then '2026-06-19' end,
            in_early, case when in_early is not null then moment end, in_locale, b.visitor_name, b.visitor_email, moment,
            b.confirmed_at,
            case when chosen ->> 'withdrawal' = 'standard' then public.booking_withdraw_until(b.confirmed_at) end);
      end if;
      exit;
    exception
      when unique_violation then
        get stacked diagnostics violated = constraint_name;
        -- A number of a booking that is gone may still stand in an agreement: that is a collision too.
        if violated is null or violated not in ('bookings_reference_key', 'booking_agreements_reference_key') or attempt = 5 then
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
 * Annehmen / Ablehnen of a request (ADR §5 "The tick and the owner's decision cannot both win"): the settings lock,
 * then the row lock (waiting for a tick that holds it), then one conditional update `where status = 'requested' and
 * expires_at > booking_clock()`. Zero rows answer {decided: false, expired} and send nothing, so the visitor gets
 * exactly one e-mail whichever wins. Accepting writes the confirmation and the reminders, declining the decline (with
 * the optional message), both unclaimed. The visitor's mail counts against the address's cap across Linkyo
 * (booking_mail_take): over it the decision stands without one (mailed: false).
 * Accepting a paid booking always writes its confirmation, over the cap too: it brings the contract, the notice on the
 * right to withdraw and the consent to begin early, which the visitor must have before the service (§ 312f (2) BGB).
 */
create or replace function public.booking_owner_decide(account uuid, booking uuid, accept boolean, message text default null)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_of(account);
  b public.bookings;
  moment timestamptz;
  note_text text := nullif(trim(coalesce(message, '')), '');
  notes jsonb := '[]'::jsonb;
  mail_free boolean;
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
    mail_free := public.booking_mail_take(b.email_global_hmac, me, b.id, moment);
    if mail_free or (accept and exists (select 1 from public.booking_agreements a where a.booking_id = b.id)) then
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
 * The visitor cancels (or withdraws a request) until cancel_until_minutes before the start: cancelled_visitor,
 * sequence + 1, the reason kept (personal, purged with the rest), reminders superseded, the visitor's and the owner's
 * mails claimed. A retried key answers the state. For a paid booking the cut-off is the one that was agreed.
 */
create or replace function public.booking_visitor_cancel(manage_id uuid, manage_version smallint, reason text, request_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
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
  perform 1 from public.booking_settings x where x.profile_id = account for update;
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
  if moment > b.starts_at - make_interval(mins => public.booking_cutoff_minutes(b.id, b.profile_id)) then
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
 * rewritten, both mails claimed. A paid booking keeps what was agreed: service, price, currency and cut-off stay the
 * booking's, and an option that has another duration or service by now is 'linkyo:option'.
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
  if moment > b.starts_at - make_interval(mins => public.booking_cutoff_minutes(b.id, b.profile_id)) then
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
  if exists (select 1 from public.booking_agreements a where a.booking_id = b.id) then
    if o.minutes <> b.minutes or o.service_id is distinct from b.service_id then
      raise exception 'linkyo:option' using errcode = 'P0001';
    end if;
    o.title := b.service_title;
    o.price_mode := b.price_mode;
    o.price_cents := b.price_cents;
    o.currency := b.currency;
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

/**
 * The creator moves a booking (ADR §5 "Moves"): the visitor's steps with the booking itself left out, but only the
 * overlap and the buffers are hard; the rest come back as warnings unless `override`. No cut-off, and `reschedules`
 * stays: the creator's moves never use up the visitor's. The key and its hash (by default SHA-256 of the UTC minute and
 * the option) go into booking_events as the visitor's do. sequence + 1, reminders rewritten, the visitor's 'updated'
 * mail unclaimed (only for a visitor who had a first e-mail). The visitor's mail counts against the address's cap
 * across Linkyo (booking_mail_take): over it the change is saved without one (mailed: false).
 * A paid booking a visitor made keeps what was agreed: service, price and currency stay the booking's; another duration or
 * another service is 'linkyo:agreed'.
 */
create or replace function public.booking_owner_move(account uuid, booking uuid, move_to timestamptz, move_option uuid,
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
  if exists (select 1 from public.booking_agreements a where a.booking_id = b.id) then
    if o.minutes <> b.minutes or o.service_id is distinct from b.service_id then
      raise exception 'linkyo:agreed' using errcode = 'P0001';
    end if;
    o.title := b.service_title;
    o.price_mode := b.price_mode;
    o.price_cents := b.price_cents;
    o.currency := b.currency;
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

-- ── 7. The withdrawal ───────────────────────────────────────────────────────────────────────
/**
 * One e-mail about a declaration, claimed by the caller (a first send, as booking_notify makes them) and due now; the job
 * tries for 7 days. No booking hangs on it, so forgetting and purging the booking leave it alone; dedupe_key
 * `withdrawal:<declaration>:<part>` keeps it single. Answers the entry of `notifications`.
 */
create function public.booking_withdrawal_mail(d public.booking_withdrawals, part text, mail_kind text, mail_to text,
  account uuid, mail_claim uuid, content jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
  row_id uuid;
begin
  insert into public.booking_notifications (booking_id, profile_id, kind, recipient, dedupe_key, due_at, expires_at, claim,
      claimed_until, snapshot, created_at)
    values (null, coalesce(account, '00000000-0000-0000-0000-000000000000'::uuid), mail_kind, mail_to,
      'withdrawal:' || d.id || ':' || part, moment, moment + interval '168 hours', mail_claim,
      moment + make_interval(secs => public.booking_limit('first_send_lease_seconds')),
      jsonb_build_object('kind', mail_kind, 'recipient', mail_to) || content, moment)
    returning id into row_id;
  return jsonb_build_object('id', row_id, 'kind', mail_kind, 'recipient', mail_to);
end;
$$;

/**
 * Takes one declaration of withdrawal (§ 356a BGB): "Vertrag widerrufen" on /termin, without an account. The arrival is
 * the first thing this function reads; it is what the page and the e-mails say and what the end of the right is held
 * against. How a booking stands is read under the account's lock (profile, settings, booking: the order of every writer),
 * so a move, an acceptance or a cancellation in the same moment comes before or after, never in between.
 *
 * Input: key (uuid) and hash (SHA-256 of the fields): the same pair answers as the first time and writes nothing, another
 * hash under the same key is a new declaration; name (1-120), contract (1-500: which booking, in the visitor's words),
 * creator (up to 200, optional: whom, in the visitor's words), creator_handle (optional: the page name the server reads in
 * `creator` where that is an address on a host this file does not know), handle (the page address the form was opened for;
 * read only without `creator`), email, locale, manage_id and manage_version (from a checked personal link), ip_key,
 * email_key (the address's HMAC under the global subkey). 'linkyo:invalid', detail the field.
 *
 * Sure is a declaration that comes with the personal link and names no other booking, or that names exactly one booking
 * and has its address. After withdraw_number_day wrong addresses for a number, or withdraw_miss_day texts from one
 * connection with one address and no number of its bookings, on one day nothing is sure by the number (there: from that
 * connection with that address). Everything else is not sure: it is kept and passed on in the visitor's words, and no
 * booking changes.
 *
 * A sure one ends a hold and cancels a request or a confirmed booking whose right to withdraw is open and whose start lies
 * ahead: the time is free again, without the creator's cut-off, the e-mails that wait are superseded, and the two e-mails
 * of the withdrawal say it. Otherwise the booking stays as it is ('already': it was over by another way; 'recorded':
 * whether the withdrawal is valid is for the two to settle). One sure declaration per booking: a second one gets the first
 * one's answer, unless the first was only 'recorded' and the booking could be cancelled now, because it has been moved to
 * a new day.
 *
 * Not sure, it goes to the creator of the bookings it names if that is one, else to the one the page address leads to
 * (booking_creators_named), else to nobody ("unknownCreator": the server fills in who receives it).
 *
 * Limits a day, for what is not sure alone: withdraw_ip_day per connection, withdraw_unknown_day for all whose page
 * address leads to no active creator; whether a number was found plays no part, so the answer does not tell. There it is
 * {"limit": "withdraw"} and the declaration is not kept. It is an answer, no error, so the wrong address or number that
 * came with it stays counted. withdraw_receipt_email_day receipts go to one
 * address (mailed: false beyond; the booking's own address always gets its receipt), withdraw_owner_unsure_day e-mails to
 * one creator, the last with `last`.
 *
 * An account that is deleted in the same moment, or a lock held longer than 3 s, is SQLSTATE 55P03 with nothing written:
 * the caller asks again, and finds the account gone.
 *
 * Answers {id, receivedAt, name, contract, creator, email, mailed, state, named, contact, claim, notifications}. state only
 * with the personal link: 'cancelled', 'stays' (that booking is live and ahead) or null. named: whether the page address
 * alone leads to one creator. contact {name, email, phone}: with the link the trader of the agreement, else the public
 * legal notice of the creator named, or null. Nothing in it says whether a booking was found.
 */
create function public.booking_withdraw(input jsonb) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  received timestamptz := public.booking_clock();
  day_start timestamptz := public.booking_day_start(received);
  in_key uuid;
  in_hash text := input ->> 'hash';
  in_name text := nullif(trim(input ->> 'name'), '');
  in_contract text := nullif(trim(input ->> 'contract'), '');
  in_creator text := nullif(trim(input ->> 'creator'), '');
  in_email text := nullif(lower(trim(input ->> 'email')), '');
  in_locale text := case when input ->> 'locale' in ('de', 'en', 'ar') then input ->> 'locale' else 'de' end;
  ip_key text := nullif(input ->> 'ip_key', '');
  email_key text := input ->> 'email_key';
  link_id uuid;
  link_version smallint;
  by_link boolean := false;
  linked public.bookings;
  written text[];
  numbers text[];
  miss_key text;
  misses integer;
  hit record;
  hits integer := 0;
  fitting integer := 0;
  tries integer;
  sure boolean := false;
  target uuid;
  account uuid;
  account_status text;
  form_status text;
  gone uuid;
  creators integer;
  named boolean;
  named_account uuid;
  named_gone uuid;
  moment timestamptz;
  b public.bookings;
  g public.booking_agreements;
  d public.booking_withdrawals;
  ends boolean := false;
  fresh boolean := false;
  outcome text := 'unmatched';
  finished timestamptz;
  booked_email text;
  mailed boolean;
  sent integer;
  notice jsonb;
  contact jsonb;
  declared jsonb;
  receiver jsonb;
  content jsonb;
  first_claim uuid := gen_random_uuid();
  notes jsonb := '[]'::jsonb;
begin
  begin
    in_key := (input ->> 'key')::uuid;
    link_id := nullif(input ->> 'manage_id', '')::uuid;
    link_version := nullif(input ->> 'manage_version', '')::smallint;
  exception when others then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end;
  if in_key is null or coalesce(in_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(email_key, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'input';
  end if;
  if in_name is null or char_length(in_name) > 120 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'name';
  end if;
  if in_contract is null or char_length(in_contract) > 500 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'contract';
  end if;
  if char_length(in_creator) > 200 then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'creator';
  end if;
  if in_email is null or char_length(in_email) > 254
    or in_email !~ '^[^\s[:cntrl:]@<>"(),;:\\\[\]]+@[^\s[:cntrl:]@<>"(),;:\\\[\]]+\.[^\s[:cntrl:]@<>"(),;:\\\[\]]{2,}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'email';
  end if;

  -- Whom the page address alone leads to, and what the personal link opens: the answer needs both, a repeated one too.
  select count(*), (array_agg(c.profile_id))[1], (array_agg(c.agreement_id))[1] into creators, named_account, named_gone
    from public.booking_creators_named(public.booking_handle_in(
      coalesce(case when in_creator is not null then nullif(input ->> 'creator_handle', '') end, in_creator, input ->> 'handle'))) c;
  named := creators = 1;
  if link_id is not null then
    select * into linked from public.bookings x where x.id = link_id and x.token_version = link_version;
    by_link := linked.id is not null;
  end if;

  select null::text as reference, null::uuid as agreement_id, null::uuid as booking_id, null::uuid as profile_id into hit;

  -- 1. The same form sent twice waits for itself here, and finds its first answer.
  perform pg_advisory_xact_lock(hashtextextended('booking_withdraw:key:' || in_key, 0));
  select * into d from public.booking_withdrawals w where w.request_key = in_key and w.request_hash = in_hash;

  if d.id is null then
    -- 2. The bookings the text names, and whether it is sure whose declaration this is.
    written := public.booking_numbers(in_contract);
    numbers := array(select distinct f.reference from public.booking_numbered(written) f);
    if by_link and not exists (select 1 from unnest(numbers) as n where n <> linked.reference) then
      sure := true;
      target := linked.id;
      account := linked.profile_id;
    elsif cardinality(written) > 0 then
      -- Tries from one connection with one address wait for each other, and so do those for one number: their counts hold.
      -- The connection is part of it, so nobody uses up the tries of an address that is not theirs.
      miss_key := coalesce(ip_key, '-') || ':' || email_key;
      perform pg_advisory_xact_lock(hashtextextended('booking_withdraw:miss:' || miss_key, 0));
      select count(*) into misses from public.booking_limits l
        where l.scope = 'withdraw_miss' and l.key = miss_key and l.at >= day_start;
      if cardinality(numbers) = 1 then
        perform pg_advisory_xact_lock(hashtextextended('booking_withdraw:number:' || numbers[1], 0));
        select count(*) into tries from public.booking_limits l
          where l.scope = 'withdraw_number' and l.key = numbers[1] and l.at >= day_start;
        select count(*), count(*) filter (where f.email = in_email) into hits, fitting from public.booking_numbered(numbers) f;
        select f.reference, f.agreement_id, f.booking_id, f.profile_id into hit from public.booking_numbered(numbers) f
          order by (f.email = in_email) desc nulls last, f.agreement_id nulls last limit 1;
        if fitting = 0 then
          if tries < public.booking_limit('withdraw_number_day') then
            insert into public.booking_limits (key, scope, at) values (numbers[1], 'withdraw_number', received);
          end if;
        elsif fitting = 1 and tries < public.booking_limit('withdraw_number_day')
          and misses < public.booking_limit('withdraw_miss_day') then
          sure := true;
          target := hit.booking_id;
          account := hit.profile_id;
        end if;
      end if;
      if not sure and misses < public.booking_limit('withdraw_miss_day') then
        insert into public.booking_limits (key, scope, at) values (miss_key, 'withdraw_miss', received);
      end if;
    end if;

    -- 3. The lock of every write of the account, for a sure one alone. What made it sure is looked at again under it.
    if sure then
      perform 1 from public.profiles p where p.id = account for key share;
      if not found then
        raise exception 'linkyo:again' using errcode = '55P03';
      end if;
      perform 1 from public.booking_settings x where x.profile_id = account for update;
      moment := public.booking_clock();
      select * into b from public.bookings x where x.id = target for update;
      select * into g from public.booking_agreements a where a.booking_id = target for update;
      booked_email := lower(coalesce(g.visitor_email, b.visitor_email)::text);
      if by_link and target = linked.id then
        sure := b.id is not null and b.token_version = link_version;
        by_link := sure;
      else
        sure := booked_email is not distinct from in_email;
      end if;
    end if;
    if sure then
      -- What this declaration would end now; an earlier one that ended nothing does not stand in its way.
      ends := b.status = 'pending_code' or b.status in ('requested', 'confirmed') and g.withdrawal = 'standard'
        and (g.withdraw_until is null or g.withdraw_until > received) and b.starts_at > received;
      select * into d from public.booking_withdrawals w
        where w.booking_id = target and w.sure and not (w.outcome = 'recorded' and coalesce(ends, false))
        order by w.received_at desc, w.id limit 1;
    end if;
  end if;

  if d.id is null then
    if sure then
      -- 4. What it does to the booking.
      if b.status = 'pending_code' then
        -- As "Andere E-Mail-Adresse" ends a hold (booking_code, 'release'): no code brings it back. The creator never
        -- heard of it.
        outcome := 'cancelled';
        finished := received;
        update public.bookings x set status = 'expired', hold_code_hash = null, updated_at = moment
          where x.id = b.id returning * into b;
        insert into public.booking_events (booking_id, profile_id, at, actor, action)
          values (b.id, account, moment, 'visitor', 'expired');
        update public.booking_notifications n set state = 'superseded', last_error = 'lapsed', snapshot = '{}'::jsonb,
            finished_at = moment
          where n.booking_id = b.id and n.state = 'queued';
      elsif ends then
        -- As booking_visitor_cancel, without the creator's cut-off and without its two e-mails.
        outcome := 'cancelled';
        update public.bookings x set status = 'cancelled_visitor', sequence = x.sequence + 1, cancelled_at = moment,
            expires_at = null, updated_at = moment
          where x.id = b.id returning * into b;
        insert into public.booking_events (booking_id, profile_id, at, actor, action, old_starts_at)
          values (b.id, account, moment, 'visitor', 'cancelled', b.starts_at);
        update public.booking_notifications n set state = 'superseded', last_error = 'cancelled', snapshot = '{}'::jsonb,
            finished_at = moment
          where n.booking_id = b.id and n.state = 'queued';
      elsif b.id is null or b.status in ('cancelled_visitor', 'cancelled_owner', 'declined', 'expired') then
        outcome := 'already';
      else
        outcome := 'recorded';
      end if;
      -- The first declaration's day, until one ends the booking: the days to pay back run from that one.
      update public.booking_agreements a set withdrawn_at = received
        where a.id = g.id and (a.withdrawn_at is null or outcome = 'cancelled');
      if b.id is not null then
        insert into public.booking_events (booking_id, profile_id, at, actor, action)
          values (b.id, account, moment, 'visitor', 'withdrawn');
      end if;
    else
      -- 5. For whom: the one creator of the bookings it names, else the one the page address leads to, else nobody.
      select count(distinct f.creator), (array_agg(f.profile_id))[1],
          (array_agg(f.agreement_id order by f.agreement_id) filter (where f.profile_id is null))[1]
        into creators, account, gone
        from public.booking_numbered(numbers) f;
      if creators <> 1 then
        account := case when named then named_account end;
        gone := case when named then named_gone end;
      end if;
      if account is not null then
        -- Held until the end, so the declaration never names an account that is being deleted.
        perform 1 from public.profiles p where p.id = account for key share;
        if not found then
          raise exception 'linkyo:again' using errcode = '55P03';
        end if;
      end if;
      -- By the page address alone: a count that went by the number would tell whether there is a booking with it.
      select p.status::text into form_status from public.profiles p where named and p.id = named_account;
      if ip_key is not null and (select count(*) from public.booking_limits l
          where l.scope = 'withdraw_ip' and l.key = ip_key and l.at >= day_start) >= public.booking_limit('withdraw_ip_day')
        or form_status is distinct from 'active' and (select count(*) from public.booking_limits l
          where l.scope = 'withdraw_unknown' and l.key = 'all' and l.at >= day_start)
          >= public.booking_limit('withdraw_unknown_day') then
        return jsonb_build_object('limit', 'withdraw');
      end if;
      if ip_key is not null then
        insert into public.booking_limits (key, profile_id, scope, at) values (ip_key, account, 'withdraw_ip', received);
      end if;
      if form_status is distinct from 'active' then
        insert into public.booking_limits (key, profile_id, scope, at) values ('all', account, 'withdraw_unknown', received);
      end if;
      b := null;
      g := null;
      if gone is not null then
        select * into g from public.booking_agreements a where a.id = gone;
      end if;
    end if;

    -- 6. The declaration, with whether its receipt goes to the address typed.
    mailed := sure and booked_email is not distinct from in_email;
    if not mailed and (select count(*) from public.booking_limits l where l.scope = 'withdraw_email' and l.key = email_key
        and l.at >= day_start) < public.booking_limit('withdraw_receipt_email_day') then
      mailed := true;
      insert into public.booking_limits (key, profile_id, scope, at) values (email_key, account, 'withdraw_email', received);
    end if;
    -- What the job deletes in this moment is no longer pointed at.
    select a.id into hit.agreement_id from public.booking_agreements a where a.id = hit.agreement_id for key share;
    insert into public.booking_withdrawals (request_key, request_hash, profile_id, agreement_id, booking_id, reference, name,
        contract, creator, email, locale, received_at, sure, outcome, mailed, done_at)
      values (in_key, in_hash, account, case when sure then g.id when hits = 1 then hit.agreement_id end,
        case when sure then target when hits = 1 then hit.booking_id end,
        case when sure then coalesce(g.reference, b.reference) when hits = 1 then hit.reference end, in_name, in_contract,
        in_creator, in_email, in_locale, received, sure, outcome, mailed, finished)
      returning * into d;
    fresh := true;
  end if;

  -- 7. Whom the visitor can turn to: nothing here tells more than the link or the page address does.
  if by_link then
    select jsonb_build_object('name', a.trader -> 'name', 'email', a.trader -> 'email', 'phone', a.trader -> 'phone')
      into contact from public.booking_agreements a where a.booking_id = linked.id;
  end if;
  if contact is null and (by_link or named) then
    select public.public_page(p.username::text) -> 'legal' into notice from public.profiles p
      where p.id = case when by_link then linked.profile_id else named_account end;
    if public.legal_is_complete(notice) then
      contact := jsonb_build_object('name', notice -> 'name', 'email', notice -> 'email', 'phone', notice -> 'phone');
    end if;
  end if;

  -- 8. The e-mails of a new declaration.
  if fresh then
    declared := jsonb_build_object('id', d.id, 'receivedAt', d.received_at, 'name', d.name, 'contract', d.contract,
      'creator', d.creator, 'email', d.email::text, 'locale', d.locale, 'named', named, 'sure', d.sure,
      'outcome', case when d.sure then d.outcome end,
      'stays', coalesce(d.sure and b.status in ('requested', 'confirmed') and b.starts_at > received, false));
    if b.id is not null then
      receiver := public.booking_snapshot(b, 'owner_withdrawal', 'owner') -> 'owner';
    else
      -- An account that has no settings yet has no zone; one that is gone is its agreement's trader, with the address the
      -- legal notice had.
      if account is not null then
        select public.booking_owner_contact(p.id) || jsonb_build_object('username', p.username::text) into receiver
          from public.profiles p where p.id = account;
      elsif g.id is not null then
        receiver := jsonb_build_object('username', g.username, 'displayName', g.trader -> 'name', 'email', g.trader -> 'email');
      end if;
      receiver := '{"locale": "de", "timeZone": "Europe/Berlin", "discreet": false}'::jsonb || jsonb_strip_nulls(receiver);
    end if;
    if d.sure then
      content := jsonb_build_object('locale', d.locale, 'withdrawal', declared, 'owner', receiver,
        'contact', case when g.id is not null then jsonb_build_object('name', g.trader -> 'name', 'email', g.trader -> 'email',
          'phone', g.trader -> 'phone') else contact end)
        || case when b.id is not null then jsonb_build_object('booking',
          public.booking_snapshot(b, 'withdrawal', 'visitor') -> 'booking') else '{}'::jsonb end;
    else
      -- A receipt to an address nobody has checked repeats what was typed and names the creator the page address leads to,
      -- if that page is public; never which booking the number belongs to, or whose it is.
      content := jsonb_build_object('locale', d.locale, 'withdrawal', declared, 'contact', contact,
        'owner', case when named and contact is not null and (not by_link or linked.profile_id = named_account) then (
          select jsonb_strip_nulls(public.booking_owner_contact(p.id)) - 'email' || jsonb_build_object('username', p.username::text)
          from public.profiles p where p.id = named_account) end)
        || case when named then '{}'::jsonb else '{"unknownCreator": true}'::jsonb end;
    end if;
    if d.mailed then
      notes := notes || public.booking_withdrawal_mail(d, 'typed', 'withdrawal', 'visitor', account, first_claim, content
        || jsonb_build_object('visitor', jsonb_build_object('name', d.name, 'email', d.email::text, 'locale', d.locale,
          'timeZone', b.visitor_time_zone)));
    end if;
    if d.sure and booked_email <> in_email then
      notes := notes || public.booking_withdrawal_mail(d, 'booking', 'withdrawal', 'visitor', account, first_claim, content
        || jsonb_build_object('visitor', jsonb_build_object('name', coalesce(b.visitor_name, g.visitor_name, d.name),
          'email', booked_email, 'locale', d.locale, 'timeZone', b.visitor_time_zone)));
    end if;
    -- The creator's: always for a sure one, but for a hold nobody told them about; always where no dashboard shows it.
    select p.status::text into account_status from public.profiles p where p.id = account;
    content := jsonb_build_object('locale', coalesce(receiver ->> 'locale', 'de'), 'owner', receiver,
        'dashboard', account_status is not distinct from 'active',
        'withdrawal', declared || jsonb_build_object('reference', d.reference,
          'refundBy', (d.received_at at time zone 'Europe/Berlin')::date + public.booking_limit('withdraw_days')),
        'visitor', jsonb_build_object('name', d.name, 'email', d.email::text, 'locale', d.locale, 'timeZone', b.visitor_time_zone))
      || case when b.id is not null then jsonb_build_object('booking',
        public.booking_snapshot(b, 'owner_withdrawal', 'owner') -> 'booking') else '{}'::jsonb end
      || case when account is null and g.id is null then '{"unknownCreator": true}'::jsonb else '{}'::jsonb end;
    if not d.sure and account_status = 'active' then
      select count(*) + 1 into sent from public.booking_limits l
        where l.scope = 'withdraw_owner' and l.key = account::text and l.at >= day_start;
      if sent <= public.booking_limit('withdraw_owner_unsure_day') then
        insert into public.booking_limits (key, profile_id, scope, at) values (account::text, account, 'withdraw_owner', received);
        if sent = public.booking_limit('withdraw_owner_unsure_day') then
          content := content || '{"last": true}'::jsonb;
        end if;
      else
        content := null;
      end if;
    elsif d.done_at is not null then
      content := null;
    end if;
    if content is not null then
      notes := notes || public.booking_withdrawal_mail(d, 'owner', 'owner_withdrawal', 'owner', account, first_claim, content);
    end if;
  end if;

  if by_link then
    select * into linked from public.bookings x where x.id = linked.id;
  end if;
  return jsonb_build_object('id', d.id, 'receivedAt', d.received_at, 'name', d.name, 'contract', d.contract,
    'creator', d.creator, 'email', d.email::text, 'mailed', d.mailed,
    'state', case
      when linked.status in ('cancelled_visitor', 'cancelled_owner') then 'cancelled'
      when linked.status in ('requested', 'confirmed') and linked.starts_at > received then 'stays'
      when d.sure and d.booking_id = linked.id and d.outcome = 'cancelled' then 'cancelled' end,
    'named', named, 'contact', contact, 'claim', case when notes <> '[]'::jsonb then first_claim end, 'notifications', notes);
end;
$$;

/**
 * The declarations of withdrawal that reached the account, open ones first, sure ones before the others, then the newest;
 * at most 200. right: the right to withdraw as it was agreed (null: a free booking, or one the creator entered);
 * refundBy: the last day to pay back what was paid (§ 357 (1) BGB: 14 days, no weekend or holiday moves it).
 */
create function public.my_booking_withdrawals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.item order by x.place), '[]'::jsonb)
  from (
    select row_number() over (order by w.done_at is not null, not w.sure, w.received_at desc, w.id) as place,
      jsonb_build_object('id', w.id, 'receivedAt', w.received_at, 'name', w.name, 'contract', w.contract,
        'email', w.email::text, 'reference', w.reference, 'bookingId', b.id,
        'serviceTitle', coalesce(a.service_title, b.service_title), 'startsAt', coalesce(b.starts_at, a.starts_at),
        'sure', w.sure, 'outcome', w.outcome, 'right', a.withdrawal,
        'refundBy', (w.received_at at time zone 'Europe/Berlin')::date + public.booking_limit('withdraw_days'),
        'doneAt', w.done_at) as item
    from public.booking_withdrawals w
    left join public.booking_agreements a on a.id = w.agreement_id
    left join public.bookings b on b.id = w.booking_id and b.profile_id = w.profile_id
    where w.profile_id = public.booking_owner_id()
    order by place
    limit 200
  ) x;
$$;

/** What visitors agreed to with the account's paid bookings, the newest first: all of them, or the one of a booking. */
create function public.my_booking_agreements(booking uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'bookingId', a.booking_id, 'reference', a.reference,
      'username', a.username, 'serviceTitle', a.service_title, 'serviceDescription', a.service_description, 'place', a.place, 'minutes', a.minutes,
      'priceCents', a.price_cents, 'currency', a.currency, 'startsAt', a.starts_at, 'withdrawal', a.withdrawal,
      'trader', a.trader, 'terms', a.terms, 'noticeVersion', a.notice_version, 'earlyText', a.early_text,
      'earlyAt', a.early_at, 'locale', a.locale, 'visitorName', a.visitor_name, 'visitorEmail', a.visitor_email::text,
      'agreedAt', a.agreed_at, 'contractAt', a.contract_at, 'withdrawUntil', a.withdraw_until, 'withdrawnAt', a.withdrawn_at)
    order by a.agreed_at desc, a.id), '[]'::jsonb)
  from public.booking_agreements a
  where a.profile_id = public.booking_owner_id() and (booking is null or a.booking_id = booking);
$$;

/** The creator has dealt with a declaration, or not after all. Another account's: 'linkyo:notFound'. */
create function public.booking_withdrawal_done(withdrawal uuid, done boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.booking_owner_id();
  w public.booking_withdrawals;
begin
  if done is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'done';
  end if;
  update public.booking_withdrawals x set done_at = case when done then coalesce(x.done_at, public.booking_clock()) end
    where x.id = withdrawal and x.profile_id = me
    returning * into w;
  if w.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', w.id, 'doneAt', w.done_at);
end;
$$;

-- ── 8. What ends: the nightly purge and a deleted account ───────────────────────────────────
/**
 * Daily at 03:57 UTC (ADR §12, §17), with the clock of booking_clock(): queued rows past their expiry → expired;
 * snapshots of rows no longer queued emptied; the personal fields of bookings that ended longer ago than their retention
 * period (the one of the time of booking, or the account's of now where that is shorter; 90 days without either), or
 * were cancelled more than 30 days ago, cleared (both HMACs too, and the request hash zeroed), with
 * their outbox rows; holds that expired without ever being confirmed deleted after 1 day; declined and other expired
 * bookings deleted 30 days after they closed, cancelled ones then too once their date is past (until it is, the creator's
 * calendar may still hold the event, which only the booking's id tells from a busy time); booking_limits after 1 day;
 * rows without a booking 7 days after they were sent, failed or expired; busy times that ended more than 2 days ago, and
 * all of a calendar that has had no good read for 30 days (bookings are off, the account is suspended, the calendar is
 * broken), whose next read is then a full one; the team's log entries about bookings after 12 months, and blocked IP
 * addresses 6 months after they were last blocked; what was agreed for a paid booking 13 months after the contract, or,
 * where there never was one, 30 days after the booking has closed or its date is past, and with a never-confirmed hold,
 * unless somebody withdrew from it; declarations of withdrawal 13 months after they arrived.
 */
create or replace function public.booking_purge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
  closed_before timestamptz := moment - make_interval(hours => 24 * public.booking_limit('purge_closed_days'));
  ids uuid[];
  unconfirmed uuid[];
  expired_rows integer;
  emptied integer;
  purged integer;
  holds integer;
  closed integer;
  limits integer;
  outbox integer;
  busy integer;
  logged integer;
  blocked integer;
  agreements integer;
  withdrawals integer;
begin
  update public.booking_notifications n set state = 'expired', snapshot = '{}'::jsonb, finished_at = moment
    where n.state = 'queued' and n.expires_at <= moment and (n.claimed_until is null or n.claimed_until < moment);
  get diagnostics expired_rows = row_count;
  update public.booking_notifications n set snapshot = '{}'::jsonb
    where n.state <> 'queued' and n.snapshot <> '{}'::jsonb;
  get diagnostics emptied = row_count;

  -- A period the creator has made shorter since applies to the bookings made before, and stays with them.
  update public.bookings b set retention_days = s.retention_days from public.booking_settings s
    where s.profile_id = b.profile_id and b.retention_days > s.retention_days;
  select array_agg(b.id) into ids
    from public.bookings b
    left join public.booking_settings s on s.profile_id = b.profile_id
    where (b.ends_at < moment - make_interval(hours => 24 * coalesce(least(b.retention_days, s.retention_days), 90))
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

  select coalesce(array_agg(b.id), '{}') into unconfirmed
    from public.bookings b
    where b.status = 'expired' and b.source = 'visitor' and b.confirmed_at is null
      and coalesce(b.expires_at, b.updated_at) < moment - make_interval(hours => 24 * public.booking_limit('purge_hold_days'))
      and not exists (select 1 from public.booking_events e where e.booking_id = b.id and e.action = 'code_confirmed');
  delete from public.booking_notifications n where n.booking_id = any (unconfirmed);
  delete from public.bookings b where b.id = any (unconfirmed);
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

  -- The team's log: the entries about bookings alone. Refunds, decisions and everything else in it stay.
  delete from public.audit_log l where l.action like 'booking.%' and l.at < moment - interval '12 months';
  get diagnostics logged = row_count;
  -- created_at is the last time the address was blocked (admin_block_ip renews it).
  delete from public.blocked_ips i where i.created_at < moment - interval '6 months';
  get diagnostics blocked = row_count;

  -- The proof of a contract and of a withdrawal. A request that came to nothing leaves no contract to prove.
  delete from public.booking_withdrawals w
    where w.received_at < moment - make_interval(months => public.booking_limit('purge_proof_months'));
  get diagnostics withdrawals = row_count;
  delete from public.booking_agreements a
    where a.contract_at < moment - make_interval(months => public.booking_limit('purge_proof_months'))
      or (a.contract_at is null and a.booking_id = any (unconfirmed)
        and not exists (select 1 from public.booking_withdrawals w where w.agreement_id = a.id))
      or (a.contract_at is null and a.agreed_at < closed_before and not exists (
        select 1 from public.bookings b where b.id = a.booking_id and case
          when b.status in ('declined', 'expired', 'cancelled_visitor', 'cancelled_owner')
            then coalesce(b.cancelled_at, b.updated_at) >= closed_before
          else b.ends_at >= closed_before end));
  get diagnostics agreements = row_count;
  return jsonb_build_object('expired', expired_rows, 'emptied', emptied, 'purged', purged, 'holds', holds,
    'closed', closed, 'limits', limits, 'outbox', outbox, 'busy', busy, 'log', logged, 'blocked', blocked,
    'agreements', agreements, 'withdrawals', withdrawals);
end;
$$;

/**
 * Before a profile goes (every path: delete_my_account, a team deletion, auth.users' cascade): its queued rows are
 * superseded, and every future request or confirmed booking whose visitor had a first e-mail gets one cancellation,
 * unclaimed, written with sequence + 1 in the row and in its snapshot (RFC 5546 wants a CANCEL with a higher SEQUENCE,
 * and the booking itself is about to go). The rows outlive the account (no foreign key on profile_id) and leave with
 * the job; auth.users may already be gone in a cascade, so the snapshot reads it with a left join.
 *
 * As in 20261220100000_bookings.sql, and what already waits to tell a visitor that nothing comes of the booking stays in
 * the queue: a cancellation (the team cancelled the bookings a moment before, or the creator one of them), and the word
 * that a request lapsed or was declined. Such a booking is over, so nothing below would write it again. A cancellation's
 * reason becomes 'account_deleted'; a request's e-mail keeps its own words and gets the mark 'accountDeleted'. Either way
 * it offers no link to a booking that is gone (features/bookings/server/outbox.ts, renderRow). The new rows are written in
 * one statement (booking_notify_cancelled).
 *
 * E-mails about a withdrawal stay in the queue too, the creator's without its link to the dashboard: the receipt is owed
 * whatever becomes of the account. Agreements and declarations stay without the account until their 13 months are over, and
 * lose the visitors' names, addresses and words; with them goes the check value over those words, which only told a form
 * sent twice from a corrected one.
 */
create or replace function public.booking_profile_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := public.booking_clock();
begin
  update public.booking_notifications n set snapshot = n.snapshot
      || case n.kind when 'cancelled' then '{"reason": "account_deleted"}'::jsonb else '{"accountDeleted": true}'::jsonb end
    where n.profile_id = old.id and n.state = 'queued' and n.recipient = 'visitor' and n.kind in ('cancelled', 'declined');
  update public.booking_notifications n set state = 'superseded', last_error = 'account_deleted', snapshot = '{}'::jsonb,
      finished_at = moment
    where n.profile_id = old.id and n.state = 'queued' and not (n.recipient = 'visitor' and n.kind in ('cancelled', 'declined'))
      and n.kind not in ('withdrawal', 'owner_withdrawal');
  update public.booking_notifications n set snapshot = n.snapshot || '{"dashboard": false}'::jsonb
    where n.profile_id = old.id and n.state = 'queued' and n.kind = 'owner_withdrawal';
  perform public.booking_notify_cancelled(array(
      select jsonb_populate_record(x, jsonb_build_object('status', 'cancelled_owner', 'sequence', x.sequence + 1, 'cancelled_at', moment))
      from public.bookings x
      where x.profile_id = old.id and x.status in ('requested', 'confirmed') and x.starts_at > moment
      order by x.starts_at), moment, 'account_deleted');
  update public.booking_agreements a set visitor_name = null, visitor_email = null where a.profile_id = old.id;
  update public.booking_withdrawals w set name = null, contract = null, creator = null, email = null,
      request_key = gen_random_uuid(), request_hash = repeat('0', 64)
    where w.profile_id = old.id;
  return old;
end;
$$;

-- ── 9. The team's figures ───────────────────────────────────────────────────────────────────
/**
 * The figures of the console's Buchungen screen over the last `days` (1 to 30: rows older than that are partly purged,
 * so a longer window would count too few; ADR §17). Counts, times, our own jobs' names, and at most 20 references whose
 * e-mail went wrong; never a visitor, an address or a calendar. bookings.view. A withdrawal's e-mail, which hangs on no
 * booking, comes with the number of its declaration, or without one (reference null).
 */
create or replace function public.admin_bookings_summary(days integer default 30) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  moment timestamptz;
  since timestamptz;
  numbers jsonb;
  mails jsonb;
  problems jsonb;
  calendars jsonb;
  beats jsonb;
begin
  perform public.require_permission('bookings.view');
  if days is null or days not between 1 and 30 then
    raise exception 'linkyo:range' using errcode = 'P0001';
  end if;
  moment := public.booking_clock();
  since := moment - make_interval(hours => 24 * days);

  -- One pass. 'created' as my_booking_stats counts it: a hold nobody confirmed never was a booking.
  select jsonb_build_object(
      'created', count(*) filter (where b.source = 'visitor' and b.created_at >= since and b.status <> 'pending_code'
        and not (b.status = 'expired' and b.confirmed_at is null)),
      'cancelled', count(*) filter (where b.cancelled_at >= since),
      'ended', count(*) filter (where b.ends_at >= since and b.ends_at <= moment
        and b.status in ('confirmed', 'completed', 'no_show')),
      'noShow', count(*) filter (where b.ends_at >= since and b.ends_at <= moment and b.status = 'no_show'))
    into numbers
    from public.bookings b
    where b.created_at >= since or b.cancelled_at >= since or (b.ends_at >= since and b.ends_at <= moment);

  select jsonb_build_object(
      'undeliverable', count(*) filter (where n.delivery = 'undeliverable' and n.finished_at >= since),
      'failed', count(*) filter (where n.state = 'failed' and n.finished_at >= since),
      'unknown', count(*) filter (where n.state = 'unknown' and n.finished_at >= since),
      -- A provider that fails moves due_at on each time, so 'due' alone hides an outage: 'retrying' shows it.
      'retrying', count(*) filter (where n.state = 'queued' and (n.attempts > 0 or n.unsettled_at is not null)),
      'due', count(*) filter (where n.state = 'queued' and n.due_at <= moment and n.expires_at > moment))
    into mails
    from public.booking_notifications n
    where n.state = 'queued' or n.finished_at >= since;

  select coalesce(jsonb_agg(wrong.item order by wrong.finished_at desc), '[]'::jsonb) into problems
    from (
      select n.finished_at, jsonb_build_object('reference', coalesce(b.reference, w.reference), 'kind', n.kind, 'recipient', n.recipient,
        'state', n.state, 'delivery', n.delivery, 'at', n.finished_at) as item
      from public.booking_notifications n
      left join public.bookings b on b.id = n.booking_id
      left join public.booking_withdrawals w on n.kind in ('withdrawal', 'owner_withdrawal')
        and w.id::text = split_part(n.dedupe_key, ':', 2)
      where (b.id is not null or w.id is not null) and n.finished_at >= since and (n.state in ('failed', 'unknown') or n.delivery = 'undeliverable')
      order by n.finished_at desc
      limit 20) wrong;

  -- As admin_system_state() counts them (20261224120000_system_state.sql), so both places judge the same: active accounts
  -- whose bookings are on; 'brokenLately' are those of 'broken' that were read well within the last two days.
  select jsonb_build_object(
      'connected', count(*),
      'stale', count(*) filter (where c.state <> 'broken' and greatest(coalesce(c.last_ok_at, c.created_at), c.reading_since)
        <= moment - make_interval(mins => public.booking_limit('calendar_stale_minutes'))),
      'broken', count(*) filter (where c.state = 'broken'),
      'brokenLately', count(*) filter (where c.state = 'broken' and c.last_ok_at > moment - interval '2 days'
        and c.last_ok_at <= moment - make_interval(mins => public.booking_limit('calendar_stale_minutes'))))
    into calendars
    from public.connections c
    join public.booking_settings s on s.profile_id = c.profile_id and s.enabled
    join public.profiles p on p.id = c.profile_id and p.status = 'active';

  select coalesce(jsonb_agg(jsonb_build_object('job', h.job, 'lastRunAt', h.last_run_at, 'lastOkAt', h.last_ok_at)
      order by h.job), '[]'::jsonb)
    into beats
    from public.booking_heartbeat h;

  return jsonb_build_object('at', moment, 'days', days, 'bookings', numbers,
    'creatorsOn', (select count(*) from public.booking_settings s
      join public.profiles p on p.id = s.profile_id and p.status = 'active' where s.enabled),
    'calendars', calendars, 'mails', mails, 'problems', problems, 'heartbeats', beats);
end;
$$;

-- ── 10. Rights, by name ─────────────────────────────────────────────────────────────────────
revoke execute on function public.legal_has_phone(jsonb), public.booking_withdraw_until(timestamptz),
  public.booking_agreement_follows(), public.booking_numbers(text), public.booking_numbered(text[]),
  public.booking_creators_named(text), public.booking_handle_in(text), public.booking_cutoff_minutes(uuid, uuid),
  public.booking_withdrawal_mail(public.booking_withdrawals, text, text, text, uuid, uuid, jsonb),
  public.booking_withdraw(jsonb), public.my_booking_withdrawals(), public.my_booking_agreements(uuid),
  public.booking_withdrawal_done(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.booking_withdraw(jsonb) to service_role;
grant execute on function public.my_booking_withdrawals(), public.my_booking_agreements(uuid),
  public.booking_withdrawal_done(uuid, boolean) to authenticated;
