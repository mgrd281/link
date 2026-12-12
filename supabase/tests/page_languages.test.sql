-- One page in several languages (20261212150000_page_languages.sql, ADR 0124): public_page() hands out a block's
-- translations only for a block it hands out, only the site's languages and in each only its profile texts, block texts
-- and AI mark. A page without translations answers byte for byte as before; translations are content, so under
-- manual publishing visitors get the published copy's.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'lea' then 'a9000000-0000-4000-8000-000000000001'
    when 'max' then 'a9000000-0000-4000-8000-000000000002'
    when 'nia' then 'a9000000-0000-4000-8000-000000000003'
  end)::uuid;
$$;

/** The translations visitors get. */
create function pg_temp.shown(handle text) returns jsonb
language sql stable as $$
  select public.public_page(handle || '-l') #> '{page,profile,translations}';
$$;

/** public_page() exactly as 20261212100100_hide_credit.sql has it, the body before this migration. */
create function pg_temp.previous_public_page(handle text) returns jsonb
language sql stable as $$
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

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Lea's page speaks German and English, with a hidden block and one the team hid; Max has no translations; Nia
-- publishes by hand.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  select pg_temp.uid(handle), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', handle || '@example.com',
    jsonb_build_object('username', handle || '-l', 'locale', 'de'), '{}', now(), now(), now()
  from unnest(array['lea', 'max', 'nia']) as handle;
insert into public.sites (profile_id, onboarded, theme, page) values
  (pg_temp.uid('lea'), true, '{"template":"nocturne"}', $json${
    "profile": {"displayName": "Lea", "bio": "Lieder", "locale": "de", "translations": {
      "en": {"profile": {"abc": "Songs"}, "ai": true, "note": "kept out",
        "blocks": {"l1": {"k1": "Tickets"}, "hidden": {"k2": "Secret title"}, "team": {"k3": "Hidden by the team"}, "gone": {"k4": "Old block"}}},
      "fr": {"profile": {"abc": "Chansons"}},
      "ar": "not an object"
    }},
    "blocks": [
      {"id": "l1", "type": "link", "title": "Karten", "url": "https://example.com"},
      {"id": "hidden", "type": "link", "title": "Geheim", "url": "https://example.com", "visible": false},
      {"id": "team", "type": "link", "title": "Gemeldet", "url": "https://example.com"}
    ]}$json$),
  (pg_temp.uid('max'), true, '{"template":"daylight"}', '{"profile":{"displayName":"Max","locale":"en"},"blocks":[{"id":"l1","type":"link","title":"Shop","url":"https://example.com"}]}'),
  (pg_temp.uid('nia'), true, '{"template":"daylight"}', $json${
    "profile": {"displayName": "Nia", "locale": "ar", "translations": {"en": {"profile": {"abc": "Published"}}}},
    "blocks": []}$json$);
insert into public.moderation_decisions (profile_id, username, action, block_id, ground, reason)
  values (pg_temp.uid('lea'), 'lea-l', 'hide_block', 'team', 'terms', 'The block breaks the terms of use.');

-- ── 1. Only what visitors get ──────────────────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  pg_temp.shown('lea'),
  '{"en": {"profile": {"abc": "Songs"}, "ai": true, "blocks": {"l1": {"k1": "Tickets"}}}}'::jsonb,
  'a visitor gets the translations of the blocks shown only, the site''s languages only, and no other key');
select is(public.public_page('lea-l') #> '{page,blocks}' -> 0 ->> 'id', 'l1', 'beside the blocks as before');
reset role;
select ok(not (pg_temp.shown('lea') -> 'en' -> 'blocks' ? 'hidden'), 'a hidden block''s translated title stays away like its own');
select ok(not (pg_temp.shown('lea') -> 'en' -> 'blocks' ? 'team'), 'so does one of a block the team hid');
update public.moderation_decisions set lifted_at = now() where profile_id = pg_temp.uid('lea') and block_id = 'team';
select is(pg_temp.shown('lea') #> '{en,blocks,team}', '{"k3": "Hidden by the team"}'::jsonb, 'once the decision is lifted it is back with its block');
update public.sites set page = jsonb_set(page, '{profile,translations}', '"broken"') where profile_id = pg_temp.uid('lea');
select ok(not (public.public_page('lea-l') #> '{page,profile}' ? 'translations'), 'translations that are not an object are left out');

-- ── 2. A page without translations answers as before ───────────────────────────────────────
select is(public.public_page('max-l'), pg_temp.previous_public_page('max-l'), 'a page without translations: the answer is unchanged');
select is(public.shown_translations('{"profile":{"displayName":"X"},"blocks":[]}'::jsonb), '{"profile":{"displayName":"X"},"blocks":[]}'::jsonb, 'the helper leaves such a page untouched');
select is(public.public_page('nobody-l'), null, 'an unknown address is still no page');

-- ── 3. Content: published with the page ────────────────────────────────────────────────────
insert into public.site_releases (profile_id, page, theme)
  select profile_id, public.release_copy(page), theme from public.sites where profile_id = pg_temp.uid('nia');
select is((select page #> '{profile,translations}' from public.site_releases where profile_id = pg_temp.uid('nia')), '{"en": {"profile": {"abc": "Published"}}}'::jsonb, 'the published copy holds the translations');
update public.sites set page = jsonb_set(page, '{profile,translations,en,profile,abc}', '"Draft"') where profile_id = pg_temp.uid('nia');
select is(pg_temp.shown('nia') #> '{en,profile,abc}', '"Published"'::jsonb, 'visitors get the published translation until the next publish');

-- ── 4. Nobody but public_page() calls the helper ───────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.shown_translations(jsonb)', 'execute'), 'visitors cannot call the helper');
select ok(not has_function_privilege('authenticated', 'public.shown_translations(jsonb)', 'execute'), 'nor can owners');

select * from finish();
rollback;
