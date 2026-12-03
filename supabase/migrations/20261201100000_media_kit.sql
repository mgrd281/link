-- Media kit: privacy and moderation (ADR 0095, package P2; docs/DECISIONS/0095-media-kit.md).
--
-- The kit lives in the page document, at `profile.mediaKit`: the creator's own figures, rates, audience
-- shares and perhaps a business e-mail. public_page() is open to visitors and handed out all of
-- `sites.page`, so from here on it leaves the kit out unless all three hold:
-- - its owner switched it on (`on` is the boolean true; absent, false or anything else is off);
-- - the page is not paused (`profile.visibility.paused`);
-- - no decision of the team hides it.
-- The team hides a kit like a block: `hide_block` with the id 'profile.mediaKit', which no block can
-- carry (pageSchema refuses block ids that start with "profile."). admin_moderation_target() lists the
-- kit as one more row, and admin_moderate() accepts that id.
--
-- No table and no column. The three functions keep their signatures, `security definer`, `search_path`
-- and grants; only their bodies change, so the generated types stay as they are. The app strips a kit
-- that is off as well (`toPublicPage`); this is the line that holds for anyone with the public key.
-- Go-live blocker: real accounts must not go live before this migration is applied (ADR 0095).
-- Tests: supabase/tests/media_kit.test.sql (public_pages.test.sql and reports.test.sql unchanged).
--
-- Rollback: create the three functions again as 20261128100000_reports.sql has them (public_page,
-- admin_moderation_target, admin_moderate), with the same grants. Nothing else depends on this file.

-- ── What visitors may see ───────────────────────────────────────────────────────────────────
/**
 * As in 20261128100000_reports.sql, and the media kit only while it is public: switched on by its owner,
 * on a page that is not paused, and not hidden by the team. Otherwise the key is gone, with every figure,
 * rate, audience share and address in it. A page without a kit is passed on untouched (a `profile`
 * that is not an object has none). Same shape: {page, theme, legal, updatedAt}.
 */
create or replace function public.public_page(handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'page', (
      case
        when s.page #> '{profile,mediaKit}' is null then s.page
        when s.page #> '{profile,mediaKit,on}' = 'true'::jsonb
          and coalesce(s.page #> '{profile,visibility,paused}', 'false'::jsonb) <> 'true'::jsonb
          and not exists (
            select 1 from public.moderation_decisions d
            where d.profile_id = s.profile_id and d.action = 'hide_block' and d.lifted_at is null
              and d.block_id = 'profile.mediaKit'
          )
          then s.page
        else s.page #- '{profile,mediaKit}'
      end
    ) || jsonb_build_object('blocks', coalesce((
      select jsonb_agg(e.block order by e.position)
      from jsonb_array_elements(
        case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end
      ) with ordinality as e (block, position)
      where public.block_is_public(e.block, now())
        and not exists (
          select 1 from public.moderation_decisions d
          where d.profile_id = s.profile_id and d.action = 'hide_block' and d.lifted_at is null
            and d.block_id = e.block ->> 'id'
        )
    ), '[]'::jsonb)),
    'theme', s.theme,
    'legal', case when public.legal_is_complete(s.legal) then s.legal else '{}'::jsonb end,
    'updatedAt', s.updated_at
  )
  from public.profiles p
  join public.sites s on s.profile_id = p.id
  join auth.users u on u.id = p.id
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
 * What the team can restrict on one account: its address and status, its page's blocks (as stored,
 * with the owner's own switch and whether the team hid it) and every restriction in force. A page with
 * a media kit lists it after its blocks, as one more row: id 'profile.mediaKit', type 'mediaKit', the
 * label 'Media-Kit' (the console shows its own word for it), `visible` is the owner's switch (`on`).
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
      select jsonb_agg(jsonb_build_object(
        'id', e.block ->> 'id', 'type', coalesce(e.block ->> 'type', ''), 'label', public.block_label(e.block),
        'visible', coalesce(e.block ->> 'visible', 'true') <> 'false',
        'hidden', exists (
          select 1 from public.moderation_decisions d
          where d.profile_id = p.id and d.action = 'hide_block' and d.lifted_at is null and d.block_id = e.block ->> 'id'
        )
      ) order by e.position)
      from public.sites s,
        jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end)
          with ordinality as e (block, position)
      where s.profile_id = p.id and jsonb_typeof(e.block) = 'object' and coalesce(e.block ->> 'id', '') <> ''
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
      select public.block_label(e.block) into label
      from public.sites s,
        jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end) e (block)
      where s.profile_id = customer and jsonb_typeof(e.block) = 'object' and e.block ->> 'id' = target_block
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
