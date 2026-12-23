-- The team console's side of the bookings (programme B8 items 1 and 1a; ADR 0110 §4, §15, §17; ADR 0128 for the
-- second factor).
--
-- New:
-- - the permissions bookings.view (owner, admin, viewer) and bookings.manage (owner, admin); editors get neither;
-- - reads with the visitor masked ("J•••", "j•••@g•••"), bookings.view: admin_bookings_summary(days),
--   admin_bookings_account(customer), admin_booking(ref);
-- - admin_booking_resend(ref, notification), bookings.manage: one visitor e-mail once more;
-- - with a code typed in the last 10 minutes whatever the team's switch says (require_step_up(true)), bookings.manage:
--   admin_booking_contact(ref, reason), admin_booking_cancel(ref, reason), admin_booking_find(email) and
--   admin_bookings_cancel_future(customer);
-- - internal: booking_mask_name(text), booking_mask_email(text), booking_team_limit(text, integer), booking_stopped(uuid),
--   booking_mail_fits(text, text), booking_notify_cancelled(bookings[], timestamptz, text);
-- - the index bookings_visitor_address, for admin_booking_find.
--
-- Changed, each copied whole from 20261204100000_manual_publishing.sql with only what its last comment paragraph says:
-- - admin_moderation_target(uuid): an account with booking settings lists 'profile.bookings' as its last row;
-- - admin_moderate(uuid, text, text, text, text, uuid): 'hide_block' takes the target 'profile.bookings'.
-- booking_hidden() and booking_offer_for() (20261220100000_bookings.sql) already read that target.
-- Changed as well:
-- - booking_profile_deleted(), copied whole from 20261220100000_bookings.sql: a cancellation already waiting for its
--   visitor, and the word that a request lapsed or was declined, is sent instead of superseded when the account goes. The
--   team cancels everything and deletes the account in one go; until now its visitors would have heard nothing. Its rows
--   are written in one statement: deleting an account with 500 future bookings took 0.6 to 1.5 seconds, now 0.15 to 0.3;
-- - booking_cancel_all_future(uuid, text), copied whole from 20261220120000_booking_review.sql: its e-mails too;
-- - admin_activity(integer), copied whole from 20261119100200_team.sql, and the policy "team reads the activity log" of the
--   same file: entries whose action starts with 'booking.' only for members with bookings.view (an editor has
--   activity.view, and none of the booking screens).
--
-- The activity log gets booking.contact_viewed, booking.find, booking.resend, booking.cancel and booking.cancel_future:
-- a reference or an account, a code from a list and counts; never a name, an address, a number or a visitor's words.
--
-- Tests: supabase/tests/bookings_team.test.sql; the counts in access, admin_money, team_mfa and bookings.test.sql; the
-- mirrors in features/moderation/types.test.ts and features/admin/bookings/contract.test.ts.
-- Hosted: docs/SUPABASE_SETUP.md entry 30, go-live row 19, after rows 16 to 18. Never apply it to the hosted project
-- without the founder's go-ahead. The app works without it (missingInDatabase; the console hides what is not there).
--
-- Rollback (in this order; decisions on 'profile.bookings' stay in force: lift them first if they should not):
--   drop function public.admin_bookings_summary(integer), public.admin_bookings_account(uuid), public.admin_booking(text),
--     public.admin_booking_contact(text, text), public.admin_booking_resend(text, uuid),
--     public.admin_booking_cancel(text, text), public.admin_booking_find(text), public.admin_bookings_cancel_future(uuid),
--     public.booking_mask_name(text), public.booking_mask_email(text), public.booking_team_limit(text, integer),
--     public.booking_stopped(uuid), public.booking_mail_fits(text, text);
--   drop index public.bookings_visitor_address;
--   delete from public.role_permissions where permission in ('bookings.view', 'bookings.manage');
--   run the definitions of admin_moderation_target and admin_moderate from 20261204100000_manual_publishing.sql again;
--   run the definition of booking_profile_deleted from 20261220100000_bookings.sql, of booking_cancel_all_future from
--     20261220120000_booking_review.sql and of admin_activity from 20261119100200_team.sql again (all three with "create or
--     replace"), and then: drop function public.booking_notify_cancelled(public.bookings[], timestamptz, text);
--   alter policy "team reads the activity log" on public.audit_log using (public.has_permission('activity.view'));

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.shown_page(jsonb, jsonb)') is null
    or to_regprocedure('public.admin_moderation_target(uuid)') is null
    or to_regprocedure('public.admin_moderate(uuid, text, text, text, text, uuid)') is null then
    raise exception 'booking_team needs 20261128100000_reports.sql and 20261204100000_manual_publishing.sql first';
  end if;
  if to_regprocedure('public.booking_cancel_all_future(uuid, text)') is null
    or to_regprocedure('public.booking_mail_take(text, uuid, uuid, timestamptz)') is null
    or to_regprocedure('public.booking_notification_start(uuid, uuid, text, integer)') is null
    or to_regprocedure('public.booking_profile_deleted()') is null
    or to_regclass('public.connections') is null then
    raise exception 'booking_team needs the bookings migrations up to 20261223100000_booking_calendars.sql first';
  end if;
  if to_regprocedure('public.require_step_up(boolean)') is null then
    raise exception 'booking_team needs 20261224100000_team_mfa.sql first (public.require_step_up)';
  end if;
  if to_regprocedure('public.admin_booking(text)') is not null then
    raise exception 'booking_team: public.admin_booking exists already';
  end if;
  -- The two functions replaced below were copied from 20261204100000_manual_publishing.sql: the ones in place must be
  -- its versions (the media kit, and the blocks visitors see), not older ones.
  if exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid in ('public.admin_moderation_target(uuid)'::regprocedure,
        'public.admin_moderate(uuid, text, text, text, text, uuid)'::regprocedure)
      and (p.prosrc not like '%profile.mediaKit%' or p.prosrc not like '%shown_page(%')) then
    raise exception 'booking_team needs 20261204100000_manual_publishing.sql first (admin_moderate, admin_moderation_target)';
  end if;
