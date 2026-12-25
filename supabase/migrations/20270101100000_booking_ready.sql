-- Appointment booking: what the database must do before anybody may book (ADR 0110 §3, §9, §12, §15, §17). The texts that
-- promise it are with the owner. Protections only; no text and no switch changes here.
--
-- 1. A creator's own entries (booking_owner_add) and connected calendars (booking_calendar_add) only while the contract
--    for data processing counts (booking_dpa_ok) and the health question is answered "no". Refused: 'linkyo:agreement',
--    detail 'dpa' or 'health' (not answered, or "yes"). Everything that exists stays readable, movable, cancellable and
--    deletable, calendars removable; calendars that are there go on being read.
-- 2. booking_dpa_acceptances: every acceptance of the contract (version, time, account, and the name and address of the
--    legal notice at that moment), one row per version. It only grows, by rights: nobody inserts, updates or deletes,
--    the server included; booking_dpa_accept writes. A name or an address the notice did not have yet is added as soon as
--    the notice has it, whatever screen saves it (the trigger booking_dpa_name on sites), or by the next acceptance of the
--    same version; what stands is never replaced. The account's owner and the server read it, the team does not.
-- 3. The 30 days of transition count for every earlier version, each from the day its successor came out
--    (booking_dpa_until). A version once closed is never opened again by a newer one.
-- 4. bookings.retention_days: the retention period as it was when the booking was made (the trigger booking_keep_days).
--    A longer setting holds for new bookings only; a shorter one for all, written into the bookings made before by the
--    nightly booking_purge, so a longer one after that night does not bring the old period back.
-- 5. booking_purge deletes the team's log entries about bookings (action 'booking.…') after 12 months and blocked IP
--    addresses 6 months after they were last blocked. A block ends then for the whole site, sign-in included.
-- 6. booking_forget deletes the proofs of the e-mails, those of "Link erneut senden" and the counters of the person.
--    booking_link_resend takes the account's lock first, so no such e-mail is written while a deletion runs.
-- 7. my_booking_export carries history, language, time zone and the proofs of the e-mails.
--
-- What goes with an account: the acceptances (on delete cascade), like its settings and its bookings, whether the creator
-- (delete_my_account) or the team deletes it. No trigger keeps an acceptance: it would stop the deletion of the account.
-- What outlives an account today (orders, reports, decisions) has its own line in the privacy policy; this has none.
--
-- What stays:
-- - in audit_log every other entry, without an end: refunds, moderation and reports (the way to a DSA decision), prepared
--   pages, and ip.block and ip.unblock, which name the address. Nothing else reads the entries about bookings but the
--   console's lists and the team's allowance per hour; no invoice, decision or report points to blocked_ips;
-- - in booking_limits, after a deletion, the counters of the same Berlin day, without the booking and without their time
--   of day, until the night after (at most 30 hours). They are the caps on e-mails to one address and on bookings from
--   one connection. Whoever books gets the manage link in the answer at once, not only by e-mail: were these counters
--   deleted, anybody could book with a stranger's address, cancel, delete and start again, without end;
-- - in booking_limits the counters 'manage_code' and 'link_resend_ip': their keys are made from the day's IP key, and
--   nothing here ties them to a person. They go within a day or two, as before.
--
-- Copied whole, each changed only as its comment says: booking_owner_add and booking_forget from
-- 20261220120000_booking_review.sql, booking_calendar_add and booking_purge from 20261223100000_booking_calendars.sql,
-- my_bookings_state from 20261221100000_booking_home.sql, booking_dpa_ok, booking_dpa_accept, booking_link_resend and
-- my_booking_export from 20261220100000_bookings.sql. All keep signature, security definer, search_path, lock_timeout and
-- grants; booking_link_resend gains the lock_timeout of every function that waits for the account's lock.
--
-- It may run while the site is in use: no table is rewritten, and what has to wait goes on once the file is through.
-- - profiles, from the first table to the end, and sites, from the trigger booking_dpa_name to the end: read as ever, but
--   nobody writes to them, so a sign-up, a changed profile, a saved page or an account's deletion waits, whether or not
--   the account has bookings. That is the file's own time (well under a second) plus the wait for sites (while a page is
--   being saved) and for bookings below, at most 5 seconds each.
-- - bookings, from the step "the retention period" to the end: neither read nor written; a booking made in that moment
--   waits (after 3 seconds: 503 busy_retry).
-- The table that refers to profiles comes first, since an account's deletion holds profiles before it wants the rest. If
-- a lock is not free within 5 seconds the file stops and nothing has changed: run it again.
--
-- The acceptances of before are copied at the very end. One that the function of before writes between that copy and the
-- end of the file is in booking_settings alone; go-live step 27 counts such rows and copies them (the same statement).
--
-- Tests: supabase/tests/bookings_ready.test.sql; the lists of tables in bookings.test.sql, the accounts in
-- bookings_calendars.test.sql. Hosted: docs/SUPABASE_SETUP.md entry 38, go-live step 27. Never apply it to the hosted
-- project without the founder's go-ahead. The site works without it: points 2, 3, 5 and 6 are the database's alone.
--
-- Rollback (in this order, as one transaction and at a quiet hour; no web release needed; deleted rows do not come back).
-- Copy public.booking_dpa_acceptances somewhere safe first: dropping it leaves only each account's last acceptance. The
-- tables in use are locked at the start, since bookings and saves take them in other orders. If it still ends with
-- "deadlock detected" or a lock timeout, nothing has changed: run it again. Statement by statement it could stop halfway:
--   begin;
--   set local lock_timeout = '5s';
--   lock table public.profiles, public.sites, public.bookings in access exclusive mode;
--   run the nine functions' definitions from the files named above again, as "create or replace";
--   drop trigger booking_keep_days on public.bookings;
--   drop trigger booking_dpa_name on public.sites;
--   drop function public.booking_keep_days(), public.booking_dpa_name(), public.booking_dpa_until(text, timestamptz);
--   alter table public.bookings drop column retention_days;
--   drop table public.booking_dpa_acceptances;
--   commit;

