-- Appointment booking, slice 5 after its review: the outbox's last word before a send, the ids and the subject of an
-- attempt, the polling's first minute, the owner's resend of an unclear e-mail and the visitor's reason in the creator's
-- copy (ADR 0110 §11, §12; docs/DECISIONS/0110-appointments.md, "Merge notes", B5 review; plan B5 items 7 and 9).
--
-- New:
-- - booking_notifications.sent_subject: the exact subject of the attempt in flight, written right before the send and
--   settled against (B5-R6: a subject rendered again at settle time can differ after a deploy, an ICU update or a mail
--   service that drops the Arabic isolate marks); cleared whenever the row leaves 'queued' or its snapshot is emptied;
-- - booking_notifications.previous_provider_ids (at most 10): the provider's ids of earlier attempts of the row. A reset
--   (the owner's resend, the visitor's correction) that clears provider_id keeps it here, and a done that lost its row
--   (a cancel or a move superseded it while the e-mail was on its way) records the id it got, so settling a later
--   attempt never takes one of these e-mails for its own (B5-R5);
-- - booking_notification_start(notification, start_claim, subject, margin_seconds), service role only: the sender's last
--   word right before a send, under the row's lock (B5-R3, B5-R4). True only while the row is still queued under this
--   claim, has no unsettled attempt, has not reached its expiry and holds at least margin_seconds of its lease; a
--   reminder also needs its booking confirmed, of the same sequence and before the reminder's cut-off. It starts the
--   attempt now (attempted_at) and keeps the subject. False changes nothing: the sender releases the row;
-- - booking_notification_owned(ids), service role only: which of the listed provider ids any row holds already, as its
--   provider_id or among its previous ones;
-- - booking_provider_ids_with(ids, id), internal: the list with the id added, the newest 10 kept.
--
-- Copied whole, each changed only as its comment says:
-- - booking_notification_attempt() from 20261221110000_booking_scheduler.sql (the trigger): keeps an id a reset drops,
--   clears sent_subject with the snapshot;
-- - booking_notifications_load(uuid[]) from the same file, dropped and created again (its result gains sent_subject);
-- - booking_notification_done(...) from the same file: a 'sent' or 'found' for a row no longer under the claim still
--   records the id on the row (it changes no state and answers null, as before);
-- - booking_notifications_polling(integer) from the same file: only rows sent at least a minute ago (the test review's
--   EG1 race; a mail service's state is not final within the first minute either);
-- - booking_owner_resend(uuid, uuid) from 20261220120000_booking_review.sql: a row in state 'unknown' is refused
--   ('linkyo:state', detail 'unknown'; B5-R7). Its send may have gone; only the dashboard kept it back before;
-- - booking_snapshot(bookings, text, text) from 20261220100000_bookings.sql: an owner_cancelled row of a booking the
--   visitor cancelled carries their reason as visitorReason (the B5 review's F3: the manage page tells the visitor the
--   creator sees it). Erasure already nulls cancel_reason and empties snapshots.
-- The replaced functions keep their signatures, security definer, search_path, lock_timeout and grants.
--
-- Tests: supabase/tests/bookings_scheduler.test.sql ("The B5 review"), bookings.test.sql (F3, EW19, B5-R3 on a
-- reminder, B5-R7); apps/web/src/features/bookings/server/outbox.test.ts.
-- Hosted: docs/SUPABASE_SETUP.md entry 25, after entry 24. Never apply it to the hosted project without the founder's
-- go-ahead.
--
-- Rollback (in this order):
--   drop function public.booking_notification_start(uuid, uuid, text, integer),
--     public.booking_notification_owned(text[]);
--   drop function public.booking_notifications_load(uuid[]);
--   run the definitions of booking_notification_attempt, booking_notifications_load (with its revoke and grant),
--     booking_notification_done and booking_notifications_polling from 20261221110000_booking_scheduler.sql, of
--     booking_owner_resend from 20261220120000_booking_review.sql and of booking_snapshot from
--     20261220100000_bookings.sql again;
--   drop function public.booking_provider_ids_with(text[], text);
--   drop index public.booking_notifications_provider, public.booking_notifications_previous;
--   alter table public.booking_notifications drop constraint previous_provider_ids_size,
--     drop column previous_provider_ids, drop column sent_subject;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.booking_notification_done(uuid, uuid, text, text, text, boolean)') is null
    or to_regprocedure('public.booking_owner_resend(uuid, uuid)') is null
    or to_regprocedure('public.booking_snapshot(public.bookings, text, text)') is null then
    raise exception 'booking_send_review needs 20261220120000_booking_review.sql and 20261221110000_booking_scheduler.sql first';
  end if;
end;
$$;

-- ── The outbox: the subject sent, the ids of earlier attempts ───────────────────────────────
alter table public.booking_notifications
  add column sent_subject text constraint sent_subject_length check (sent_subject is null or char_length(sent_subject) <= 300),
  add column previous_provider_ids text[] not null default '{}'
    constraint previous_provider_ids_size check (cardinality(previous_provider_ids) <= 10);
-- Settling and the delivery word look rows up by the provider's id.
create index booking_notifications_provider on public.booking_notifications (provider_id) where provider_id is not null;
create index booking_notifications_previous on public.booking_notifications using gin (previous_provider_ids)
  where cardinality(previous_provider_ids) > 0;

/** The list with one id added (once, at most 200 characters), the newest 10 kept. */
create function public.booking_provider_ids_with(ids text[], id text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when nullif(left(coalesce(id, ''), 200), '') is null or left(id, 200) = any (coalesce(ids, '{}')) then coalesce(ids, '{}')
    else (array_append(coalesce(ids, '{}'), left(id, 200)))[greatest(cardinality(coalesce(ids, '{}')) + 1 - 9, 1):]
  end;
$$;
revoke execute on function public.booking_provider_ids_with(text[], text) from public, anon, authenticated;

/**
 * Every claim is an attempt (MAIL-1b's pre-send marker): a row that gets a claim, inserted claimed by a visitor
 * function, claimed by the job or by id, or reset with a claim, records the moment in attempted_at. When the row still
 * held an earlier claim that no done cleared (the sender stopped, or is still in flight), that earlier attempt may
 * have reached the provider: it moves into unsettled_at, and the sender settles it through the provider's list before
 * anything goes again. A reset of a row that had left 'queued' (a deliberate resend) clears the marker; a row that
 * expires while unsettled becomes 'unknown'.
 * B5 review: an id a reset drops moves into previous_provider_ids (R5), and the subject of an attempt goes with the
 * snapshot (R6).
 */
create or replace function public.booking_notification_attempt() returns trigger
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
  -- B5-R5: the e-mail an earlier attempt sent stays this row's, so settling a later attempt never takes it.
  if tg_op = 'UPDATE' and old.provider_id is not null and new.provider_id is null then
    new.previous_provider_ids := public.booking_provider_ids_with(new.previous_provider_ids, old.provider_id);
  end if;
  -- B5-R6: the subject names the service, so it goes when the snapshot does.
  if new.state <> 'queued' or new.snapshot = '{}'::jsonb then
    new.sent_subject := null;
  end if;
  return new;
end;
$$;

/**
 * The rows a sender holds, with what it needs to send or settle them (service role only): the claim and its lease,
 * the attempt markers, the subject of an attempt in flight and the snapshot. The sender keeps only the rows whose claim
 * is still its own.
 */
drop function public.booking_notifications_load(uuid[]);
create function public.booking_notifications_load(ids uuid[])
returns table (id uuid, claim uuid, claimed_until timestamptz, state text, kind text, recipient text, booking_id uuid,
  profile_id uuid, sequence integer, nth smallint, attempts smallint, due_at timestamptz, expires_at timestamptz,
  attempted_at timestamptz, unsettled_at timestamptz, settle_looks smallint, sent_subject text, snapshot jsonb)
language sql stable security definer set search_path = '' as $$
  select n.id, n.claim, n.claimed_until, n.state, n.kind, n.recipient, n.booking_id, n.profile_id, n.sequence, n.nth,
    n.attempts, n.due_at, n.expires_at, n.attempted_at, n.unsettled_at, n.settle_looks, n.sent_subject, n.snapshot
  from public.booking_notifications n
  where n.id = any (coalesce(ids, '{}'))
  order by n.created_at, n.nth;
$$;

/**
 * The sender's last word right before a send (B5-R3, B5-R4), under the row's lock: true only while the row is still
 * queued under this claim, has no unsettled attempt, has not reached its expiry and holds at least margin_seconds of its
 * lease (a send takes up to 8 s, and a lease that lapses mid-send would let another sender take the row). A reminder
 * also needs its booking confirmed, of the same sequence and before the reminder's cut-off (a cancel or a move between
 * the sender's load and its send supersedes the row, which this sees). True starts the attempt now (attempted_at, which
 * settling reads) and keeps the exact subject sent (sent_subject, B5-R6). False changes nothing; the sender releases
 * the row.
 */
create function public.booking_notification_start(notification uuid, start_claim uuid, subject text, margin_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  n public.booking_notifications;
  b public.bookings;
  moment timestamptz;
begin
  select * into n from public.booking_notifications x
    where x.id = notification and x.claim = start_claim and x.state = 'queued'
    for update;
  if not found then
    return false;
  end if;
  moment := public.booking_clock();
  if n.claimed_until is null or n.claimed_until < moment + make_interval(secs => greatest(coalesce(margin_seconds, 0), 0))
      or n.unsettled_at is not null or n.expires_at <= moment then
    return false;
  end if;
  if n.kind = 'reminder' then
    select * into b from public.bookings x where x.id = n.booking_id;
    if b.id is null or b.status <> 'confirmed' or b.sequence <> n.sequence
        or moment >= b.starts_at - make_interval(mins => public.booking_limit('reminder_cutoff_minutes')) then
      return false;
    end if;
  end if;
  update public.booking_notifications x set attempted_at = moment, sent_subject = nullif(left(coalesce(subject, ''), 300), '')
    where x.id = n.id;
  return true;
end;
$$;

/** Which of these provider ids a row already holds, as its provider_id or among its previous ones (B5-R5). */
create function public.booking_notification_owned(ids text[]) returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct i.id from unnest(coalesce(ids, '{}')) as i (id)
  where exists (select 1 from public.booking_notifications n where n.provider_id = i.id)
    or exists (select 1 from public.booking_notifications n
      where cardinality(n.previous_provider_ids) > 0 and n.previous_provider_ids @> array[i.id]);
$$;

/**
 * What became of one claimed row (ADR §12; MAIL-1). Changes nothing (answers null) unless the row is still queued under
 * this claim. Outcomes:
 * - 'sent': the provider took it (provider_id); delivery 'accepted', the snapshot emptied;
 * - 'failed': with `permanent` the row fails at once; otherwise the provider said it did not take it (429, 503, a
 *   refused request) and the row backs off 1, 5, 15, 60, 60 minutes, failing at the 6th try and expiring instead of
 *   waiting past expires_at;
 * - 'uncertain': no answer (a timeout, a lost connection, a gateway's 500, 502, 504 or 408): the attempt becomes
 *   unsettled and the row waits a minute for the provider's list to catch up; never resent before it is settled;
 * - 'found': the list holds exactly this e-mail (provider_id): sent;
 * - 'not_found': the list holds nothing; the first time the row looks again a minute later, the second time the
 *   attempt is settled as not sent and the row is due at once;
 * - 'unknown': the list failed or matched more than one e-mail: the row stops as 'unknown' for a manual check;
 * - 'released': the sender took the row but never tried it (its run ran out of time, its last word said no, the mail
 *   service refused the account): no attempt, no try counted.
 * Every outcome that leaves the row queued clears attempted_at: the attempt is closed, so the next claim is clean. A
 * settled "not sent" waits the backoff of the tries so far and fails after 6, as a refused send does.
 * B5 review (R5): a 'sent' or 'found' whose row is no longer under this claim (a cancel or a move superseded it, a reset
 * took it over) still records the id on the row, so that e-mail is never taken for a later attempt's.
 * error_code is a code (^[a-z0-9_]{1,40}$), never an address. Answers the row's new state.
 */
create or replace function public.booking_notification_done(notification uuid, done_claim uuid, outcome text,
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
    if outcome in ('sent', 'found') and id_given is not null then
      update public.booking_notifications x
        set previous_provider_ids = public.booking_provider_ids_with(x.previous_provider_ids, id_given)
        where x.id = notification and x.provider_id is distinct from id_given;
    end if;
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
    -- The sender took the row but did not try it (its run ran out of time, its last word said no, the mail service
    -- refused the account): no attempt, no try counted.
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

/**
 * The sent rows whose delivery the job asks the provider about: accepted between 48 hours and a minute ago, oldest
 * first. The first minute is left out (the test review's EG1 race): the provider's state is not final that fast, and the
 * dashboard says "Unterwegs" in it.
 */
create or replace function public.booking_notifications_polling(max_rows integer)
returns table (id uuid, provider_id text)
language sql stable security definer set search_path = '' as $$
  select n.id, n.provider_id from public.booking_notifications n
  where n.state = 'sent' and n.delivery = 'accepted' and n.provider_id is not null
    and n.sent_at > public.booking_clock() - interval '48 hours'
    and n.sent_at <= public.booking_clock() - interval '1 minute'
  order by n.sent_at
  limit greatest(least(coalesce(max_rows, 0), 50), 0);
$$;

revoke execute on function public.booking_notifications_load(uuid[]),
  public.booking_notification_start(uuid, uuid, text, integer), public.booking_notification_owned(text[])
  from public, anon, authenticated;
grant execute on function public.booking_notifications_load(uuid[]),
  public.booking_notification_start(uuid, uuid, text, integer), public.booking_notification_owned(text[])
  to service_role;

-- ── The owner's resend (B5-R7) ──────────────────────────────────────────────────────────────
/**
 * "Erneut senden" for one visitor e-mail of the current state (ADR §12 "Resend"): the row is reset (queued, attempts
 * 0, due now, snapshot rebuilt from the booking), never duplicated; unclaimed for the route. A row of an earlier
 * sequence answers 'linkyo:state', one past its expiry 'linkyo:too_late'; a row being sent right now is left alone.
 * A row in state 'unknown' (an attempt nobody could settle: it may have gone out) answers 'linkyo:state' with detail
 * 'unknown' (B5 review R7): resending it could reach the person twice, so the owner checks with them instead.
 * Codes are resent by the visitor only. (A message given with the first send is not kept: snapshots are emptied once
 * sent.) At most owner_resends_booking_day (3) a Berlin day for one booking ('linkyo:limit', detail 'resend'), each
 * within the address's cap across Linkyo (booking_mail_take; 'linkyo:limit', detail 'email').
 */
create or replace function public.booking_owner_resend(account uuid, notification uuid) returns jsonb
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
  if row_before.state = 'unknown' then
    raise exception 'linkyo:state' using errcode = 'P0001', detail = 'unknown';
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

-- ── The creator's copy of a visitor's cancellation (F3) ─────────────────────────────────────
/**
 * What a mail needs if the booking or the account is gone: the booking as copied, the visitor's details and the
 * creator's name, zone, language, address for owner mail (notify_email only once verified, else the account's) and
 * legal contact. Read only by the server's sender; never by an owner (my_booking_notifications leaves it out).
 * B5 review F3: the creator's copy of a cancellation the visitor made carries the reason they gave (visitorReason),
 * which the manage page promises the creator sees.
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
        'policy', s.policy, 'paymentNote', s.payment_note, 'cancelUntilMinutes', s.cancel_until_minutes,
        'legal', case when public.legal_is_complete(si.legal) then jsonb_build_object('name', si.legal ->> 'name',
          'address', si.legal ->> 'address', 'email', si.legal ->> 'email') end)
      from public.profiles p
      left join public.booking_settings s on s.profile_id = p.id
      left join public.sites si on si.profile_id = p.id
      left join public.site_releases r on r.profile_id = p.id
      left join auth.users u on u.id = p.id
      where p.id = b.profile_id))
    || case when mail_kind = 'owner_cancelled' and b.status = 'cancelled_visitor' and b.cancel_reason is not null
      then jsonb_build_object('visitorReason', b.cancel_reason) else '{}'::jsonb end;
$$;