end;
$$;

-- ── Who may see and handle bookings ─────────────────────────────────────────────────────────
-- Mirrors ROLE_PERMISSIONS in apps/web/src/features/admin/types.ts (customers.test.ts compares them).
insert into public.role_permissions (role, permission) values
  ('owner', 'bookings.view'), ('admin', 'bookings.view'), ('viewer', 'bookings.view'),
  ('owner', 'bookings.manage'), ('admin', 'bookings.manage')
on conflict do nothing;

-- ── The activity log: what the team did with bookings, only for who sees bookings ────────────
alter policy "team reads the activity log" on public.audit_log
  using ((select public.has_permission('activity.view'))
    and (action not like 'booking.%' or (select public.has_permission('bookings.view'))));

/**
 * The activity log, newest first.
 *
 * As in 20261119100200_team.sql, and entries of the bookings (`booking.…`) come only for members with bookings.view. The
 * condition stands inside, before the limit: a member without it still gets `max_rows` entries.
 */
create or replace function public.admin_activity(max_rows integer default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sees_bookings boolean;
begin
  perform public.require_permission('activity.view');
  sees_bookings := public.has_permission('bookings.view');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id::text, 'at', a.at, 'actor', a.actor, 'action', a.action,
      'target', a.target, 'targetId', a.target_id, 'details', a.details
    ) order by a.at desc, a.id desc)
    from (select * from public.audit_log l where sees_bookings or l.action not like 'booking.%'
      order by l.at desc, l.id desc limit least(greatest(max_rows, 1), 1000)) a
  ), '[]'::jsonb);
end;
$$;

-- ── The mask, and a member's hourly allowance ───────────────────────────────────────────────
/** "Jonas Weber" → "J•••"; null for a name that is gone. */
create function public.booking_mask_name(name text) returns text
language sql immutable set search_path = '' as $$
  select left(nullif(btrim(name), ''), 1) || '•••';
$$;

/** "jonas@gmail.com" → "j•••@g•••", as the booking flow masks it (features/bookings/visitor/flow-view.tsx). */
create function public.booking_mask_email(email text) returns text
language sql immutable set search_path = '' as $$
  select left(email, 1) || '•••@' || left(split_part(email, '@', 2), 1) || '•••' where position('@' in email) > 1;
$$;

/**
 * Refuses ('linkyo:limit', detail 'team_hour') when the signed-in member has done `logged` `most` times in the last 60
 * minutes. It counts the activity log, which nobody but these functions writes, so no second counter can drift from
 * it. The lock is the member's own and per action: two calls at once cannot both take the last one.
 */
create function public.booking_team_limit(logged text, most integer) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('linkyo:' || logged || ':' || auth.uid()::text, 0));
  if (select count(*) from public.audit_log l
      where l.actor_id = auth.uid() and l.action = logged and l.at > now() - interval '60 minutes') >= most then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'team_hour';
  end if;
end;
$$;

/**
 * Whether a decision of the team stops this account's bookings now: suspended, its page taken offline, or its bookings
 * hidden. Only then may admin_bookings_cancel_future() run; admin_bookings_account() tells the console (`stopped`).
 */
create function public.booking_stopped(account uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = account and p.status = 'suspended')
    or public.booking_hidden(account)
    or exists (select 1 from public.moderation_decisions d
      where d.profile_id = account and d.action = 'unpublish' and d.lifted_at is null);
$$;

/**
 * Whether an e-mail of this kind still says what the booking is. The sequence alone does not tell: accepting or declining
 * a request leaves it as it was, and "your request is waiting" would go out again for an appointment that stands.
 */