set local lock_timeout = '5s';

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.audit_log') is null or to_regclass('public.blocked_ips') is null then
    raise exception 'booking_ready needs 20261119100100_security.sql and 20261119100200_team.sql first (blocked_ips, audit_log)';
  end if;
  if to_regclass('public.booking_settings') is null or to_regclass('public.bookings') is null
    or to_regclass('public.booking_notifications') is null or to_regprocedure('public.booking_dpa_ok(text, timestamptz)') is null
    or to_regprocedure('public.booking_dpa_accept(text)') is null or to_regprocedure('public.my_bookings_state()') is null
    or to_regprocedure('public.my_booking_export()') is null
    or to_regprocedure('public.booking_link_resend(text, text, text)') is null then
    raise exception 'booking_ready needs 20261220100000_bookings.sql first';
  end if;
  if to_regprocedure('public.booking_owner_add(uuid, jsonb)') is null
    or to_regprocedure('public.booking_forget(uuid[], text, timestamptz)') is null then
    raise exception 'booking_ready needs 20261220120000_booking_review.sql first (booking_owner_add, booking_forget)';
  end if;
  if to_regclass('public.connections') is null or to_regprocedure('public.booking_calendar_add(text, text)') is null
    or to_regprocedure('public.booking_purge()') is null then
    raise exception 'booking_ready needs 20261223100000_booking_calendars.sql first (connections, booking_calendar_add, booking_purge)';
  end if;
  if to_regclass('public.booking_dpa_acceptances') is not null then
    raise exception 'booking_ready: public.booking_dpa_acceptances exists already';
  end if;
end;
$$;

-- ── 2. Every acceptance of the contract ─────────────────────────────────────────────────────
-- One row per account and version, with the first time that version was accepted. name and address: the legal notice at
-- that moment, or null where it had none, until it has one (booking_dpa_name). Null too for the acceptances copied at the
-- end of this file, whose notice of then nobody knows, until the notice changes or they are accepted again.
create table public.booking_dpa_acceptances (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  version text not null references public.booking_dpa_versions (version),
  accepted_at timestamptz not null,
  name text constraint name_length check (name is null or char_length(name) <= 200),
  address text constraint address_length check (address is null or char_length(address) <= 500),
  constraint booking_dpa_acceptances_once unique (profile_id, version)
);
alter table public.booking_dpa_acceptances enable row level security;
create policy "owners read their acceptances" on public.booking_dpa_acceptances
  for select to authenticated using (profile_id = (select auth.uid()));
