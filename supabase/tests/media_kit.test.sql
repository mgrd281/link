-- Media kit (20261201100000_media_kit.sql, ADR 0095): visitors get a page's kit only while its owner
-- switched it on, the page is not paused and the team has not hidden it; the team hides a kit like a
-- block, under the id 'profile.mediaKit'.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Kira's kit is on. Lou's is switched off, Max never touched the switch, Noa paused her page with the
-- kit on, Rio's switch is the word "true", Pia's kit is not an object and Ola has none. Tom owns the team.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  ('a5000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'kira@example.com', '{"username":"kira-kit","locale":"en"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lou@example.com', '{"username":"lou-kit","locale":"de"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'max@example.com', '{"username":"max-kit","locale":"de"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'noa@example.com', '{"username":"noa-kit","locale":"ar"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rio@example.com', '{"username":"rio-kit","locale":"de"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia@example.com', '{"username":"pia-kit","locale":"de"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ola@example.com', '{"username":"ola-kit","locale":"de"}', '{}', now(), now(), now()),
  ('a5000000-0000-4000-8000-000000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tom@example.com', '{"username":"tom-team","locale":"de"}', '{}', now(), now(), now());
insert into public.team_members (user_id, role) values ('a5000000-0000-4000-8000-000000000008', 'owner');

-- What a kit holds that only its owner may decide to show: a business address, a rate, audience shares.
-- The figures are chosen so that no date or time in an answer can contain them.
create temporary table kits (name text primary key, kit jsonb not null) on commit drop;
insert into kits values
  ('on', '{"on":true,"email":"deals@kira.example","reachAsOf":"2026-11-29",
    "reach":[{"id":"r1","platform":"tiktok","handle":"@kira","metric":"followers","value":83117}],
    "offers":[{"id":"o1","title":"One reel","from":914327}],"audience":{"women":63.125,"men":35}}'),
  ('secret', '{"email":"private@lou.example","reach":[{"id":"r1","platform":"instagram","handle":"@lou","metric":"followers","value":68000}],
    "offers":[{"id":"o1","title":"Two stories","from":987654}],"audience":{"women":71.375,"men":27,"engagement":84.625}}');
grant select on kits to anon, authenticated;

insert into public.sites (profile_id, onboarded, theme, page) values
  ('a5000000-0000-4000-8000-000000000001', true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Kira', 'mediaKit', (select kit from kits where name = 'on')),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'shop', 'type', 'link', 'title', 'My shop', 'url', 'https://example.com'),
      jsonb_build_object('id', 'about', 'type', 'text', 'text', 'About Kira')
    ))),
  ('a5000000-0000-4000-8000-000000000002', true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Lou', 'mediaKit', (select kit || '{"on":false}' from kits where name = 'secret')),
    'blocks', jsonb_build_array(jsonb_build_object('id', 'tour', 'type', 'link', 'title', 'Tour')))),
  ('a5000000-0000-4000-8000-000000000003', true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Max', 'mediaKit', (select kit from kits where name = 'secret')),
    'blocks', '[]'::jsonb)),
  ('a5000000-0000-4000-8000-000000000004', true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Noa', 'visibility', jsonb_build_object('paused', true),
      'mediaKit', (select kit || '{"on":true}' from kits where name = 'secret')),
    'blocks', '[]'::jsonb)),
  ('a5000000-0000-4000-8000-000000000005', true, '{}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Rio', 'mediaKit', (select kit || '{"on":"true"}' from kits where name = 'secret')),
    'blocks', '[]'::jsonb)),
  ('a5000000-0000-4000-8000-000000000006', true, '{}', '{"profile":{"displayName":"Pia","mediaKit":"private@pia.example"},"blocks":[]}'),
  ('a5000000-0000-4000-8000-000000000007', true, '{}', '{"profile":{"displayName":"Ola"},"blocks":[{"id":"news","type":"link","title":"News"}]}');

-- ── 1. Visitors: only a kit that is on ──────────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select ok(has_function_privilege('anon', 'public.public_page(text)', 'execute'), 'visitors still read public pages');
select is(public.public_page('kira-kit') #> '{page,profile,mediaKit}', (select kit from kits where name = 'on'),
  'a kit switched on reaches visitors as it is stored');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.public_page('kira-kit')) k),
  array['legal', 'page', 'theme', 'updatedAt'], 'the answer keeps its four keys');