create function public.booking_mail_fits(kind text, status text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(case kind
    when 'confirmation' then status = 'confirmed'
    when 'request_received' then status = 'requested'
    when 'updated' then status in ('requested', 'confirmed')
    when 'cancelled' then status in ('cancelled_visitor', 'cancelled_owner')
    when 'declined' then status = 'declined' end, false);
$$;

-- Creators never look for bookings by address, and each account's own reads go by profile_id: this one is the team's
-- alone (admin_booking_find). lower(), not citext's own operators: with an empty search_path `=` between two citext
-- values is the text one, which no citext index serves.
create index bookings_visitor_address on public.bookings (lower(visitor_email::text)) where visitor_email is not null;

-- ── Reads: counts, one account, one booking (the visitor masked) ────────────────────────────
-- They write nothing, and are volatile because they read booking_clock(), as my_bookings_state() and my_booking_calendars() are.
/**
 * The figures of the console's Buchungen screen over the last `days` (1 to 30: rows older than that are partly purged,
 * so a longer window would count too few; ADR §17). Counts, times, our own jobs' names, and at most 20 references whose
 * e-mail went wrong; never a visitor, an address or a calendar. bookings.view.
 */
create function public.admin_bookings_summary(days integer default 30) returns jsonb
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
      select n.finished_at, jsonb_build_object('reference', b.reference, 'kind', n.kind, 'recipient', n.recipient,
        'state', n.state, 'delivery', n.delivery, 'at', n.finished_at) as item
      from public.booking_notifications n
      join public.bookings b on b.id = n.booking_id
      where n.finished_at >= since and (n.state in ('failed', 'unknown') or n.delivery = 'undeliverable')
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

/**
 * One account's bookings for its page in the console and for the dialogs that stop it: whether they are on, whether the
 * team hid them, whether a decision of the team stops the account (`stopped`: only then can its future bookings be
 * cancelled), the services by title, the calendars by state (never a calendar's name, host or address) and counts;
 * never a visitor. `upcoming` is what admin_bookings_cancel_future() would cancel. An account that never opened its
 * bookings answers configured: false with zeros. bookings.view.
 */
create function public.admin_bookings_account(customer uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  account public.profiles;
  s public.booking_settings;
  moment timestamptz;
begin
  perform public.require_permission('bookings.view');
  select * into account from public.profiles p where p.id = customer;
  if account.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into s from public.booking_settings x where x.profile_id = customer;
  moment := public.booking_clock();
  return jsonb_build_object(
    'configured', s.profile_id is not null,
    'enabled', coalesce(s.enabled, false),
    'hidden', public.booking_hidden(customer),
    'stopped', public.booking_stopped(customer),
    'timeZone', s.time_zone,
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('title', v.title, 'active', v.active) order by v.position, v.created_at, v.id)
      from public.booking_services v where v.profile_id = customer), '[]'::jsonb),
    'calendars', coalesce((
      select jsonb_agg(jsonb_build_object('state', case
            when c.state = 'broken' then 'broken'
            when not s.enabled or account.status <> 'active' then 'paused'
            when greatest(coalesce(c.last_ok_at, c.created_at), c.reading_since)
              <= moment - make_interval(mins => public.booking_limit('calendar_stale_minutes')) then 'stale'
            else c.state end,
          'lastOkAt', c.last_ok_at) order by c.created_at, c.id)
      from public.connections c where c.profile_id = customer), '[]'::jsonb),
    'upcoming', (select count(*) from public.bookings b
      where b.profile_id = customer and b.status in ('requested', 'confirmed') and b.starts_at > moment),
    'requests', (select count(*) from public.bookings b
      where b.profile_id = customer and b.status = 'requested' and b.starts_at > moment),
    'created30', (select count(*) from public.bookings b
      where b.profile_id = customer and b.source = 'visitor' and b.created_at >= moment - make_interval(hours => 24 * 30)
        and b.status <> 'pending_code' and not (b.status = 'expired' and b.confirmed_at is null)));
end;
$$;

/**
 * One booking by its reference (LY-XXXXXX, any case): what was booked, its history and the state of each e-mail, with
 * the visitor masked: one letter of the name, two of the e-mail address. Never the phone number, the address, the note, a
 * reason somebody typed or the place's detail (it may be a private video link), nor whether they are there. `visitor` is
 * null once the details are gone, and `visitorGone` says why: 'forgotten' (somebody asked) or 'retention' (the time was
 * up). `visitorHears`: a cancellation would be mailed to them (admin_booking_cancel's own condition, the address's daily
 * cap aside). An unknown reference, and one whose booking was purged, is 'linkyo:notFound'. bookings.view.
 */
create function public.admin_booking(ref text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  b public.bookings;
  moment timestamptz;
begin
  perform public.require_permission('bookings.view');
  select * into b from public.bookings x where x.reference = upper(btrim(ref));
  if b.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  moment := public.booking_clock();
  return jsonb_build_object(
    'reference', b.reference, 'status', b.status, 'source', b.source,
    'service', b.service_title, 'minutes', b.minutes, 'placeKind', b.place_kind, 'placeLabel', b.place_label,
    'startsAt', b.starts_at, 'endsAt', b.ends_at, 'createdAt', b.created_at,
    'creator', (select jsonb_build_object('id', p.id, 'username', p.username::text,
        'timeZone', (select s.time_zone from public.booking_settings s where s.profile_id = p.id))
      from public.profiles p where p.id = b.profile_id),
    'visitor', case when b.visitor_name is not null then jsonb_build_object(
        'name', public.booking_mask_name(b.visitor_name), 'email', public.booking_mask_email(b.visitor_email::text)) end,
    'visitorGone', case when b.visitor_name is null then case when exists (
        select 1 from public.booking_events e where e.booking_id = b.id and e.action = 'forgotten')
      then 'forgotten' else 'retention' end end,
    'visitorHears', b.visitor_email is not null and public.booking_mailed(b.id),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.at, 'actor', e.actor, 'action', e.action,
        'oldStartsAt', e.old_starts_at, 'newStartsAt', e.new_starts_at) order by e.at, e.id)
      from public.booking_events e where e.booking_id = b.id), '[]'::jsonb),
    'mails', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'recipient', n.recipient, 'state', n.state,
          'delivery', n.delivery, 'dueAt', n.due_at, 'sentAt', n.sent_at, 'createdAt', n.created_at,
          -- What admin_booking_resend() would take (its daily limits aside).
          'resendable', n.recipient = 'visitor' and n.state <> 'unknown' and n.sequence = b.sequence
            and n.expires_at > moment and b.visitor_email is not null and public.booking_mail_fits(n.kind, b.status))
        order by n.created_at, n.nth, n.id)
      from public.booking_notifications n where n.booking_id = b.id), '[]'::jsonb),
    'resendsLeft', greatest(0, public.booking_limit('owner_resends_booking_day') - (
      select count(*) from public.booking_events e where e.booking_id = b.id and e.action = 'resent'
        and e.at >= public.booking_day_start(moment))),
    'cancellable', b.status in ('pending_code', 'requested', 'confirmed'));
