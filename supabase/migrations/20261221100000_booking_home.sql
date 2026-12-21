-- Appointment booking: Home's card "Nächste Buchungen" (ADR 0110 §14; plan B6 item 4).
--
-- Home reads only my_bookings_state() (§14, "Performance"), so the state carries the card's two rows: `next`, the
-- account's next two live bookings (requested or confirmed, not yet over) that start within 7 days, soonest first,
-- with what a row shows (reference, status, start, end, minutes, service, place kind, the visitor's name). Everything
-- else of the answer is as before; the grants stay (create or replace keeps them). The function turns volatile:
-- the card's window reads public.booking_clock() (volatile, a test fixes it), as the slots and the cut-offs do.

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
