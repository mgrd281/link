-- Pro hides "Mit Linkyo gemacht" (20261212100100_hide_credit.sql, ADR 0121): public_page() answers "hideCredit": true
-- only while the page's own switch (profile.visibility.credit = false, a live setting from the working copy) is off
-- and the account has Pro at the time of the read (public.has_pro); every other page answers byte for byte as before.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'fay' then 'a8000000-0000-4000-8000-000000000001'
    when 'gus' then 'a8000000-0000-4000-8000-000000000002'
    when 'hal' then 'a8000000-0000-4000-8000-000000000003'
    when 'ivy' then 'a8000000-0000-4000-8000-000000000004'
    when 'jo' then 'a8000000-0000-4000-8000-000000000005'
    when 'kim' then 'a8000000-0000-4000-8000-000000000006'
  end)::uuid;
$$;

/** The page's switch, as the dashboard stores it (only false) or takes it away (absent). */
create function pg_temp.set_credit(handle text, shown boolean) returns void
language sql as $$
  update public.sites set page = jsonb_set(page, '{profile,visibility}',
    case when shown then coalesce(page #> '{profile,visibility}', '{}'::jsonb) - 'credit'
      else coalesce(page #> '{profile,visibility}', '{}'::jsonb) || '{"credit": false}'::jsonb end)
  where profile_id = pg_temp.uid(handle);
$$;

/** Whether visitors are told to hide the credit. */
create function pg_temp.hidden(handle text) returns boolean
language sql stable as $$
  select coalesce((public.public_page(handle || '-c') -> 'hideCredit') = 'true'::jsonb, false);
$$;

/** public_page() exactly as 20261204100000_manual_publishing.sql has it, the body before this migration. */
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
-- Fay is Free; Gus has Pro from the team; Hal has Pro and keeps the credit; Ivy has Pro for life from the invite
-- program; Jo's Pro has ended; Kim has Pro and publishes by hand.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  select pg_temp.uid(handle), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', handle || '@example.com',
    jsonb_build_object('username', handle || '-c', 'locale', 'de'), '{}', now(), now(), now()
  from unnest(array['fay', 'gus', 'hal', 'ivy', 'jo', 'kim']) as handle;
insert into public.sites (profile_id, onboarded, theme, page)
  select pg_temp.uid(handle), true, '{"template":"nocturne"}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', initcap(handle), 'visibility', '{"credit": false}'::jsonb),
    'blocks', jsonb_build_array(jsonb_build_object('id', 'l1', 'type', 'link', 'title', 'Link', 'url', 'https://example.com')))
  from unnest(array['fay', 'gus', 'ivy', 'jo', 'kim']) as handle;
insert into public.sites (profile_id, onboarded, theme, page) values
  (pg_temp.uid('hal'), true, '{"template":"daylight"}', '{"profile":{"displayName":"Hal","visibility":{"desktopQr":false}},"blocks":[]}');
insert into public.entitlements (profile_id, product, source, status) values
  (pg_temp.uid('gus'), 'pro', 'team', 'active'),
  (pg_temp.uid('hal'), 'pro', 'team', 'active'),
  (pg_temp.uid('kim'), 'pro', 'team', 'active');
insert into public.entitlements (profile_id, product, source, status, current_period_end) values
  (pg_temp.uid('jo'), 'pro', 'stripe', 'active', now() - interval '1 day');
insert into public.rewards (profile_id, kind) values (pg_temp.uid('ivy'), 'pro_for_life');

-- ── 1. Only Pro hides the credit, decided at the read ──────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.public_page('gus-c') -> 'hideCredit', 'true'::jsonb, 'a visitor of a Pro page that switched the credit off is told to hide it');
select is(public.public_page('gus-c') #> '{page,profile,displayName}', '"Gus"'::jsonb, 'beside the page as before');
select ok(not public.public_page('fay-c') ? 'hideCredit', 'a Free page that stored the switch off has no such key at all');
reset role;
select ok(not pg_temp.hidden('fay'), 'so a Free account that stored the switch off still shows the credit');
select ok(pg_temp.hidden('gus'), 'Pro from the team hides it');
select ok(pg_temp.hidden('ivy'), 'so does Pro for life from the invite program');
select ok(not pg_temp.hidden('jo'), 'a Pro whose period has ended does not');
select ok(not pg_temp.hidden('hal'), 'a Pro account that keeps the credit shows it');

update public.rewards set revoked_at = now() where profile_id = pg_temp.uid('ivy');
select ok(not pg_temp.hidden('ivy'), 'once the team revokes the reward, the credit is back at the next read');
update public.entitlements set status = 'canceled' where profile_id = pg_temp.uid('gus');
select ok(not pg_temp.hidden('gus'), 'and once Pro ends');
update public.entitlements set status = 'active' where profile_id = pg_temp.uid('gus');
select pg_temp.set_credit('gus', true);
select ok(not pg_temp.hidden('gus'), 'switched on again, the credit shows');
select pg_temp.set_credit('gus', false);
select ok(pg_temp.hidden('gus'), 'and off again, it hides');
update public.sites set page = jsonb_set(page, '{profile,visibility,credit}', '"false"') where profile_id = pg_temp.uid('gus');
select ok(not pg_temp.hidden('gus'), 'only a stored false counts, not a string that says so');
select pg_temp.set_credit('gus', false);

-- ── 2. A live setting under manual publishing ──────────────────────────────────────────────
insert into public.site_releases (profile_id, page, theme)
  select profile_id, public.release_copy(page), theme from public.sites where profile_id = pg_temp.uid('kim');
select ok(not ((select page -> 'profile' from public.site_releases where profile_id = pg_temp.uid('kim')) ? 'visibility'), 'the published copy holds no switch');
select ok(pg_temp.hidden('kim'), 'the working copy''s switch applies at once');
select pg_temp.set_credit('kim', true);
select ok(not pg_temp.hidden('kim'), 'switching it on again too, without a publish');

-- ── 3. Every other page answers as before ──────────────────────────────────────────────────
select is(public.public_page(h || '-c'), pg_temp.previous_public_page(h || '-c'), h || ': the answer is unchanged')
  from unnest(array['fay', 'hal', 'ivy', 'jo', 'kim']) as h;
select is(public.public_page('gus-c') - 'hideCredit', pg_temp.previous_public_page('gus-c'), 'and a hidden credit adds only its key');
select is(public.public_page('nobody-c'), null, 'an unknown address is still no page');

select * from finish();
rollback;