end;
$$;

-- ── With a fresh code: the contact, and the search by address ───────────────────────────────
/**
 * The visitor's name, e-mail address and phone number of one booking, for a reason from a closed list. Nothing else is
 * shown: an address for a home visit and a note stay out (Art. 5(1)(c) GDPR: no support case needs them). Every
 * reveal is one booking.contact_viewed in the activity log: the reference and the reason's code, never what was shown.
 * 'linkyo:state' (detail 'gone') once the details are deleted; at most 30 an hour for one member. bookings.manage and a
 * code from the last 10 minutes.
 */
create function public.admin_booking_contact(ref text, reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
begin
  perform public.require_permission('bookings.manage');
  perform public.require_step_up(true);
  if coalesce(reason, '') not in ('visitor_asked', 'creator_asked', 'abuse', 'legal') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'reason';
  end if;
  perform public.booking_team_limit('booking.contact_viewed', 30);
  select * into b from public.bookings x where x.reference = upper(btrim(ref));
  if b.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if b.visitor_name is null then
    raise exception 'linkyo:state' using errcode = 'P0001', detail = 'gone';
  end if;
  perform public.audit('booking.contact_viewed', null, b.reference, jsonb_build_object('reason', reason));
  return jsonb_build_object('name', b.visitor_name, 'email', b.visitor_email::text, 'phone', b.visitor_phone);
end;
$$;

/**
 * Every booking made with one e-mail address, across all creators: for a visitor who writes to Linkyo about their data
 * (ADR §17). The address is compared in clear, because its HMACs are made with keys only the server holds. The answer
 * is masked like every other read; the newest 50 by start, and how many there are. The activity log gets booking.find
 * with that count, never the address. At most 30 an hour for one member. bookings.manage and a code from the last 10
 * minutes.
 */
create function public.admin_booking_find(email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(btrim(coalesce(email, '')));
  total integer;
  found_rows jsonb;
begin
  perform public.require_permission('bookings.manage');
  perform public.require_step_up(true);
  if char_length(address) > 254 or address !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'email';
  end if;
  perform public.booking_team_limit('booking.find', 30);
  select count(*)::integer into total from public.bookings b
    where b.visitor_email is not null and lower(b.visitor_email::text) = address;
  select coalesce(jsonb_agg(hit.item order by hit.starts_at desc, hit.id), '[]'::jsonb) into found_rows
    from (
      select b.id, b.starts_at, jsonb_build_object('reference', b.reference, 'status', b.status,
        'service', b.service_title, 'startsAt', b.starts_at,
        'creator', jsonb_build_object('id', p.id, 'username', p.username::text, 'timeZone', s.time_zone),
        'visitor', jsonb_build_object('name', public.booking_mask_name(b.visitor_name),
          'email', public.booking_mask_email(b.visitor_email::text))) as item
      from public.bookings b
      join public.profiles p on p.id = b.profile_id
      left join public.booking_settings s on s.profile_id = b.profile_id
      where b.visitor_email is not null and lower(b.visitor_email::text) = address
      order by b.starts_at desc, b.id
      limit 50) hit;
  perform public.audit('booking.find', null, '', jsonb_build_object('count', total));
  return jsonb_build_object('total', total, 'bookings', found_rows);
end;
$$;

-- ── Writes: resend, cancel, and every future booking of a stopped account ───────────────────
/**
 * One visitor e-mail once more, on the creator's or the visitor's behalf: booking_owner_resend()
 * (20261222100000_booking_send_review.sql) rule for rule, but for any account, a suspended one too, with 'team' in the
 * history, and only an e-mail that still says what the booking is (booking_mail_fits). The same limits: 3 a Berlin day for
 * one booking whoever asked ('linkyo:limit', detail 'resend') and the
 * address's cap across Linkyo ('email'). The row is unclaimed: POST /api/admin/bookings claims and sends it.
 * bookings.manage.
 */
create function public.admin_booking_resend(ref text, notification uuid) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  booking uuid;
  row_before public.booking_notifications;
  b public.bookings;
  moment timestamptz;
  row_id uuid;
begin
  perform public.require_permission('bookings.manage');
  select x.id, x.profile_id into booking, account from public.bookings x where x.reference = upper(btrim(ref));
  if booking is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.booking_settings_lock(account);
  moment := public.booking_clock();
  select * into row_before from public.booking_notifications n
    where n.id = notification and n.booking_id = booking and n.recipient = 'visitor';
  if row_before.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if row_before.kind not in ('confirmation', 'request_received', 'updated', 'cancelled', 'declined') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'kind';
  end if;
  if row_before.state = 'unknown' then
    raise exception 'linkyo:state' using errcode = 'P0001', detail = 'unknown';
  end if;
  select * into b from public.bookings x where x.id = booking for update;
  if b.visitor_email is null or row_before.sequence <> b.sequence or not public.booking_mail_fits(row_before.kind, b.status) then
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
  if not public.booking_mail_take(b.email_global_hmac, account, b.id, moment) then
    raise exception 'linkyo:limit' using errcode = 'P0001', detail = 'email';
  end if;
  -- The row's snapshot is gone once it was sent, and with it why a request ended: one that lapsed must not read as if the
  -- creator had declined it (booking_expire_due wrote that event as 'system').
  row_id := public.booking_notify(b, row_before.kind, 'visitor', moment, null, row_before.nth,
    case when row_before.kind = 'declined' and exists (
        select 1 from public.booking_events e where e.booking_id = b.id and e.action = 'declined' and e.actor = 'system')
      then '{"reason": "lapsed"}'::jsonb else '{}'::jsonb end);
  insert into public.booking_events (booking_id, profile_id, at, actor, action) values (b.id, account, moment, 'team', 'resent');
  perform public.audit('booking.resend', account, b.reference, jsonb_build_object('kind', row_before.kind));
  return jsonb_build_object('notifications', jsonb_build_array(jsonb_build_object('id', row_id, 'kind', row_before.kind,
    'recipient', 'visitor')));
end;
$$;

/**
 * Cancels one booking on somebody's behalf, for a reason from a closed list: booking_owner_cancel()
 * (20261220120000_booking_review.sql) rule for rule, but for any account, a suspended one too, with 'team' in the
 * history. The visitor's cancellation names the creator only where the creator asked ('creator_asked'); it counts
 * against the address's cap across Linkyo, over which the booking is cancelled without it (mailed: false). The creator
 * gets their own copy ('owner_cancelled' with the reason 'team'), except for a hold nobody confirmed. Both rows are
 * unclaimed: POST /api/admin/bookings claims and sends them. bookings.manage and a code from the last 10 minutes.
 */
create function public.admin_booking_cancel(ref text, reason text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account uuid;
  booking uuid;
  b public.bookings;
  moment timestamptz;
  was_hold boolean;
  mailed boolean := false;
  notes jsonb := '[]'::jsonb;
begin
  perform public.require_permission('bookings.manage');
  perform public.require_step_up(true);
  if coalesce(reason, '') not in ('visitor_asked', 'creator_asked', 'abuse', 'legal') then
    raise exception 'linkyo:invalid' using errcode = 'P0001', detail = 'reason';
  end if;
  select x.id, x.profile_id into booking, account from public.bookings x where x.reference = upper(btrim(ref));
  if booking is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.booking_settings_lock(account);
  moment := public.booking_clock();
  select * into b from public.bookings x where x.id = booking for update;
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
    values (b.id, account, moment, 'team', 'cancelled', b.starts_at);
  if not was_hold then
    if b.visitor_email is not null and public.booking_mailed(b.id)
      and public.booking_mail_take(b.email_global_hmac, account, b.id, moment) then
      mailed := true;
      notes := jsonb_build_array(jsonb_build_object('kind', 'cancelled', 'recipient', 'visitor',
        'id', public.booking_notify(b, 'cancelled', 'visitor', moment, null, 0,
          case when reason = 'creator_asked' then '{"reason": "owner"}'::jsonb else '{}'::jsonb end)));
    end if;
    notes := notes || jsonb_build_array(jsonb_build_object('kind', 'owner_cancelled', 'recipient', 'owner',
      'id', public.booking_notify(b, 'owner_cancelled', 'owner', moment, null, 0, '{"reason": "team"}'::jsonb)));
  end if;
  perform public.audit('booking.cancel', account, b.reference, jsonb_build_object('reason', reason));
  return jsonb_build_object('reference', b.reference, 'status', b.status, 'mailed', mailed, 'notifications', notes);
end;
$$;

/**
 * "Künftige Buchungen absagen" of the dialogs that stop an account: ends every future booking of an account the team
 * has stopped (suspended, its page offline or its bookings hidden; otherwise 'linkyo:state', because the visitors'
 * e-mail says that no appointments are possible there). booking_cancel_all_future() does the work: holds end, requests
 * and confirmed bookings are cancelled, each mailed visitor gets one cancellation, unclaimed, so it leaves with the next
 * job run (at most 5 minutes). Its own function and its own code: the stop is urgent, can be undone and never waits for
 * a code; this can not be undone. Answers how many appointments it cancelled (holds left out). bookings.manage and a code
 * from the last 10 minutes.
 */
create function public.admin_bookings_cancel_future(customer uuid) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  account public.profiles;
  last_event bigint;
  cancelled integer;
begin
  perform public.require_permission('bookings.manage');
  perform public.require_step_up(true);
  select * into account from public.profiles p where p.id = customer for key share;
  if account.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if customer = auth.uid() then
    raise exception 'linkyo:notYourself' using errcode = 'P0001';
  end if;
  -- The account's lock first (the order of booking_settings_lock, without creating a row): every event of this account
  -- after last_event is then this call's own. The answer of booking_cancel_all_future() counts ended holds too.
  perform 1 from public.booking_settings x where x.profile_id = customer for update;
  -- Asked only now: the lock can take seconds, and a decision lifted meanwhile no longer stops the account.
  if not public.booking_stopped(customer) then
    raise exception 'linkyo:state' using errcode = 'P0001', detail = 'notStopped';
  end if;
  select coalesce(max(e.id), 0) into last_event from public.booking_events e;
  perform public.booking_cancel_all_future(customer, 'moderation');
  select count(*)::integer into cancelled from public.booking_events e
    where e.id > last_event and e.profile_id = customer and e.actor = 'team' and e.action = 'cancelled';
  if cancelled > 0 then
    perform public.audit('booking.cancel_future', customer, public.customer_label(customer), jsonb_build_object('count', cancelled));
  end if;
  return jsonb_build_object('cancelled', cancelled);
end;
$$;

-- ── Many bookings end at once: their visitors' e-mails in one statement ─────────────────────
/**
 * One cancellation, unclaimed, for each of these bookings of one account whose visitor had a first e-mail: the rows
 * booking_notify(b, 'cancelled', 'visitor', moment, null, 0, reason) would write one by one, with the same conflict rule.
 * The bookings come as they are after the cancellation (status, sequence + 1).
 *
 * The soonest appointment first: the job sends one e-mail at a time, some hundred in a run, and takes the rows by due_at,
 * then created_at (booking_notifications_claim). So created_at counts on by a microsecond a row; with one moment for all
 * the order was that of random ids, and somebody due in an hour could hear of it after the appointment.
 *
 * booking_snapshot() reads the account's settings, both page copies, the legal notice and the address for the part
 * 'owner', which is the same in every row: 500 bookings took it 0.5 to 1 second. Here it reads them once; each booking's
 * own part still comes from booking_snapshot(), asked without the account, so nothing of a snapshot is written twice.
 */
create function public.booking_notify_cancelled(ended public.bookings[], moment timestamptz, reason text) returns void
language plpgsql set search_path = '' as $$
declare
  shared jsonb;
begin
  if cardinality(ended) = 0 then
    return;
  end if;
  shared := jsonb_build_object('owner', public.booking_snapshot(ended[1], 'cancelled', 'visitor') -> 'owner', 'reason', reason);
  insert into public.booking_notifications as n (booking_id, profile_id, kind, recipient, sequence, nth, due_at, expires_at,
      snapshot, created_at)
    select b.id, b.profile_id, 'cancelled', 'visitor', b.sequence, 0, moment, b.ends_at,
      public.booking_snapshot(jsonb_populate_record(b, '{"profile_id": null}'), 'cancelled', 'visitor') || shared,
      moment + (row_number() over (order by b.starts_at, b.id) - 1) * interval '1 microsecond'
    from unnest(ended) b
    where b.visitor_email is not null and public.booking_mailed(b.id)
  on conflict on constraint booking_notifications_once do update set
    state = 'queued', attempts = 0, last_error = null, permanent = false, delivery = null, provider_id = null,
    sent_at = null, finished_at = null, due_at = excluded.due_at, expires_at = excluded.expires_at,
    claim = excluded.claim, claimed_until = excluded.claimed_until, snapshot = excluded.snapshot;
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
    where n.profile_id = old.id and n.state = 'queued' and not (n.recipient = 'visitor' and n.kind in ('cancelled', 'declined'));
  perform public.booking_notify_cancelled(array(
      select jsonb_populate_record(x, jsonb_build_object('status', 'cancelled_owner', 'sequence', x.sequence + 1, 'cancelled_at', moment))
      from public.bookings x
      where x.profile_id = old.id and x.status in ('requested', 'confirmed') and x.starts_at > moment
      order by x.starts_at), moment, 'account_deleted');
  return old;
end;
$$;

/**
 * Cancels every future live booking of an account (a team decision, ADR §15): holds end, requests and confirmed
 * bookings become cancelled_owner with sequence + 1, each mailed visitor gets a cancellation (unclaimed, for the job).
 * `reason` is a code ('moderation', …), never free text. Answers how many changed.
 *
 * As in 20261220120000_booking_review.sql, and the e-mails are written together after the loop (booking_notify_cancelled).
 */
create or replace function public.booking_cancel_all_future(account uuid, reason text) returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  b public.bookings;
  moment timestamptz;
  ended public.bookings[] := array[]::public.bookings[];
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
      ended := ended || b;
    end if;
    changed := changed + 1;
  end loop;
  perform public.booking_notify_cancelled(ended, moment, reason);
  return changed;
end;
$$;

-- ── The bookings as something the team can hide ─────────────────────────────────────────────
/**
 * What the team can restrict on one account: its address and status, its page's blocks (with the owner's own switch
 * and whether the team hid it) and every restriction in force. A page with a media kit lists it after its blocks, as
 * one more row: id 'profile.mediaKit', type 'mediaKit', the label 'Media-Kit' (the console shows its own word for
 * it), `visible` is the owner's switch (`on`).
 *
 * As in 20261201100000_media_kit.sql, and the blocks are what visitors can see first (shown_page: the published copy
 * with the live rules, hide wins included, or the working copy without one). With a published copy, the blocks only
 * the working copy has follow, marked 'unpublished': true. The media kit row is unchanged (a live setting).
 *
 * As in 20261204100000_manual_publishing.sql, and an account with booking settings lists them last: id
 * 'profile.bookings', type 'bookings', the label 'Buchungen' (the console shows its own word for it), `visible` is the
 * owner's switch (`enabled`).
 */
create or replace function public.admin_moderation_target(customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  perform public.require_permission('reports.manage');
  select jsonb_build_object(
    'id', p.id, 'username', p.username::text, 'status', p.status::text, 'locale', p.locale,
    'blocks', coalesce((
      select jsonb_agg(listed.item order by listed.src, listed.position)
      from (
        -- What visitors can see: shown_page (the release with the live rules, hide wins included), or the working copy.
        select 0 as src, e.position, jsonb_build_object(
          'id', e.block ->> 'id', 'type', coalesce(e.block ->> 'type', ''), 'label', public.block_label(e.block),
          'visible', coalesce(e.block ->> 'visible', 'true') <> 'false',
          'hidden', exists (
            select 1 from public.moderation_decisions d
            where d.profile_id = p.id and d.action = 'hide_block' and d.lifted_at is null and d.block_id = e.block ->> 'id'
          )
        ) as item
        from public.sites s
        left join public.site_releases r on r.profile_id = s.profile_id
        cross join lateral (select public.shown_page(s.page, r.page) as page) shown
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(shown.page -> 'blocks') = 'array' then shown.page -> 'blocks' else '[]'::jsonb end
        ) with ordinality as e (block, position)
        where s.profile_id = p.id and jsonb_typeof(e.block) = 'object' and coalesce(e.block ->> 'id', '') <> ''
        union all
        -- With a published copy: blocks only the working copy has (not public yet), after the others and marked.
        select 1, e.position, jsonb_build_object(
          'id', e.block ->> 'id', 'type', coalesce(e.block ->> 'type', ''), 'label', public.block_label(e.block),
          'visible', coalesce(e.block ->> 'visible', 'true') <> 'false',
          'hidden', exists (
            select 1 from public.moderation_decisions d
            where d.profile_id = p.id and d.action = 'hide_block' and d.lifted_at is null and d.block_id = e.block ->> 'id'
          ),
          'unpublished', true
        )
        from public.sites s
        join public.site_releases r on r.profile_id = s.profile_id
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end
        ) with ordinality as e (block, position)
        where s.profile_id = p.id and jsonb_typeof(e.block) = 'object' and coalesce(e.block ->> 'id', '') <> ''
          and not exists (
            select 1 from jsonb_array_elements(case when jsonb_typeof(r.page -> 'blocks') = 'array' then r.page -> 'blocks' else '[]'::jsonb end) x (block)
            where jsonb_typeof(x.block) = 'object' and x.block ->> 'id' = e.block ->> 'id'
          )
      ) listed
    ), '[]'::jsonb) || coalesce((
      select jsonb_build_array(jsonb_build_object(
        'id', 'profile.mediaKit', 'type', 'mediaKit', 'label', 'Media-Kit',
        'visible', coalesce(s.page #> '{profile,mediaKit,on}' = 'true'::jsonb, false),
        'hidden', exists (
          select 1 from public.moderation_decisions d
          where d.profile_id = p.id and d.action = 'hide_block' and d.lifted_at is null and d.block_id = 'profile.mediaKit'
        )
      ))
      from public.sites s
      where s.profile_id = p.id and jsonb_typeof(s.page #> '{profile,mediaKit}') = 'object'
    ), '[]'::jsonb) || coalesce((
      select jsonb_build_array(jsonb_build_object(
        'id', 'profile.bookings', 'type', 'bookings', 'label', 'Buchungen',
        'visible', s.enabled,
        'hidden', public.booking_hidden(p.id)
      ))
      from public.booking_settings s
      where s.profile_id = p.id
    ), '[]'::jsonb),
    'inForce', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'action', d.action, 'blockId', d.block_id, 'blockLabel', d.block_label, 'ground', d.ground,
        'reason', d.reason, 'at', d.decided_at, 'report', d.report_id
      ) order by d.decided_at desc)
      from public.moderation_decisions d
      where d.profile_id = p.id and d.lifted_at is null and d.action <> 'dismiss'
    ), '[]'::jsonb)
  ) into answer
  from public.profiles p where p.id = customer;
  if answer is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  return answer;
