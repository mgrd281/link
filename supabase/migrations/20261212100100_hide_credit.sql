-- Pro can hide "Mit Linkyo gemacht" (ADR 0121, docs/DECISIONS/0121-hide-credit.md).
--
-- A creator switches the credit off in Settings › Sichtbarkeit: profile.visibility.credit = false in the page
-- document (only false is stored), a live setting like visibility.desktopQr (release_copy() strips visibility and
-- shown_page() takes it from the working copy, so it never waits for a publish). Whether visitors see the credit is
-- decided here, never by the page document alone: public_page() adds "hideCredit": true to its answer only while the
-- stored switch is off AND public.has_pro(account) is true at the time of the read. A Free account that stored
-- credit: false (by hand, through the API, or after its Pro ended) gets no key, so its page keeps the credit. The
-- footer's other links (the imprint, Linkyo's privacy notice, the report form) are not touched: they are drawn by the
-- route in every case (ADR 0092, 0067).
--
-- Replaced, body copied whole from 20261204100000_manual_publishing.sql (the newest definition), signature, security
-- definer, search_path and grant unchanged: public_page(). Only the part after 'updatedAt' is new. Every page whose
-- switch is not stored as false answers byte for byte as before.
-- Needs on the hosted project, first and in order: every earlier migration (manual publishing's shown_page and
-- site_releases, has_pro from 20261123100400_review_fixes.sql); the first statement refuses to run without them.
-- Tests: supabase/tests/hide_credit.test.sql (public_pages, media_kit, reports, manual_publishing unchanged).
--
-- Rollback: create public_page() again as 20261204100000_manual_publishing.sql has it (same grant). Every page then
-- shows the credit again; the stored switches stay and do nothing.

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if position('shown_page(' in coalesce((
    select f.prosrc from pg_catalog.pg_proc f where f.oid = to_regprocedure('public.public_page(text)')
  ), '')) = 0 or to_regclass('public.site_releases') is null then
    raise exception 'hide_credit needs 20261204100000_manual_publishing.sql first (public_page() does not read site_releases)';
  end if;
  if to_regprocedure('public.has_pro(uuid)') is null then
    raise exception 'hide_credit needs 20261123100200_billing.sql first (public.has_pro is missing)';
  end if;
end;
$$;

-- ── What visitors may see ───────────────────────────────────────────────────────────────────
/**
 * As in 20261204100000_manual_publishing.sql, and "hideCredit": true when the page's own switch
 * (profile.visibility.credit, from the working copy like every live setting) is off and the account has Pro now
 * (public.has_pro, read only for such a page). Same shape otherwise: {page, theme, legal, updatedAt}.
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
  ) || (
    -- ADR 0121: the owner switched "Mit Linkyo gemacht" off (a live setting, from the working copy) and the account
    -- has Pro right now. Every other page answers exactly as before (no key at all).
    case when v.page #> '{profile,visibility,credit}' = 'false'::jsonb then
      case when public.has_pro(p.id) then '{"hideCredit": true}'::jsonb else '{}'::jsonb end
    else '{}'::jsonb end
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
