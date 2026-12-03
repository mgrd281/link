-- Manual publishing (ADR 0098, feature "drafts" wave 1; docs/DECISIONS/0098-manual-publishing.md).
--
-- A creator may switch on "Manuell veröffentlichen" (new accounts start with it on). From then on visitors see a
-- copy of the page taken when it was last published (public.site_releases); the editor keeps saving the working
-- copy in public.sites exactly as before. The row exists only while the mode is on. Taken from the working copy
-- at read time (settings, server keys, status and takedowns, never content): profile.visibility,
-- profile.mediaKit, profile.username, profile.verified, isLive/viewers of live blocks (by id), and visible=false of
-- any published block (hide wins; showing it again waits for a publish). public_page also overlays the badge and
-- the address from profiles.
--
-- New: table site_releases (owner select only, no client writes); helpers release_copy() and shown_page() (pure,
-- internal); start_manual_publishing(), publish_my_page(expected), stop_manual_publishing(expected).
-- Replaced, bodies copied whole from the newest migration that defines them, signatures, security definer,
-- search_path and grants unchanged:
-- - public_page(), admin_moderation_target(), admin_moderate(): from 20261201100000_media_kit.sql;
-- - referral_inviter(), my_referrals(): from 20261121120000_referrals.sql;
-- - pages_due_refresh(): from 20261203100000_past_events.sql (it now reads the blocks visitors see, shown_page).
-- sites, sites_guard, sites_history and every writer of sites are unchanged (ADR 0098 says why sites_guard needs
-- nothing: releases are copied by the functions below from the guarded row, and read back with the keys overlaid).
-- Needs on the hosted project, first and in order: every earlier migration (20261128100000_reports.sql,
-- 20261201100000_media_kit.sql and 20261203100000_past_events.sql are local only as of 2026-12-03), since the bodies
-- copied here use them; the first statement refuses to run without them.
-- Tests: supabase/tests/manual_publishing.test.sql (public_pages, media_kit, reports, referrals, past_events, access
-- unchanged).
--
-- Rollback: drop the three functions, shown_page, release_copy and the table; create the six replaced functions again
-- as their source migrations have them, with the same grants. Visitors then see the working copies.

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.moderation_decisions') is null then
    raise exception 'manual_publishing needs 20261128100000_reports.sql first (public.moderation_decisions is missing)';
  end if;
  if position('{profile,mediaKit}' in coalesce((
    select f.prosrc from pg_catalog.pg_proc f where f.oid = to_regprocedure('public.public_page(text)')
  ), '')) = 0 then
    raise exception 'manual_publishing needs 20261201100000_media_kit.sql first (public_page() does not strip the media kit)';
  end if;
  if to_regprocedure('public.pages_due_refresh(timestamptz, timestamptz, text)') is null
    or to_regprocedure('public.block_turns_between(jsonb, timestamptz, timestamptz)') is null then
    raise exception 'manual_publishing needs 20261203100000_past_events.sql first (public.pages_due_refresh is missing)';
  end if;
end;
$$;

-- ── The published copy ──────────────────────────────────────────────────────────────────────
create table public.site_releases (
  profile_id uuid primary key references public.sites (profile_id) on delete cascade,
  page jsonb not null,
  theme jsonb not null,
  published_at timestamptz not null default now(),
  constraint release_documents_are_objects check (jsonb_typeof(page) = 'object' and jsonb_typeof(theme) = 'object'),
  constraint release_size check (pg_column_size(page) + pg_column_size(theme) < 1000000)
);
comment on table public.site_releases is
  'What visitors see while manual publishing is on (one row per account; absent = the working copy in sites is public).';

-- Owners read their own (the dashboard compares it with the working copy); nobody writes it but the functions
-- below. The team reads it only through the admin_* functions.
alter table public.site_releases enable row level security;
create policy "owners read their release" on public.site_releases
  for select to authenticated using (profile_id = (select auth.uid()));
revoke all on public.site_releases from anon;
revoke insert, update, delete on public.site_releases from authenticated;

-- ── Helpers (internal, pure) ────────────────────────────────────────────────────────────────
-- The key arrays are literal: apps/web/src/features/publishing/mirror.test.ts reads them.

