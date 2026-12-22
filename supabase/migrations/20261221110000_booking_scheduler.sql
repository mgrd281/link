-- Appointment booking, slice 5: the scheduler and the outbox's sender side (ADR 0110 §3, §4, §11, §12, §17;
-- docs/DECISIONS/0110-appointments.md; plan phase B5 items 1, 3, 7 (MAIL-1) and 9 (MAIL-1b)).
--
-- New:
-- - pg_net (schema extensions; its functions and tables live in schema net). The plan's revoke of usage on schema net
--   from anon and authenticated cannot run here (Supabase grants it as supabase_admin; see below); clients are kept out
--   by the Data API's schema list and by no client-executable function calling net.*;
-- - the enum public.worker_job ('bookings'; 'booking-calendars' comes with slice 7, 'storage-purge' and 'report-digest'
--   only with the maintenance jobs' own migration, owner decision 24);
-- - worker_origin_ok(origin, env) and worker_call(job): the job's address comes from a constant map inside the function,
--   the origin, the bearer secret and the environment from Vault ('worker_origin', 'worker_secret', 'worker_env'); an
--   origin must be https://<host> unless worker_env is 'local' (written only by apps/web/scripts/local-booking-vault.mjs,
--   never by a go-live step), which also admits http://localhost, 127.0.0.1 and host.docker.internal with a port; the
--   call times out after 5 s (the route answers 202 at once). Execute only for its owner (the cron jobs run as it);
-- - pg_cron: 'linkyo-booking-notify' (every 5 minutes, worker_call('bookings')) and 'linkyo-cron-history' (04:13 UTC:
--   cron.job_run_details older than 7 days; the tick alone writes 1,440 rows a day, B2's open risk);
-- - the outbox: state 'unknown' (an attempt whose outcome nobody can tell: never resent, a manual check), the pre-send
--   marker attempted_at (MAIL-1b: written whenever a row is claimed, by any path, through a trigger), unsettled_at (the
--   attempt that must be settled through the provider's list of sent e-mails before the row may go again) and
--   settle_looks (how many lists found nothing: the second, a minute after the first, proves nothing went);
-- - for the server (service role): booking_notifications_load(ids), booking_notification_done(id, claim, outcome,
--   provider_id, error_code, permanent), booking_notifications_polling(max_rows), booking_notification_delivery(
--   provider_id, delivery) and booking_heartbeat_beat(job, ok);
-- - for everybody: booking_job_fresh(job, minutes) (whether a job's heartbeat is that young; no account data),
--   behind siteState().bookingReminders.
--
-- MAIL-1b. A sender that stops after the provider took an e-mail and before booking_notification_done leaves its row
-- queued under a claim that lapses. The trigger booking_notification_attempt sees the next claim of such a row (the old
-- claim still set, never cleared by a done) and moves the old attempt into unsettled_at, so the sender reconciles
-- instead of sending blind. A row that reaches its expiry while unsettled becomes 'unknown', never 'expired' ("Nicht
-- gesendet" would be a claim nobody can make). A deliberate reset (the owner's resend, the visitor's correction) of a
-- row that had left 'queued' clears the marker.
--
-- Tests: supabase/tests/bookings_scheduler.test.sql; ai.test.sql's list of cron jobs gains the two jobs here.
-- Hosted: docs/SUPABASE_SETUP.md entry 24 and the Vault snippet (O.7d). Never apply it to the hosted project without the
-- founder's go-ahead.
--
-- Rollback (pg_net stays; booking_limit keeps its send_tries entry, which nothing reads then; rows in state 'unknown'
-- become 'failed' before the old check returns):
--   select cron.unschedule('linkyo-booking-notify');
--   select cron.unschedule('linkyo-cron-history');
--   drop trigger booking_notification_attempt on public.booking_notifications;
--   drop function public.booking_notification_attempt(), public.booking_job_fresh(text, integer),
--     public.booking_heartbeat_beat(text, boolean), public.booking_notification_delivery(text, text),
--     public.booking_notifications_polling(integer),
--     public.booking_notification_done(uuid, uuid, text, text, text, boolean),
--     public.booking_notifications_load(uuid[]), public.worker_call(public.worker_job),
--     public.worker_origin_ok(text, text);
--   drop type public.worker_job;
--   drop index public.booking_notifications_polling;
--   update public.booking_notifications set state = 'failed', last_error = 'unsettled' where state = 'unknown';
--   alter table public.booking_notifications drop constraint state_known, drop constraint settle_looks_range,
--     drop column settle_looks, drop column unsettled_at, drop column attempted_at,
--     add constraint state_known check (state in ('queued', 'sent', 'failed', 'expired', 'superseded'));

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.booking_notifications') is null or to_regclass('public.booking_heartbeat') is null
    or to_regprocedure('public.booking_notifications_claim(integer, integer, boolean)') is null
    or to_regprocedure('public.booking_owner_of(uuid)') is null then
    raise exception 'booking_scheduler needs 20261220100000_bookings.sql and 20261220120000_booking_review.sql first';
  end if;
  if to_regnamespace('vault') is null then
    raise exception 'booking_scheduler needs Supabase Vault (schema vault)';
  end if;
end;
$$;

create extension if not exists pg_net with schema extensions;

-- pg_net's own tables hold each request's headers (the bearer secret), and net.http_post would be an open request
-- forwarder. Supabase grants usage on schema net and execute on its functions to anon and authenticated as
-- supabase_admin (event trigger issue_pg_net_access), and grants its tables to PUBLIC; the migration role (postgres) is
-- not that grantor and cannot revoke them ("no privileges could be revoked"). What keeps clients out instead, proven in
-- bookings_scheduler.test.sql and over HTTP: the Data API exposes only public and graphql_public (config.toml; PGRST106
-- for schema net), and no function a client role may execute calls net.*. worker_call, the only caller, is executable
-- by its owner alone.

-- ── The outbox: 'unknown', the pre-send marker and the settling of an unanswered attempt ────────
alter table public.booking_notifications drop constraint state_known;
alter table public.booking_notifications
  add constraint state_known check (state in ('queued', 'sent', 'failed', 'expired', 'superseded', 'unknown')),
  add column attempted_at timestamptz,
  add column unsettled_at timestamptz,
  add column settle_looks smallint not null default 0 constraint settle_looks_range check (settle_looks between 0 and 2);
create index booking_notifications_polling on public.booking_notifications (sent_at)
  where state = 'sent' and delivery = 'accepted';

/**
 * Every claim is an attempt (MAIL-1b's pre-send marker): a row that gets a claim, inserted claimed by a visitor
 * function, claimed by the job or by id, or reset with a claim, records the moment in attempted_at. When the row still
 * held an earlier claim that no done cleared (the sender stopped, or is still in flight), that earlier attempt may
 * have reached the provider: it moves into unsettled_at, and the sender settles it through the provider's list before
 * anything goes again. A reset of a row that had left 'queued' (a deliberate resend) clears the marker; a row that
 * expires while unsettled becomes 'unknown'.
 */
create function public.booking_notification_attempt() returns trigger
language plpgsql set search_path = '' as $$
declare
  -- The row still holds an attempt no done closed: a claim, its attempted_at, and this write keeps that attempted_at
  -- (booking_notification_done clears it whenever it closes an attempt and leaves the row queued).
  open_attempt boolean := tg_op = 'UPDATE' and old.state = 'queued' and old.claim is not null and old.attempted_at is not null
    and new.attempted_at is not distinct from old.attempted_at;
begin
  if open_attempt and new.state = 'queued' and new.claim is distinct from old.claim then
    -- A new claim, or a reset that drops the claim (booking_notify with no claim): the old attempt may have gone.
    new.unsettled_at := coalesce(new.unsettled_at, old.attempted_at);
  end if;
  if tg_op = 'UPDATE' and old.state <> 'queued' and new.state = 'queued' then
    new.unsettled_at := null;
    new.settle_looks := 0;
  end if;
  if new.claim is not null and (tg_op = 'INSERT' or new.claim is distinct from old.claim) then
    new.attempted_at := public.booking_clock();
  end if;
  if new.state = 'expired' and (new.unsettled_at is not null or open_attempt) then
    new.state := 'unknown';
    new.last_error := 'unsettled';
  end if;
  return new;
end;
$$;
create trigger booking_notification_attempt before insert or update on public.booking_notifications
  for each row execute function public.booking_notification_attempt();
revoke execute on function public.booking_notification_attempt() from public, anon, authenticated, service_role;

/**
 * The rows a sender holds, with what it needs to send or settle them (service role only): the claim and its lease,
 * the attempt markers and the snapshot. The sender keeps only the rows whose claim is still its own.
 */
create function public.booking_notifications_load(ids uuid[])
returns table (id uuid, claim uuid, claimed_until timestamptz, state text, kind text, recipient text, booking_id uuid,
  profile_id uuid, sequence integer, nth smallint, attempts smallint, due_at timestamptz, expires_at timestamptz,
  attempted_at timestamptz, unsettled_at timestamptz, settle_looks smallint, snapshot jsonb)
language sql stable security definer set search_path = '' as $$
  select n.id, n.claim, n.claimed_until, n.state, n.kind, n.recipient, n.booking_id, n.profile_id, n.sequence, n.nth,
    n.attempts, n.due_at, n.expires_at, n.attempted_at, n.unsettled_at, n.settle_looks, n.snapshot
  from public.booking_notifications n
  where n.id = any (coalesce(ids, '{}'))
  order by n.created_at, n.nth;
$$;

/**
 * What became of one claimed row (ADR §12; MAIL-1). Changes nothing (answers null) unless the row is still queued under
 * this claim. Outcomes:
 * - 'sent': the provider took it (provider_id); delivery 'accepted', the snapshot emptied;
 * - 'failed': with `permanent` the row fails at once; otherwise the provider said it did not take it (5xx, 429, a
 *   refused request) and the row backs off 1, 5, 15, 60, 60 minutes, failing at the 6th try and expiring instead of
 *   waiting past expires_at;
 * - 'uncertain': no answer (a timeout, a lost connection): the attempt becomes unsettled and the row waits a minute
 *   for the provider's list to catch up; never resent before it is settled;
 * - 'found': the list holds exactly this e-mail (provider_id): sent;
 * - 'not_found': the list holds nothing; the first time the row looks again a minute later, the second time the
 *   attempt is settled as not sent and the row is due at once;
 * - 'unknown': the list failed or matched more than one e-mail: the row stops as 'unknown' for a manual check;
 * - 'released': the sender took the row but never tried it (its run ran out of time): no attempt, no try counted.
 * Every outcome that leaves the row queued clears attempted_at: the attempt is closed, so the next claim is clean. A
 * settled "not sent" waits the backoff of the tries so far and fails after 6, as a refused send does.
 * error_code is a code (^[a-z0-9_]{1,40}$), never an address. Answers the row's new state.
 */
create function public.booking_notification_done(notification uuid, done_claim uuid, outcome text,
  provider_id text default null, error_code text default null, permanent boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  n public.booking_notifications;
  moment timestamptz := public.booking_clock();
  tries integer;
  wait_minutes integer;
  next_due timestamptz;
  code text := case when coalesce(error_code, '') ~ '^[a-z0-9_]{1,40}$' then error_code end;
  id_given text := nullif(left(coalesce(provider_id, ''), 200), '');
begin
  if outcome not in ('sent', 'failed', 'uncertain', 'found', 'not_found', 'unknown', 'released') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'outcome';
  end if;
  select * into n from public.booking_notifications x
    where x.id = notification and x.claim = done_claim and x.state = 'queued'
    for update;
  if not found then
    return null;
  end if;

  if outcome in ('sent', 'found') then
    if id_given is null then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'provider_id';
    end if;
    update public.booking_notifications x set state = 'sent', delivery = 'accepted', provider_id = id_given,
        sent_at = case when outcome = 'found' then coalesce(n.unsettled_at, moment) else moment end,
        finished_at = moment, attempts = least(x.attempts + case when outcome = 'sent' then 1 else 0 end, 20),
        last_error = null, permanent = false, snapshot = '{}'::jsonb, claim = null, claimed_until = null,
        unsettled_at = null, settle_looks = 0
      where x.id = n.id;
    return 'sent';
  end if;

  if outcome = 'unknown' then
    update public.booking_notifications x set state = 'unknown', last_error = coalesce(code, 'unsettled'),
        finished_at = moment, snapshot = '{}'::jsonb, claim = null, claimed_until = null
      where x.id = n.id;
    return 'unknown';
  end if;

  if outcome = 'released' then
    -- The sender took the row but did not try it (its run ran out of time): no attempt, no try counted.
    update public.booking_notifications x set claim = null, claimed_until = null, attempted_at = null where x.id = n.id;
    return 'queued';
  end if;

  if outcome = 'uncertain' then
    next_due := moment + interval '1 minute';
    update public.booking_notifications x set attempts = least(x.attempts + 1, 20), last_error = coalesce(code, 'timeout'),
        unsettled_at = coalesce(n.unsettled_at, n.attempted_at, moment), settle_looks = 0, due_at = next_due,
        claim = null, claimed_until = null, attempted_at = null,
        state = case when next_due >= x.expires_at then 'unknown' else 'queued' end,
        finished_at = case when next_due >= x.expires_at then moment end,
        snapshot = case when next_due >= x.expires_at then '{}'::jsonb else x.snapshot end
      where x.id = n.id;
    return case when next_due >= n.expires_at then 'unknown' else 'queued' end;
  end if;

  if outcome = 'not_found' then
    if n.unsettled_at is null then
      raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'unsettled';
    end if;
    if n.settle_looks = 0 then
      next_due := moment + interval '1 minute';
      update public.booking_notifications x set settle_looks = 1, due_at = next_due, claim = null, claimed_until = null,
          attempted_at = null,
          state = case when next_due >= x.expires_at then 'unknown' else 'queued' end,
          last_error = case when next_due >= x.expires_at then 'unsettled' else x.last_error end,
          finished_at = case when next_due >= x.expires_at then moment end,
          snapshot = case when next_due >= x.expires_at then '{}'::jsonb else x.snapshot end
        where x.id = n.id;
      return case when next_due >= n.expires_at then 'unknown' else 'queued' end;
    end if;
    -- The second empty list: nothing went. After 6 tries the row fails; else it is due again after the backoff of
    -- the tries so far (at once when none was counted: a sender that stopped before its done, MAIL-1b).
    if n.attempts >= public.booking_limit('send_tries') then
      update public.booking_notifications x set state = 'failed', last_error = 'tries', finished_at = moment,
          snapshot = '{}'::jsonb, claim = null, claimed_until = null, attempted_at = null, unsettled_at = null,
          settle_looks = 0
        where x.id = n.id;
      return 'failed';
    end if;
    next_due := moment + make_interval(mins => case when n.attempts = 0 then 0 else (array[1, 5, 15, 60, 60])[least(n.attempts, 5)] end);
    update public.booking_notifications x set unsettled_at = null, settle_looks = 0, due_at = next_due, claim = null,
        claimed_until = null, attempted_at = null,
        state = case when next_due >= x.expires_at then 'expired' else 'queued' end,
        finished_at = case when next_due >= x.expires_at then moment end,
        snapshot = case when next_due >= x.expires_at then '{}'::jsonb else x.snapshot end
      where x.id = n.id;
    return case when next_due >= n.expires_at then 'expired' else 'queued' end;
  end if;

  -- outcome = 'failed'
  tries := least(n.attempts + 1, 20);
  if permanent or tries >= public.booking_limit('send_tries') then
    update public.booking_notifications x set state = 'failed', attempts = tries, permanent = coalesce(booking_notification_done.permanent, false),
        last_error = coalesce(code, 'failed'), finished_at = moment, snapshot = '{}'::jsonb, claim = null,
        claimed_until = null
      where x.id = n.id;
    return 'failed';
  end if;
  wait_minutes := (array[1, 5, 15, 60, 60])[least(tries, 5)];
  next_due := moment + make_interval(mins => wait_minutes);
  if next_due >= n.expires_at then
    update public.booking_notifications x set state = 'expired', attempts = tries, last_error = coalesce(code, 'failed'),
        finished_at = moment, snapshot = '{}'::jsonb, claim = null, claimed_until = null, attempted_at = null
      where x.id = n.id;
    return 'expired';
  end if;
  update public.booking_notifications x set attempts = tries, last_error = coalesce(code, 'failed'), due_at = next_due,
      claim = null, claimed_until = null, attempted_at = null
    where x.id = n.id;
  return 'queued';
end;
$$;

/** The sent rows whose delivery the job asks the provider about: accepted in the last 48 hours, oldest first. */
create function public.booking_notifications_polling(max_rows integer)
returns table (id uuid, provider_id text)
language sql stable security definer set search_path = '' as $$
  select n.id, n.provider_id from public.booking_notifications n
  where n.state = 'sent' and n.delivery = 'accepted' and n.provider_id is not null
    and n.sent_at > public.booking_clock() - interval '48 hours'
  order by n.sent_at
  limit greatest(least(coalesce(max_rows, 0), 50), 0);
$$;

/**
 * The provider's word on a sent e-mail: 'delivered' (handed to the receiving server) or 'undeliverable' (a failure or a
 * bounce). Only an accepted row moves, and never back. Answers how many rows changed.
 */
create function public.booking_notification_delivery(sent_id text, delivery text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
begin
  if delivery not in ('delivered', 'undeliverable') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'delivery';
  end if;
  update public.booking_notifications n set delivery = booking_notification_delivery.delivery
    where n.provider_id = sent_id and n.state = 'sent' and n.delivery = 'accepted';
  get diagnostics changed = row_count;
  return changed;
end;
$$;

/** A job's run: last_run_at always, last_ok_at when it ended well. */
create function public.booking_heartbeat_beat(job text, ok boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.booking_heartbeat as h (job, last_run_at, last_ok_at)
    values (job, public.booking_clock(), case when ok then public.booking_clock() end)
  on conflict (job) do update set last_run_at = excluded.last_run_at,
    last_ok_at = coalesce(excluded.last_ok_at, h.last_ok_at);
$$;

/** Whether a job ended well within the last `minutes` (siteState().bookingReminders asks it for 'bookings', 15). */
create function public.booking_job_fresh(job text, minutes integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select h.last_ok_at > now() - make_interval(mins => greatest(coalesce(minutes, 0), 0))
    from public.booking_heartbeat h where h.job = booking_job_fresh.job), false);
$$;

revoke execute on function public.booking_notifications_load(uuid[]),
  public.booking_notification_done(uuid, uuid, text, text, text, boolean),
  public.booking_notifications_polling(integer), public.booking_notification_delivery(text, text),
  public.booking_heartbeat_beat(text, boolean), public.booking_job_fresh(text, integer)
  from public, anon, authenticated;
grant execute on function public.booking_notifications_load(uuid[]),
  public.booking_notification_done(uuid, uuid, text, text, text, boolean),
  public.booking_notifications_polling(integer), public.booking_notification_delivery(text, text),
  public.booking_heartbeat_beat(text, boolean), public.booking_job_fresh(text, integer)
  to service_role;
grant execute on function public.booking_job_fresh(text, integer) to anon, authenticated;

-- ── The send tries (mirrors sendTries in apps/web/src/features/bookings/limits.ts) ──────────
-- booking_limit() is replaced whole (copied from 20261220120000_booking_review.sql) with one name added.
/** Every number of the bookings in SQL (ADR §5, §10, §12, §17), with send_tries (§12: at most 6 tries of one e-mail). */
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
  end;
  if value is null then
    raise exception 'linkyo:unknownLimit' using errcode = 'P0001', detail = coalesce(limit_name, 'null');
  end if;
  return value;
end;
$$;

-- ── Waking the job: worker_call (ADR §12 "Waking the job on every plan") ─────────────────────
create type public.worker_job as enum ('bookings');
revoke usage on type public.worker_job from public, anon, authenticated;

/**
 * Whether pg_net may post the bearer secret to this origin: https://<host> with lower-case letters, digits, dots and
 * dashes, nothing else; http://localhost, 127.0.0.1 or host.docker.internal (with a port) only while worker_env is
 * 'local', which only the local script writes. A hosted Vault set by mistake to a local address is refused.
 */
create function public.worker_origin_ok(origin text, env text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(origin ~ '^https://[a-z0-9.-]+$'
    or (env = 'local' and origin ~ '^http://(localhost|127\.0\.0\.1|host\.docker\.internal)(:[0-9]{1,5})?$'), false);
$$;
revoke execute on function public.worker_origin_ok(text, text) from public, anon, authenticated;

/**
 * Wakes one job's route: a POST to the origin from Vault plus the job's fixed path, with the bearer secret from Vault,
 * timing out after 5 s (the route answers 202 at once and works in after()). Answers pg_net's request id, or null with
 * a notice while Vault holds no origin or secret yet (a database before go-live step O.7d). An origin that
 * worker_origin_ok refuses raises 'linkyo:origin'. Executable by its owner only: the cron jobs run as it.
 */
create function public.worker_call(job public.worker_job) returns bigint
language plpgsql set search_path = '' as $$
declare
  job_path text := case job when 'bookings' then '/api/maintenance/bookings' end;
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

-- ── pg_cron (as postgres) ───────────────────────────────────────────────────────────────────
select cron.schedule('linkyo-booking-notify', '*/5 * * * *', $$select public.worker_call('bookings')$$);
select cron.schedule('linkyo-cron-history', '13 4 * * *',
  $$delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '7 days'$$);