select is((select array_agg(b ->> 'id') from jsonb_array_elements(public.public_page('kira-kit') #> '{page,blocks}') b),
  array['shop', 'about'], 'and the blocks as before');

select ok(not (public.public_page('lou-kit') #> '{page,profile}') ? 'mediaKit', 'a kit switched off is left out');
select ok((public.public_page('lou-kit') - 'updatedAt')::text not like '%private@lou.example%'
    and (public.public_page('lou-kit') - 'updatedAt')::text not like '%987654%'
    and (public.public_page('lou-kit') - 'updatedAt')::text not like '%71.375%'
    and (public.public_page('lou-kit') - 'updatedAt')::text not like '%84.625%'
    and (public.public_page('lou-kit') - 'updatedAt')::text not like '%68000%',
  'none of its address, rates, audience shares or figures is anywhere in the answer');
select is(public.public_page('lou-kit') #>> '{page,profile,displayName}', 'Lou', 'the rest of the profile is unchanged');
select is((select array_agg(b ->> 'id') from jsonb_array_elements(public.public_page('lou-kit') #> '{page,blocks}') b),
  array['tour'], 'and so are the blocks');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.public_page('lou-kit')) k),
  array['legal', 'page', 'theme', 'updatedAt'], 'the answer keeps its four keys without the kit too');

select ok(not (public.public_page('max-kit') #> '{page,profile}') ? 'mediaKit', 'a kit whose switch was never set is off');
select ok(public.public_page('max-kit')::text not like '%private@lou.example%', 'and leaks nothing');
select ok(not (public.public_page('noa-kit') #> '{page,profile}') ? 'mediaKit', 'a paused page has no kit, even switched on');
select is(public.public_page('noa-kit') #> '{page,profile,visibility}', '{"paused": true}'::jsonb, 'the pause itself still reaches the app');
select ok(not (public.public_page('rio-kit') #> '{page,profile}') ? 'mediaKit', 'only the boolean true switches it on, not the word');
select ok(not (public.public_page('pia-kit') #> '{page,profile}') ? 'mediaKit', 'a kit that is not an object is left out');
select ok(public.public_page('pia-kit')::text not like '%private@pia.example%', 'whatever it holds');
select is((public.public_page('ola-kit') #> '{page,profile}') - 'verified' - 'username', '{"displayName": "Ola"}'::jsonb,
  'a page without a kit is unchanged');
reset role;

-- ── 2. The team sees the kit as one more row ────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
select is(jsonb_array_length(public.admin_moderation_target('a5000000-0000-4000-8000-000000000001') -> 'blocks'), 3,
  'the target lists the page''s blocks and its kit');
select is(public.admin_moderation_target('a5000000-0000-4000-8000-000000000001') -> 'blocks' -> 2,
  '{"id": "profile.mediaKit", "type": "mediaKit", "label": "Media-Kit", "visible": true, "hidden": false}'::jsonb,
  'the kit comes last, under its own id, with the owner''s switch');
select is(public.admin_moderation_target('a5000000-0000-4000-8000-000000000001') -> 'blocks' -> 0 ->> 'id', 'shop', 'after the blocks, in their order');
select is((public.admin_moderation_target('a5000000-0000-4000-8000-000000000002') -> 'blocks' -> 1 ->> 'visible')::boolean, false,
  'a kit switched off is listed as off');
select is((public.admin_moderation_target('a5000000-0000-4000-8000-000000000003') -> 'blocks' -> 0 ->> 'visible')::boolean, false,
  'and so is one whose switch was never set');
select ok(not exists (
    select 1 from jsonb_array_elements(public.admin_moderation_target('a5000000-0000-4000-8000-000000000007') -> 'blocks') b
    where b ->> 'id' = 'profile.mediaKit'),
  'a page without a kit has no kit row');
select is(jsonb_array_length(public.admin_moderation_target('a5000000-0000-4000-8000-000000000006') -> 'blocks'), 0,
  'nor has a kit that is not an object');
select throws_ok($$ select public.admin_moderate('a5000000-0000-4000-8000-000000000007', 'hide_block', 'There is no kit to hide here.', 'terms', 'profile.mediaKit') $$,
  'P0001', 'linkyo:blockNotFound', 'a kit that is not there cannot be hidden');
select throws_ok($$ select public.admin_moderate('a5000000-0000-4000-8000-000000000006', 'hide_block', 'There is no kit to hide here.', 'terms', 'profile.mediaKit') $$,
  'P0001', 'linkyo:blockNotFound', 'nor one that is not an object');

select set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.admin_moderation_target('a5000000-0000-4000-8000-000000000002') $$,
  '42501', 'linkyo:forbidden', 'a creator does not read the team''s view');
select throws_ok($$ select public.admin_moderate('a5000000-0000-4000-8000-000000000002', 'hide_block', 'Hiding somebody else''s kit.', 'terms', 'profile.mediaKit') $$,
  '42501', 'linkyo:forbidden', 'or hide another creator''s kit');

-- ── 3. Hiding a kit, and lifting it ─────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
select set_config('test.hidden', public.admin_moderate('a5000000-0000-4000-8000-000000000001', 'hide_block',
  'The kit claims follower numbers the linked accounts do not have.', 'terms', 'profile.mediaKit')::text, true);
select is(current_setting('test.hidden')::jsonb ->> 'blockLabel', 'Media-Kit', 'the team hides the kit; the answer names it');
select is((select action || ' ' || block_id || ' ' || block_label || ' ' || ground from public.moderation_decisions
    where id = (current_setting('test.hidden')::jsonb ->> 'decision')::uuid),
  'hide_block profile.mediaKit Media-Kit terms', 'the decision is recorded under the kit''s id');
select is((select action || ' ' || (details ->> 'block') from public.audit_log order by id desc limit 1), 'moderation.hide Media-Kit',
  'the activity log has it');
select ok((public.admin_moderation_target('a5000000-0000-4000-8000-000000000001') -> 'blocks' -> 2 ->> 'hidden')::boolean, 'the target shows it hidden');
select is(public.admin_moderation_target('a5000000-0000-4000-8000-000000000001') -> 'inForce' -> 0 ->> 'blockId', 'profile.mediaKit',
  'among the restrictions in force');
select throws_ok($$ select public.admin_moderate('a5000000-0000-4000-8000-000000000001', 'hide_block', 'Hiding the very same kit twice.', 'terms', 'profile.mediaKit') $$,
  'P0001', 'linkyo:alreadyDone', 'a kit is hidden once');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ok(not (public.public_page('kira-kit') #> '{page,profile}') ? 'mediaKit', 'visitors no longer get the hidden kit');
select ok((public.public_page('kira-kit') - 'updatedAt')::text not like '%deals@kira.example%'
    and (public.public_page('kira-kit') - 'updatedAt')::text not like '%914327%'
    and (public.public_page('kira-kit') - 'updatedAt')::text not like '%63.125%',
  'nor anything in it');
select is((select array_agg(b ->> 'id') from jsonb_array_elements(public.public_page('kira-kit') #> '{page,blocks}') b),
  array['shop', 'about'], 'the page and its blocks stay');
reset role;
select is((select page #> '{profile,mediaKit}' from public.sites where profile_id = 'a5000000-0000-4000-8000-000000000001'),
  (select kit from kits where name = 'on'), 'the creator''s own kit is unchanged (only visitors miss it)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.my_moderation() -> 0 ->> 'blockId', 'profile.mediaKit', 'the creator reads which part the team hid');
select is(public.my_moderation() -> 0 ->> 'reason', 'The kit claims follower numbers the linked accounts do not have.', 'and why');

select set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
select is(public.admin_lift_moderation((current_setting('test.hidden')::jsonb ->> 'decision')::uuid,
  'The creator corrected the figures and sent screenshots.') ->> 'action', 'hide_block', 'the team lifts it');
select is((public.admin_moderation_target('a5000000-0000-4000-8000-000000000001') -> 'blocks' -> 2 ->> 'hidden')::boolean, false,
  'the target shows it shown again');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.public_page('kira-kit') #> '{page,profile,mediaKit}', (select kit from kits where name = 'on'), 'visitors get the kit back');
reset role;

-- Hiding a block leaves the kit alone, and a kit hidden while off stays hidden once switched on.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
select lives_ok($$ select public.admin_moderate('a5000000-0000-4000-8000-000000000001', 'hide_block', 'The text names a private address.', 'illegal', 'about') $$,
  'the team hides one of Kira''s blocks');
select is(public.admin_moderate('a5000000-0000-4000-8000-000000000002', 'hide_block', 'The kit names brands that never worked with Lou.', 'illegal', 'profile.mediaKit') ->> 'blockLabel',
  'Media-Kit', 'a kit can be hidden while it is off');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select array_agg(b ->> 'id') from jsonb_array_elements(public.public_page('kira-kit') #> '{page,blocks}') b),
  array['shop'], 'the hidden block is gone');
select ok((public.public_page('kira-kit') #> '{page,profile}') ? 'mediaKit', 'the kit is not');
reset role;
update public.sites set page = jsonb_set(page, '{profile,mediaKit,on}', 'true'::jsonb) where profile_id = 'a5000000-0000-4000-8000-000000000002';
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ok(not (public.public_page('lou-kit') #> '{page,profile}') ? 'mediaKit', 'switching on a hidden kit does not show it');
reset role;

select * from finish();
rollback;