end;
$$;
grant execute on function public.admin_moderation_target(uuid) to authenticated;

/**
 * One decision: hide one block, take the page offline, suspend the account (signs it out everywhere),
 * or dismiss a report. Every restriction needs a reason (10 to 2000 characters, what the creator reads)
 * and a ground ('illegal' or 'terms'); a dismissal needs its report and a reason for the reporter. With
 * a report, the report is decided by it (it must be open and about this account). Writes the activity
 * log (without the reason) and answers what the server needs for the e-mails and the page cache:
 * {decision, customer, username, locale, blockLabel, decidedAt, report: {id, email, name, locale,
 * receivedAt, page, category} | null}. The team never restricts its own account.
 *
 * As in 20261128100000_reports.sql, and `hide_block` also takes the media kit: the target
 * 'profile.mediaKit' is found while the stored page has a kit (an object at `profile.mediaKit`, on or
 * off) and is labelled 'Media-Kit'; without one it is `blockNotFound`, as a block that is not there.
 *
 * As in 20261201100000_media_kit.sql, and a block is found in what visitors see first (shown_page), then in the
 * working copy: a block only the published copy still has can be hidden too. The media kit stays a live setting of
 * the working copy.
 *
 * As in 20261204100000_manual_publishing.sql, and `hide_block` also takes the bookings (ADR 0110 §15): the target
 * 'profile.bookings' is found while the account has booking settings, on or off, and is labelled 'Buchungen'; without
 * them it is `blockNotFound`. The offer closes at once (booking_hidden); bookings already made stand until
 * admin_bookings_cancel_future().
 */