revoke all on public.booking_dpa_acceptances from public, anon, authenticated, service_role;
grant select on public.booking_dpa_acceptances to authenticated, service_role;
revoke all on sequence public.booking_dpa_acceptances_id_seq from public, anon, authenticated, service_role;

-- ── 3. How long an accepted version counts ──────────────────────────────────────────────────
/**
 * Until when an acceptance of this version counts, seen from `moment`: 'infinity' for the newest published version, 30
 * days after its successor was published for every earlier one (dpa_grace_days, counted in hours so no daylight-saving
 * change shifts it), null for a version that is unknown or not published yet.
 */
create function public.booking_dpa_until(accepted text, moment timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(v.replaced_at + make_interval(hours => 24 * public.booking_limit('dpa_grace_days')), 'infinity'::timestamptz)
  from (
    select x.version, lead(x.published_at) over (order by x.published_at, x.version) as replaced_at
    from public.booking_dpa_versions x
    where x.published_at <= moment
  ) v
  where v.version = accepted;
$$;
revoke execute on function public.booking_dpa_until(text, timestamptz) from public, anon, authenticated;

/**
 * An accepted AVV still counts: it is the newest published version, or an earlier one within the 30 days after its own
 * successor came out (booking_dpa_until).
 */
create or replace function public.booking_dpa_ok(accepted text, moment timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(moment < public.booking_dpa_until(accepted, moment), false);
$$;

/**
 * Accepts the newest AVV version (ADR §17); any other: 'linkyo:invalid'. Each version's first acceptance is kept in
 * booking_dpa_acceptances with the name and the address of the legal notice. Accepting the same version again keeps the
 * first time and what stands, and adds a name or an address that the notice did not have then. White space alone, a line
 * break too, is no name and no address, as for legal_is_complete.
 * The notice is held until the end: one that is being saved is read as it will be, and one saved after that finds this
 * acceptance (booking_dpa_name). Locks: the profile, the settings, the notice; nothing that holds a page waits for the
 * first two.
 */
create or replace function public.booking_dpa_accept(accepted_version text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  newest text;
  notice jsonb;
  accepted_since timestamptz;
begin
  select v.version into newest from public.booking_dpa_versions v where v.published_at <= now()
    order by v.published_at desc, v.version desc limit 1;
  if accepted_version is null or accepted_version is distinct from newest then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'version';
  end if;
  perform public.booking_settings_lock(me);
  select si.legal into notice from public.sites si where si.profile_id = me for share;
  insert into public.booking_dpa_acceptances as a (profile_id, version, accepted_at, name, address)
    values (me, accepted_version, now(), nullif(left(regexp_replace(notice ->> 'name', '^\s+|\s+$', '', 'g'), 200), ''),
      nullif(left(regexp_replace(notice ->> 'address', '^\s+|\s+$', '', 'g'), 500), ''))
  on conflict (profile_id, version) do update set name = coalesce(a.name, excluded.name), address = coalesce(a.address, excluded.address);
  select a.accepted_at into accepted_since from public.booking_dpa_acceptances a
    where a.profile_id = me and a.version = accepted_version;
  update public.booking_settings x set dpa_version = accepted_version, dpa_accepted_at = accepted_since where x.profile_id = me;
  return jsonb_build_object('revision', public.booking_revision_bump(me));
end;
$$;

/**
 * The legal notice changed, on whatever screen: acceptances of the account that have no name or no address get what the
 * notice says now. What stands and the time never change. It waits for nobody, so it cannot take part in a deadlock: who
 * accepts holds the notice first (booking_dpa_accept), and rows held by a deletion of the account go with it.
 */
create function public.booking_dpa_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.booking_dpa_acceptances a
    set name = coalesce(a.name, nullif(left(regexp_replace(new.legal ->> 'name', '^\s+|\s+$', '', 'g'), 200), '')),
      address = coalesce(a.address, nullif(left(regexp_replace(new.legal ->> 'address', '^\s+|\s+$', '', 'g'), 500), ''))
    where a.id in (select x.id from public.booking_dpa_acceptances x
      where x.profile_id = new.profile_id and (x.name is null or x.address is null) for update skip locked);
  return null;
end;
$$;
revoke execute on function public.booking_dpa_name() from public, anon, authenticated;
-- The dashboard sends the notice with every save of a page, so the function runs only when it has changed.
create trigger booking_dpa_name after update of legal on public.sites
  for each row when (new.legal is distinct from old.legal) execute function public.booking_dpa_name();

/**
 * The bookings place's state (ADR §14; Home's card reads `next`). dpa.graceUntil: until when an earlier version that was
 * accepted still counts (booking_dpa_until), null for the newest and for one that counts no longer.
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

-- ── 1. Own entries and calendars only with the contract and the health answer "no" ───────────
/**
 * "Buchung eintragen" (ADR §5 "The owner's own entries", §14): a phone or walk-in booking, confirmed at once. Only with
 * an accepted AVV that counts and the health question answered "no" ('linkyo:agreement', detail 'dpa' or 'health'); the
 * retry of an entry that was saved answers whatever has changed since. Only the
 * overlap and the buffers are hard ('linkyo:taken'); notice, window, cap, hours, time off and holidays come back as
 * {saved: false, warnings} unless input.override is true, and a booking saved outside the calendar is flagged. An
 * e-mail needs both HMACs (only the route computes them, 'linkyo:invalid' detail 'hmac'; the route alone calls this, as
 * the service role, for its signed-in `account`), and both are kept on the booking; it is mailed while the
 * account's owner-added e-mails of the Berlin day stay under 20 (5 for an account younger than 7 days) and the
 * address's global cap allows, else the booking is saved without an e-mail (mailed: false). The confirmation is
 * written unclaimed; the route claims it by id. Input: option_id, starts_at, name, email, email_hmac, global_hmac,
 * phone, address, note, locale, override, idempotency_key and (optional) request_hash.
 */
create or replace function public.booking_owner_add(account uuid, input jsonb) returns jsonb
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
  -- After the replay: a retry of an entry that was saved still gets its answer.
  if not public.booking_dpa_ok(s.dpa_version, moment) then
    raise exception 'linkyo:agreement' using errcode = 'P0001', detail = 'dpa';
  elsif s.health_answer is distinct from 'no' then
    raise exception 'linkyo:agreement' using errcode = 'P0001', detail = 'health';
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
 * Adds a busy calendar by its secret iCal address and answers {id, label, host}. Only with an accepted AVV that counts
 * and the health question answered "no": 'linkyo:agreement', detail 'dpa' or 'health'. The address is trimmed, webcal://
 * and webcals:// become https://, the host is lower-cased; anything else is refused with 'linkyo:invalid' detail 'url':
 * another scheme, more than 2048 characters, whitespace or control characters, user info, a port, an IP address, a
 * host without a dot or not a host name. The label is trimmed with its whitespace collapsed; without one it is Google,
 * Outlook, iCloud or the host (cut to 40); over 40 characters: 'linkyo:invalid' detail 'label'. The same address twice:
 * 'linkyo:conflict' detail 'duplicate'; a 4th calendar: 'linkyo:limit' detail 'calendars'; an 11th add within 24 hours
 * (removals or not): 'linkyo:limit' detail 'calendar_adds'. The address goes to Vault ('calendar:<id>'), the row keeps
 * its SHA-256. Bumps the settings revision.
 */
create or replace function public.booking_calendar_add(url text, label text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  me uuid := public.booking_owner_id();
  s public.booking_settings;
  address text := btrim(coalesce(url, ''));
  host_name text;
  rest text;
  clean_label text := btrim(regexp_replace(coalesce(label, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  address_hash text;
  new_id uuid := gen_random_uuid();
  secret_id uuid;
  moment timestamptz;
begin
  s := public.booking_settings_lock(me);
  moment := public.booking_clock();
  if not public.booking_dpa_ok(s.dpa_version, moment) then
    raise exception 'linkyo:agreement' using errcode = 'P0001', detail = 'dpa';
  elsif s.health_answer is distinct from 'no' then
    raise exception 'linkyo:agreement' using errcode = 'P0001', detail = 'health';
  end if;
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

-- ── 6. What a deletion takes along ──────────────────────────────────────────────────────────
/**
 * Forgets the visitor of these bookings (ADR §9 "Meine Angaben löschen", §17's erasure): name, e-mail, phone,
 * address, note, cancel_reason, both HMACs and zone set to null and the request hash zeroed (a visitor's is SHA-256
 * over their details, so it could confirm a guess); every outbox row of theirs deleted, queued ones too (nothing about a
 * forgotten visitor leaves any more), and those of "Link erneut senden", whose key holds the address's check value; a
 * 'forgotten' event each; the manage links revoked (token_version + 1).
 *
 * Their counters (booking_ip, booking_email, owner_email, link_resend) of earlier days are deleted. Those of this Berlin
 * day count on until it is over, or anybody could lift the caps on e-mails to a stranger's address by booking, cancelling
 * and deleting; they lose the booking and their time of day, and the next night's booking_purge takes them.
 */
create or replace function public.booking_forget(ids uuid[], actor text, moment timestamptz) returns integer
language plpgsql set search_path = '' as $$
declare
  changed integer;
  day_start timestamptz := public.booking_day_start(moment);
begin
  -- The e-mails of these bookings, and those of "Link erneut senden", which only the check value in their key ties to
  -- the person. A sender that holds such a row finds it gone and sends nothing (booking_notification_start).
  delete from public.booking_notifications n where n.booking_id = any (ids);
  delete from public.booking_notifications n using public.bookings b
    where b.id = any (ids) and b.email_hmac is not null and n.booking_id is null and n.kind = 'link_resend'
      and n.profile_id = b.profile_id and split_part(n.dedupe_key, ':', 2) = b.email_hmac;
  -- Their counters. Today's go on counting (see above), without the booking and without their time of day.
  delete from public.booking_limits l using public.bookings b
    where b.id = any (ids) and l.at < day_start
      and (l.booking_id = b.id or (l.scope = 'link_resend' and l.profile_id = b.profile_id and l.key = b.email_hmac));
  update public.booking_limits l set booking_id = null, at = day_start from public.bookings b
    where b.id = any (ids)
      and (l.booking_id = b.id or (l.scope = 'link_resend' and l.profile_id = b.profile_id and l.key = b.email_hmac));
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

/**
 * "Link erneut senden" (ADR §9): one e-mail listing the upcoming and recent bookings of this address with this account
 * (manage links rebuilt by the sender from id and token_version). At most 3 per address and account a Berlin day and
 * 10 per IP key an hour; every attempt counts, matched or not. The row has no booking; its dedupe_key comes from the
 * admitting counter (`link_resend:<hmac>:<Berlin day>:<n>`), so the same admission never sends twice. The route
 * answers the same for every outcome.
 *
 * It takes the account's lock before it counts and reads, as a deletion ("Meine Angaben löschen") does. If the deletion
 * comes first, no booking of this address is left to list; if it comes second, it takes this e-mail along (booking_forget).
 */
create or replace function public.booking_link_resend(handle text, hmac text, ip_key text default null) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  moment timestamptz;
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
  -- The profile in key share, then the settings, as every writer takes them. An account that never opened its bookings has
  -- no settings and no booking: nothing to lock, and none are made for it.
  perform 1 from public.profiles p where p.id = account for key share;
  if not found then
    return jsonb_build_object('sent', false);
  end if;
  perform 1 from public.booking_settings x where x.profile_id = account for update;
  moment := public.booking_clock();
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

-- ── 7. The export ───────────────────────────────────────────────────────────────────────────
/**
 * Every booking of the account for the CSV export (Art. 15 and 20), without codes, keys or HMACs. events and mails are
 * the objects of my_booking and my_booking_notifications: never a snapshot, a subject, a claim or a provider's id.
 */
create or replace function public.my_booking_export() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('reference', b.reference, 'status', b.status, 'source', b.source,
      'starts_at', b.starts_at, 'ends_at', b.ends_at, 'minutes', b.minutes, 'service_title', b.service_title,
      'price_mode', b.price_mode, 'price_cents', b.price_cents, 'currency', b.currency, 'place_kind', b.place_kind,
      'place_label', b.place_label, 'visitor_name', b.visitor_name, 'visitor_email', b.visitor_email::text,
      'visitor_phone', b.visitor_phone, 'visitor_address', b.visitor_address, 'visitor_note', b.visitor_note,
      'cancel_reason', b.cancel_reason, 'created_at', b.created_at, 'confirmed_at', b.confirmed_at,
      'cancelled_at', b.cancelled_at, 'visitor_locale', b.visitor_locale, 'visitor_time_zone', b.visitor_time_zone,
      'events', (
        select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'actor', e.actor, 'action', e.action,
            'old_starts_at', e.old_starts_at, 'new_starts_at', e.new_starts_at) order by e.at, e.id), '[]'::jsonb)
        from public.booking_events e where e.booking_id = b.id),
      'mails', (
        select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'recipient', n.recipient, 'state', n.state,
            'delivery', n.delivery, 'attempts', n.attempts, 'last_error', n.last_error, 'permanent', n.permanent,
            'sequence', n.sequence, 'nth', n.nth, 'due_at', n.due_at, 'expires_at', n.expires_at, 'sent_at', n.sent_at,
            'finished_at', n.finished_at, 'created_at', n.created_at) order by n.created_at, n.nth), '[]'::jsonb)
        from public.booking_notifications n where n.booking_id = b.id and n.profile_id = b.profile_id)
      ) order by b.starts_at, b.id), '[]'::jsonb)
  from public.bookings b
  where b.profile_id = public.booking_owner_id();