/** The working page as publishing stores it: without the live settings, which visitors always get from sites. */
create function public.release_copy(page jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(page -> 'profile') = 'object'
    then jsonb_set(page, '{profile}', (page -> 'profile') - array['visibility', 'mediaKit'])
    else page end;
$$;
revoke execute on function public.release_copy(jsonb) from public, anon, authenticated;

/**
 * What visitors are shown of a page, before public_page's filters: the working copy when there is no release;
 * otherwise the release's content, with
 *   - the profile's live settings and server keys from the working copy (visibility, mediaKit, username, verified),
 *   - each live block's status from the working block with the same id (isLive, viewers; both type 'live'),
 *   - hide wins: a release block whose working block (same id) has visible = false is hidden.
 * Mirrored in apps/web/src/features/publishing/release.ts (LIVE_PROFILE_KEYS + SERVER_PROFILE_KEYS,
 * LIVE_BLOCK_FIELDS, the hide rule); release.test.ts and mirror.test.ts read this file.
 */
create function public.shown_page(working jsonb, release jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when release is null then working else
    jsonb_set(
      jsonb_set(
        public.release_copy(release),
        '{profile}',
        coalesce(case when jsonb_typeof(release -> 'profile') = 'object' then public.release_copy(release) -> 'profile' end, '{}'::jsonb)
          || coalesce((
            select jsonb_object_agg(k.key, working -> 'profile' -> k.key)
            from unnest(array['visibility', 'mediaKit', 'username', 'verified']) as k (key)
            where jsonb_typeof(working -> 'profile') = 'object' and (working -> 'profile') ? k.key
          ), '{}'::jsonb),
        true),
      '{blocks}',
      coalesce((
        select jsonb_agg(
          case when w.block is null then r.block
            else
              case when r.block ->> 'type' = 'live' and w.block ->> 'type' = 'live'
                then (r.block - array['isLive', 'viewers'])
                  || coalesce((
                    select jsonb_object_agg(f.key, w.block -> f.key)
                    from unnest(array['isLive', 'viewers']) as f (key)
                    where w.block ? f.key
                  ), '{}'::jsonb)
                else r.block
              end
              || case when w.block ->> 'visible' = 'false' then '{"visible": false}'::jsonb else '{}'::jsonb end
          end
          order by r.position)
        from jsonb_array_elements(case when jsonb_typeof(release -> 'blocks') = 'array' then release -> 'blocks' else '[]'::jsonb end)
          with ordinality as r (block, position)
        left join lateral (
          select x.block
          from jsonb_array_elements(case when jsonb_typeof(working -> 'blocks') = 'array' then working -> 'blocks' else '[]'::jsonb end) as x (block)
          where jsonb_typeof(r.block) = 'object' and jsonb_typeof(x.block) = 'object'
            and coalesce(r.block ->> 'id', '') <> '' and x.block ->> 'id' = r.block ->> 'id'
          limit 1
        ) w on true
      ), '[]'::jsonb),
      true)
  end;
$$;
revoke execute on function public.shown_page(jsonb, jsonb) from public, anon, authenticated;

-- ── The owner's switch and button ───────────────────────────────────────────────────────────
-- Only these three write site_releases. Each locks the caller's sites row first (`for update`), which serialises it
-- against the editor's guarded save and the iPhone app's write (both `update … where updated_at = base`), so a
-- publish never copies a half-applied version.

/** Manual publishing on: visitors keep the page as it is saved now. Answers {publishedAt}. Idempotent. */
create function public.start_manual_publishing() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  site public.sites%rowtype;
  stamp timestamptz;
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not public.is_active(me) then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  select * into site from public.sites where profile_id = me for update;
  if site.profile_id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not site.onboarded then
    raise exception 'linkyo:notReady' using errcode = 'P0001';
  end if;
  insert into public.site_releases (profile_id, page, theme)
    values (me, public.release_copy(site.page), site.theme)
    on conflict (profile_id) do nothing;
  select r.published_at into stamp from public.site_releases r where r.profile_id = me;
  return jsonb_build_object('publishedAt', stamp);
end;
$$;

/**
 * Publishes the working copy exactly as the caller saw it: `expected` is the sites.updated_at the caller saved last
 * (sent back as received). Refused with linkyo:stale when the row moved on, linkyo:notManual without a release.
 * Answers {publishedAt}. Repeating it with the same version publishes the same content again (idempotent).
 */
create function public.publish_my_page(expected timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  site public.sites%rowtype;
  stamp timestamptz;
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not public.is_active(me) then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  select * into site from public.sites where profile_id = me for update;
  if site.profile_id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if expected is null or expected is distinct from site.updated_at then
    raise exception 'linkyo:stale' using errcode = 'P0001';
  end if;
  update public.site_releases r
    set page = public.release_copy(site.page), theme = site.theme, published_at = now()
    where r.profile_id = me
    returning r.published_at into stamp;
  if stamp is null then
    raise exception 'linkyo:notManual' using errcode = 'P0001';
  end if;
  return jsonb_build_object('publishedAt', stamp);
end;
$$;

/** Manual publishing off: the working copy, as the caller saw it (`expected`), is public again. Answers {stopped}. */
create function public.stop_manual_publishing(expected timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  site public.sites%rowtype;
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not public.is_active(me) then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  select * into site from public.sites where profile_id = me for update;
  if site.profile_id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if expected is null or expected is distinct from site.updated_at then
    raise exception 'linkyo:stale' using errcode = 'P0001';
  end if;
  delete from public.site_releases r where r.profile_id = me;
  if not found then
    raise exception 'linkyo:notManual' using errcode = 'P0001';
  end if;
  return jsonb_build_object('stopped', true);
end;
$$;

revoke execute on function public.start_manual_publishing(), public.publish_my_page(timestamptz),
  public.stop_manual_publishing(timestamptz) from public, anon;
grant execute on function public.start_manual_publishing(), public.publish_my_page(timestamptz),
  public.stop_manual_publishing(timestamptz) to authenticated;

-- ── What visitors may see ───────────────────────────────────────────────────────────────────
/**
 * As in 20261201100000_media_kit.sql, and with a published copy (site_releases) what visitors are shown of it:
 * shown_page(working, release), with the badge and the address overlaid again from profiles, the release's theme and
 * its publish time as `updatedAt`. Every filter (the media kit, blocks, the team's decisions) applies to that page;
 * the legal notice is always the working one. Without a release the answer is byte-identical to before.
 * Same shape: {page, theme, legal, updatedAt}.
 */
create or replace function public.public_page(handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'page', (
      case
        when v.page #> '{profile,mediaKit}' is null then v.page
        when v.page #> '{profile,mediaKit,on}' = 'true'::jsonb
          and coalesce(v.page #> '{profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
          and not exists (
            select 1 from public.moderation_decisions d
            where d.profile_id = s.profile_id and d.action = 'hide_block' and d.lifted_at is null
              and d.block_id = 'profile.mediaKit'
          )
          then v.page
        else v.page #- '{profile,mediaKit}'
      end
    ) || jsonb_build_object('blocks', coalesce((
      select jsonb_agg(e.block order by e.position)
      from jsonb_array_elements(
        case when jsonb_typeof(v.page -> 'blocks') = 'array' then v.page -> 'blocks' else '[]'::jsonb end
      ) with ordinality as e (block, position)
      where public.block_is_public(e.block, now())
        and not exists (
          select 1 from public.moderation_decisions d
          where d.profile_id = s.profile_id and d.action = 'hide_block' and d.lifted_at is null
            and d.block_id = e.block ->> 'id'
        )
    ), '[]'::jsonb)),
    'theme', v.theme,
    'legal', case when public.legal_is_complete(s.legal) then s.legal else '{}'::jsonb end,
    'updatedAt', v.at
  )
  from public.profiles p
  join public.sites s on s.profile_id = p.id
  join auth.users u on u.id = p.id
  left join public.site_releases r on r.profile_id = s.profile_id
  cross join lateral (
    select
      case when r.profile_id is null then s.page
        else jsonb_set(
          jsonb_set(public.shown_page(s.page, r.page), '{profile,verified}', to_jsonb(p.verified), true),
          '{profile,username}', to_jsonb(p.username::text), true)
      end as page,
      coalesce(r.theme, s.theme) as theme,
      coalesce(r.published_at, s.updated_at) as at
  ) v
  where p.username = lower(trim(handle))::extensions.citext
    and p.status = 'active' and s.onboarded and u.email_confirmed_at is not null
    and not exists (
      select 1 from public.moderation_decisions d
      where d.profile_id = p.id and d.action = 'unpublish' and d.lifted_at is null
    );
$$;
grant execute on function public.public_page(text) to anon, authenticated, service_role;

-- ── The team's reads ────────────────────────────────────────────────────────────────────────
/**
 * What the team can restrict on one account: its address and status, its page's blocks (with the owner's own switch
 * and whether the team hid it) and every restriction in force. A page with a media kit lists it after its blocks, as
 * one more row: id 'profile.mediaKit', type 'mediaKit', the label 'Media-Kit' (the console shows its own word for
 * it), `visible` is the owner's switch (`on`).
 *
 * As in 20261201100000_media_kit.sql, and the blocks are what visitors can see first (shown_page: the published copy
 * with the live rules, hide wins included, or the working copy without one). With a published copy, the blocks only
 * the working copy has follow, marked 'unpublished': true. The media kit row is unchanged (a live setting).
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

-- ── The team's decisions ────────────────────────────────────────────────────────────────────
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

-- ── The invite program's page names ─────────────────────────────────────────────────────────
-- The page name other people see is the one visitors see (shown_page): the published copy's while there is one.

/**
 * The caller's invite program, shaped for the Invite screen. Never other people's emails.
 *
 * As in 20261121120000_referrals.sql, and the names of pages are read through shown_page (ADR 0098).
 */
create or replace function public.my_referrals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  return (
    select jsonb_build_object(
      'code', p.referral_code,
      'counted', public.referral_count(me),
      'rewards', coalesce((
        select jsonb_object_agg(w.kind, jsonb_build_object('at', w.granted_at, 'revoked', w.revoked_at is not null))
        from public.rewards w where w.profile_id = me), '{}'::jsonb),
      'verification', (
        select jsonb_build_object(
          'state', v.state, 'at', v.created_at, 'decidedAt', v.decided_at, 'declineReason', v.decline_reason,
          'retryAt', case when v.state = 'declined'
            then v.decided_at + make_interval(days => public.referral_rule('retry_verification_days')) end)
        from public.verification_requests v where v.profile_id = me order by v.created_at desc limit 1),
      'invited', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id,
          -- The page name once its owner finished the welcome flow; never the email.
          'name', case when s.onboarded then nullif(public.shown_page(s.page, sr.page) #>> '{profile,displayName}', '') end,
          'deleted', r.invitee_id is null,
          'status', case
            when r.state = 'qualified' and (r.invitee_id is null or x.status = 'active') then 'counted'
            when r.state = 'pending' then 'pending'
            when r.state = 'held' then 'checking'
            else 'notCounted' end,
          'at', r.created_at) order by r.created_at desc)
        from public.referrals r
        left join public.profiles x on x.id = r.invitee_id
        left join public.sites s on s.profile_id = r.invitee_id
        left join public.site_releases sr on sr.profile_id = s.profile_id
        where r.inviter_id = me), '[]'::jsonb),
      'invitedBy', (
        select jsonb_build_object('name', coalesce(nullif(public.shown_page(s2.page, sr2.page) #>> '{profile,displayName}', ''), i.username::text))
        from public.referrals r2
        join public.profiles i on i.id = r2.inviter_id
        left join public.sites s2 on s2.profile_id = i.id
        left join public.site_releases sr2 on sr2.profile_id = s2.profile_id
        where r2.invitee_id = me)
    )
    from public.profiles p where p.id = me
  );
end;
$$;
revoke execute on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;

/**
 * For the sign-up page: the inviter's page name if their page is public (same rules as
 * public_page), {"name": null} for a valid code whose page isn't, null for an unknown code.
 *
 * As in 20261121120000_referrals.sql, and the name is the one visitors see (shown_page, ADR 0098).
 */
create or replace function public.referral_inviter(code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name',
    case when s.onboarded and u.email_confirmed_at is not null then nullif(public.shown_page(s.page, sr.page) #>> '{profile,displayName}', '') end)
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.sites s on s.profile_id = p.id
  left join public.site_releases sr on sr.profile_id = s.profile_id
  where p.referral_code = lower(trim(referral_inviter.code)) and p.status = 'active';
$$;
grant execute on function public.referral_inviter(text) to anon, authenticated;

-- ── The daily refresh's pages ───────────────────────────────────────────────────────────────
-- As in 20261203100000_past_events.sql, and the blocks are the ones visitors see (shown_page, ADR 0098): with a
-- published copy, a show that ends or a schedule that turns in the release changes the public page, while one that
-- only the working copy holds does not (it is private until the next publish, and the publish drops the cache
-- itself). Without a release shown_page answers the working page, so the list is the same as before. Signature,
-- security definer, search_path and grants unchanged.
create or replace function public.pages_due_refresh(since timestamptz, until timestamptz, after text default '')
returns table (username text)
language sql stable security definer set search_path = '' as $$
  select p.username::text
  from public.profiles p
  join public.sites s on s.profile_id = p.id
  left join public.site_releases r on r.profile_id = s.profile_id
  cross join lateral (select public.shown_page(s.page, r.page) as page) v
  where until > since and until - since <= interval '7 days'
    and p.username::text > coalesce(after, '')
    and p.status = 'active' and s.onboarded
    and jsonb_typeof(v.page -> 'blocks') = 'array'
    and exists (
      select 1 from jsonb_array_elements(v.page -> 'blocks') as e (block)
      where public.block_turns_between(e.block, since, until)
    )
  order by p.username::text
  limit 1000;
$$;
revoke execute on function public.pages_due_refresh(timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.pages_due_refresh(timestamptz, timestamptz, text) to service_role;