create or replace function public.admin_moderate(
  customer uuid,
  decision text,
  why text,
  legal_ground text default null,
  target_block text default null,
  for_report uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  clean text := btrim(coalesce(why, ''));
  filed public.reports%rowtype;
  account public.profiles%rowtype;
  label text;
  made uuid;
  stamp timestamptz := now();
  subject uuid;
  name_then text;
begin
  perform public.require_permission('reports.manage');
  if coalesce(decision, '') not in ('hide_block', 'unpublish', 'suspend', 'dismiss') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  if decision = 'suspend' then
    perform public.require_permission('customers.manage');
  end if;
  if char_length(clean) not between 10 and 2000 then
    raise exception 'linkyo:reasonRequired' using errcode = 'P0001';
  end if;
  if decision <> 'dismiss' and coalesce(legal_ground, '') not in ('illegal', 'terms') then
    raise exception 'linkyo:groundRequired' using errcode = 'P0001';
  end if;

  if for_report is not null then
    select * into filed from public.reports r where r.id = for_report for update;
    if filed.id is null then
      raise exception 'linkyo:notFound' using errcode = 'P0001';
    end if;
    if filed.status <> 'open' then
      raise exception 'linkyo:alreadyDecided' using errcode = 'P0001';
    end if;
    if decision <> 'dismiss' and filed.profile_id is not null and filed.profile_id is distinct from customer then
      raise exception 'linkyo:mismatch' using errcode = 'P0001';
    end if;
  elsif decision = 'dismiss' then
    raise exception 'linkyo:reportRequired' using errcode = 'P0001';
  end if;

  if decision <> 'dismiss' then
    select * into account from public.profiles p where p.id = customer for update;
    if account.id is null then
      raise exception 'linkyo:notFound' using errcode = 'P0001';
    end if;
    if customer = me then
      raise exception 'linkyo:notYourself' using errcode = 'P0001';
    end if;
  end if;

  if decision = 'hide_block' then
    if target_block = 'profile.mediaKit' then
      -- The media kit (ADR 0095): not a block, hidden like one while the page has a kit.
      select 'Media-Kit' into label
      from public.sites s
      where s.profile_id = customer and jsonb_typeof(s.page #> '{profile,mediaKit}') = 'object';
    elsif target_block = 'profile.bookings' then
      -- The bookings (ADR 0110): not a block, hidden like one while the account has booking settings.
      select 'Buchungen' into label from public.booking_settings s where s.profile_id = customer;
    else
      -- What visitors see first (a block only the published copy still has), then the working copy (ADR 0098).
      select public.block_label(e.block) into label
      from public.sites s
      left join public.site_releases r on r.profile_id = s.profile_id
      cross join lateral (select public.shown_page(s.page, r.page) as page) shown
      cross join lateral (
        select x.block, 0 as pref from jsonb_array_elements(
          case when jsonb_typeof(shown.page -> 'blocks') = 'array' then shown.page -> 'blocks' else '[]'::jsonb end) x (block)
        union all
        select y.block, 1 from jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end) y (block)
      ) e
      where s.profile_id = customer and jsonb_typeof(e.block) = 'object' and e.block ->> 'id' = target_block
      order by e.pref
      limit 1;
    end if;
    if label is null then
      raise exception 'linkyo:blockNotFound' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.moderation_decisions d where d.profile_id = customer and d.action = 'hide_block' and d.lifted_at is null and d.block_id = target_block) then
      raise exception 'linkyo:alreadyDone' using errcode = 'P0001';
    end if;
  elsif decision = 'unpublish' then
    if exists (select 1 from public.moderation_decisions d where d.profile_id = customer and d.action = 'unpublish' and d.lifted_at is null) then
      raise exception 'linkyo:alreadyDone' using errcode = 'P0001';
    end if;
  elsif decision = 'suspend' then
    if account.status = 'suspended' then
      raise exception 'linkyo:alreadyDone' using errcode = 'P0001';
    end if;
  end if;

  subject := case when decision = 'dismiss' then filed.profile_id else customer end;
  name_then := coalesce(public.customer_label(subject), filed.page, '');
  insert into public.moderation_decisions (decided_at, report_id, profile_id, username, action, block_id, block_label, ground, reason, decided_by)
  values (stamp, for_report, subject, name_then, decision, case when decision = 'hide_block' then target_block end,
    label, case when decision <> 'dismiss' then legal_ground end, clean, me)
  returning id into made;

  if decision = 'suspend' then
    update public.profiles set status = 'suspended' where id = customer;
    delete from auth.sessions where user_id = customer;
  end if;
  if for_report is not null then
    update public.reports set status = 'decided', decided_at = stamp where id = for_report;
  end if;

  perform public.audit(
    case decision when 'hide_block' then 'moderation.hide' when 'unpublish' then 'moderation.unpublish'
      when 'suspend' then 'customer.suspend' else 'report.dismiss' end,
    subject, name_then,
    jsonb_strip_nulls(jsonb_build_object('decision', made, 'report', for_report, 'ground', legal_ground, 'block', label))
  );

  return jsonb_build_object(
    'decision', made, 'customer', subject, 'username', name_then,
    'locale', coalesce(account.locale, 'de'), 'blockLabel', label, 'decidedAt', stamp,
    'report', case when filed.id is null then null else jsonb_build_object(
      'id', filed.id, 'email', filed.reporter_email, 'name', filed.reporter_name, 'locale', filed.locale,
      'receivedAt', filed.received_at, 'page', filed.page, 'category', filed.category
    ) end
  );
end;
$$;
grant execute on function public.admin_moderate(uuid, text, text, text, text, uuid) to authenticated;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on function public.booking_mask_name(text), public.booking_mask_email(text), public.booking_team_limit(text, integer),
  public.booking_stopped(uuid), public.booking_mail_fits(text, text), public.booking_notify_cancelled(public.bookings[], timestamptz, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_bookings_summary(integer), public.admin_bookings_account(uuid), public.admin_booking(text),
  public.admin_booking_contact(text, text), public.admin_booking_resend(text, uuid), public.admin_booking_cancel(text, text),
  public.admin_booking_find(text), public.admin_bookings_cancel_future(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_bookings_summary(integer), public.admin_bookings_account(uuid), public.admin_booking(text),
  public.admin_booking_contact(text, text), public.admin_booking_resend(text, uuid), public.admin_booking_cancel(text, text),
  public.admin_booking_find(text), public.admin_bookings_cancel_future(uuid)
  to authenticated;