$$;

-- ── 4. The retention period of the time of booking ──────────────────────────────────────────
-- From here on bookings is locked until the end of the file. No default, so no row is rewritten. For the bookings there
-- are the period in force is the only one known. No client reads the column (the grants name columns).
alter table public.bookings add column retention_days integer
  constraint booking_retention_known check (retention_days is null or retention_days in (30, 90, 365));
update public.bookings b set retention_days = s.retention_days from public.booking_settings s
  where s.profile_id = b.profile_id and b.retention_days is null;

/** Writes the account's retention period of this moment into a new booking (null without settings: booking_purge's 90). */
create function public.booking_keep_days() returns trigger
language plpgsql set search_path = '' as $$
begin
  select s.retention_days into new.retention_days from public.booking_settings s where s.profile_id = new.profile_id;
  return new;
end;
$$;
revoke execute on function public.booking_keep_days() from public, anon, authenticated;
create trigger booking_keep_days before insert on public.bookings
  for each row when (new.retention_days is null) execute function public.booking_keep_days();

-- ── 4. and 5. The purge ─────────────────────────────────────────────────────────────────────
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
 * addresses 6 months after they were last blocked.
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
  logged integer;
  blocked integer;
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

  -- The team's log: the entries about bookings alone. Refunds, decisions and everything else in it stay.
  delete from public.audit_log l where l.action like 'booking.%' and l.at < moment - interval '12 months';
  get diagnostics logged = row_count;
  -- created_at is the last time the address was blocked (admin_block_ip renews it).
  delete from public.blocked_ips i where i.created_at < moment - interval '6 months';
  get diagnostics blocked = row_count;
  return jsonb_build_object('expired', expired_rows, 'emptied', emptied, 'purged', purged, 'holds', holds,
    'closed', closed, 'limits', limits, 'outbox', outbox, 'busy', busy, 'log', logged, 'blocked', blocked);
end;
$$;

-- ── 6. Once: the proofs of the e-mails of everybody forgotten before today ───────────────────
delete from public.booking_notifications n using public.booking_events e
  where e.booking_id = n.booking_id and e.action = 'forgotten';

-- ── 2. Once: the acceptances of before ──────────────────────────────────────────────────────
-- Last, so that hardly anything can be accepted between this copy and the end of the file. booking_settings is not
-- locked for it: whoever saves a booking holds it and may be waiting for bookings. Safe to run again (go-live step 27).
insert into public.booking_dpa_acceptances (profile_id, version, accepted_at)
  select s.profile_id, s.dpa_version, s.dpa_accepted_at from public.booking_settings s
  where s.dpa_version is not null and s.dpa_accepted_at is not null
on conflict do nothing;
