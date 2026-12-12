-- One creator page in several languages (ADR 0124, docs/DECISIONS/0124-page-languages.md).
--
-- A page's other languages are content of its document: profile.translations, keyed by language (de, en, ar), each
-- with the translated texts of the profile and of each block by its id (packages/blocks/src/translations.ts). They are
-- published with the page (release_copy() keeps them: not a live setting) and read by visitors through public_page()
-- only. No table, no column: nothing new is stored about a person.
--
-- What changes here: public_page() hands out a block's translations only for a block it hands out. A hidden block, one
-- outside its schedule or one the team hid keeps its translated title away from visitors exactly as its own title.
-- Only the languages of the site, and in each only its profile texts, its block texts and its AI mark, are handed out.
-- A page without translations answers byte for byte as before (`shown_translations` returns it untouched).
--
-- Replaced, body copied whole from 20261212100100_hide_credit.sql (the newest definition), signature, security
-- definer, search_path and grant unchanged: public_page(). Only the 'page' value now goes through
-- public.shown_translations(). Needs on the hosted project, first and in order: every earlier migration; the first
-- statement refuses to run without hide_credit's body.
-- Tests: supabase/tests/page_languages.test.sql (public_pages, media_kit, hide_credit, manual_publishing unchanged).
--
-- Rollback: create public_page() again as 20261212100100_hide_credit.sql has it (same grant), then drop function
-- public.shown_translations(jsonb). Stored translations stay in the page documents; visitors then get none (the app
-- shows the main language only once the route code is rolled back too, see the ADR).

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if position('hideCredit' in coalesce((
    select f.prosrc from pg_catalog.pg_proc f where f.oid = to_regprocedure('public.public_page(text)')
  ), '')) = 0 then
    raise exception 'page_languages needs 20261212100100_hide_credit.sql first (public_page() answers no hideCredit)';
  end if;
end;
$$;

-- ── Helper (internal, pure) ─────────────────────────────────────────────────────────────────
/**
 * The page with only the translations visitors may get: for each language of the site (de, en, ar) whose entry is an
 * object, its `profile` texts and its `ai` mark as stored, and its `blocks` texts only for the ids of the blocks the
 * page holds (public_page() passes the page after its block filters). Anything else under profile.translations is left
 * out; a profile.translations that is not an object is removed. A page without the key is returned untouched.
 * Mirrored in apps/web/src/features/creator/public-page.ts (`withShownTranslations`), which also drops the texts of
 * shows that have ended and checks each text.
 */
create function public.shown_translations(page jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when page #> '{profile,translations}' is null then page
    when jsonb_typeof(page #> '{profile,translations}') <> 'object' then page #- '{profile,translations}'
    else jsonb_set(page, '{profile,translations}', coalesce((
      select jsonb_object_agg(t.language,
        coalesce((
          select jsonb_object_agg(k.key, t.entry -> k.key)
          from unnest(array['profile', 'ai']) as k (key)
          where t.entry ? k.key
        ), '{}'::jsonb)
        || case when jsonb_typeof(t.entry -> 'blocks') = 'object' then jsonb_build_object('blocks', coalesce((
          select jsonb_object_agg(b.id, b.texts)
          from jsonb_each(t.entry -> 'blocks') as b (id, texts)
          where exists (
            select 1
            from jsonb_array_elements(case when jsonb_typeof(page -> 'blocks') = 'array' then page -> 'blocks' else '[]'::jsonb end) as x (block)
            where jsonb_typeof(x.block) = 'object' and x.block ->> 'id' = b.id
          )
        ), '{}'::jsonb)) else '{}'::jsonb end)
      from jsonb_each(page #> '{profile,translations}') as t (language, entry)
      where t.language in ('de', 'en', 'ar') and jsonb_typeof(t.entry) = 'object'
    ), '{}'::jsonb), false)
  end;
$$;
revoke execute on function public.shown_translations(jsonb) from public, anon, authenticated;

-- ── What visitors may see ───────────────────────────────────────────────────────────────────
/**
 * As in 20261212100100_hide_credit.sql, with the page's translations limited to what it shows
 * (public.shown_translations). Same shape: {page, theme, legal, updatedAt} and "hideCredit" where it applies.
 */
create or replace function public.public_page(handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'page', public.shown_translations((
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
    ), '[]'::jsonb))),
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
