-- Manual publishing (20261204100000_manual_publishing.sql, ADR 0098): while a creator has a published copy
-- (site_releases), visitors see it with the working copy's live settings, server keys, live status and hides; only
-- three owner functions write it; the team sees and hides what visitors see; everyone else's page is unchanged.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** The ids of this file's people. */
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'ana' then 'a6000000-0000-4000-8000-000000000001'
    when 'ben' then 'a6000000-0000-4000-8000-000000000002'
    when 'cleo' then 'a6000000-0000-4000-8000-000000000003'
    when 'dan' then 'a6000000-0000-4000-8000-000000000004'
    when 'tom' then 'a6000000-0000-4000-8000-000000000005'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** The ids of the blocks visitors get from public_page(), in order (null: no page). */
create function pg_temp.shown(address text) returns text[]
language sql stable as $$
  select coalesce((
    select array_agg(b.block ->> 'id' order by b.position)
    from jsonb_array_elements(public.public_page(address) #> '{page,blocks}') with ordinality as b (block, position)
  ), '{}'::text[]);
$$;

/** One block of what visitors get from public_page(), by id. */
create function pg_temp.shown_block(address text, block_id text) returns jsonb
language sql stable as $$
  select b from jsonb_array_elements(public.public_page(address) #> '{page,blocks}') b where b ->> 'id' = block_id;
$$;

/** Editing the working copy as the editor's autosave does (sites_guard runs as for every save). */
create function pg_temp.set_profile(handle text, patch jsonb) returns void
language sql as $$
  update public.sites set page = jsonb_set(page, '{profile}', (page -> 'profile') || patch) where profile_id = pg_temp.uid(handle);
$$;

create function pg_temp.set_block(handle text, block_id text, patch jsonb) returns void
language sql as $$
  update public.sites s set page = jsonb_set(s.page, '{blocks}', (
    select jsonb_agg(case when b.block ->> 'id' = block_id then b.block || patch else b.block end order by b.position)
    from jsonb_array_elements(s.page -> 'blocks') with ordinality as b (block, position)))
  where s.profile_id = pg_temp.uid(handle);
$$;

create function pg_temp.add_block(handle text, block jsonb) returns void
language sql as $$
  update public.sites set page = jsonb_set(page, '{blocks}', (page -> 'blocks') || jsonb_build_array(block)) where profile_id = pg_temp.uid(handle);
$$;

create function pg_temp.drop_block(handle text, block_id text) returns void
language sql as $$
  update public.sites s set page = jsonb_set(s.page, '{blocks}', coalesce((
    select jsonb_agg(b.block order by b.position)
    from jsonb_array_elements(s.page -> 'blocks') with ordinality as b (block, position)
    where b.block ->> 'id' is distinct from block_id), '[]'::jsonb))
  where s.profile_id = pg_temp.uid(handle);
$$;

/** The release's page and theme as stored (read as postgres: owners see only their own, the team none). */
create function pg_temp.release(handle text) returns public.site_releases
language sql stable as $$
  select * from public.site_releases where profile_id = pg_temp.uid(handle);
$$;

/**
 * public_page() exactly as 20261201100000_media_kit.sql has it, the body before this migration (case 11): every
 * account without a published copy must get the same answer, byte for byte.
 */
create function pg_temp.previous_public_page(handle text) returns jsonb
language sql stable as $$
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

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Ana switches manual publishing on; Ben keeps it off; Cleo has not finished the welcome flow; Dan published before
-- the team suspended him; Tom owns the team (and has no page). Tom invited Ana, and Ana invited Ben.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('ana'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.com', '{"username":"ana-pub","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('ben'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.com', '{"username":"ben-pub","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('cleo'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cleo@example.com', '{"username":"cleo-pub","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('dan'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dan@example.com', '{"username":"dan-pub","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('tom'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tom@example.com', '{"username":"tom-pub","locale":"de"}', '{}', now(), now(), now());
insert into public.team_members (user_id, role) values (pg_temp.uid('tom'), 'owner');

insert into public.sites (profile_id, onboarded, theme, page) values
  (pg_temp.uid('ana'), true, '{"template":"nocturne"}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Ana Published', 'bio', 'First words',
      'visibility', jsonb_build_object('paused', false), 'mediaKit', jsonb_build_object('on', false, 'email', 'deals@ana.example')),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'shop', 'type', 'link', 'title', 'My shop', 'url', 'https://example.com/shop'),
      jsonb_build_object('id', 'stream', 'type', 'live', 'platform', 'twitch', 'channel', 'ana', 'url', 'https://twitch.tv/ana',
        'isLive', false, 'title', 'Friday stream', 'viewers', 0),
      jsonb_build_object('id', 'tour', 'type', 'link', 'title', 'Tour dates', 'url', 'https://example.com/tour'),
      jsonb_build_object('id', 'about', 'type', 'text', 'text', 'About Ana')
    ))),
  -- Ben's page exercises every branch of public_page: a kit that is on, a block switched off, a scheduled one, a
  -- block that is not an object, and an incomplete legal notice.
  (pg_temp.uid('ben'), true, '{"template":"daylight"}', jsonb_build_object(
    'profile', jsonb_build_object('displayName', 'Ben Off', 'mediaKit', jsonb_build_object('on', true, 'email', 'ben@kit.example')),
    'blocks', jsonb_build_array(
      jsonb_build_object('id', 'one', 'type', 'link', 'title', 'Ein Link', 'url', 'https://example.com/1'),
      jsonb_build_object('id', 'off', 'type', 'link', 'title', 'Aus', 'visible', false),
      jsonb_build_object('id', 'later', 'type', 'text', 'text', 'Später', 'schedule', jsonb_build_object('from', '2099-01-01T00:00:00Z')),
      'not a block',
      jsonb_build_object('id', 'live', 'type', 'live', 'platform', 'twitch', 'isLive', true, 'title', 'Jetzt', 'viewers', 7)
    ))),
  (pg_temp.uid('cleo'), false, '{}', '{"profile":{"displayName":"كليو"},"blocks":[]}'),
  (pg_temp.uid('dan'), true, '{}', '{"profile":{"displayName":"Dan"},"blocks":[{"id":"d1","type":"link","title":"Dan''s link"}]}');
update public.sites set legal = '{"name":"Ben Off"}' where profile_id = pg_temp.uid('ben');
insert into public.site_releases (profile_id, page, theme)
  select profile_id, public.release_copy(page), theme from public.sites where profile_id = pg_temp.uid('dan');
update public.profiles set status = 'suspended' where id = pg_temp.uid('dan');
insert into public.referrals (inviter_id, invitee_id, state) values
  (pg_temp.uid('tom'), pg_temp.uid('ana'), 'qualified'),
  (pg_temp.uid('ana'), pg_temp.uid('ben'), 'qualified');
select set_config('test.code_ana', (select referral_code from public.profiles where id = pg_temp.uid('ana')), true);

-- ── 1. The table: row-level security, no client writes ──────────────────────────────────────
select has_table('public', 'site_releases', 'the published copies have their own table');
select ok((select relrowsecurity from pg_class where oid = 'public.site_releases'::regclass), 'with row-level security');
select col_is_pk('public', 'site_releases', 'profile_id', 'one per account');
select fk_ok('public', 'site_releases', 'profile_id', 'public', 'sites', 'profile_id', 'and each belongs to a page (one to one)');
select ok(not has_table_privilege('anon', 'public.site_releases', 'select'), 'visitors cannot read a published copy');
select ok(not has_table_privilege('anon', 'public.site_releases', 'insert'), 'or write one');
select ok(has_table_privilege('authenticated', 'public.site_releases', 'select'), 'accounts may read (their own, below)');
select ok(not has_table_privilege('authenticated', 'public.site_releases', 'insert'), 'but not insert');
select ok(not has_table_privilege('authenticated', 'public.site_releases', 'update'), 'update');
select ok(not has_table_privilege('authenticated', 'public.site_releases', 'delete'), 'or delete');

select pg_temp.act_as('ana');
set local role authenticated;
select throws_ok($$ insert into public.site_releases (profile_id, page, theme) values ('a6000000-0000-4000-8000-000000000001', '{}', '{}') $$,
  '42501', null, 'an owner cannot write her own published copy around the functions');
select throws_ok($$ update public.site_releases set page = '{}' $$, '42501', null, 'nor change it');
select throws_ok($$ delete from public.site_releases $$, '42501', null, 'nor delete it');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select count(*) from public.site_releases $$, '42501', null, 'a visitor cannot select from the table at all');
reset role;

-- ── 2. Who may call what ────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.start_manual_publishing()', 'execute'), 'visitors cannot switch publishing on');
select ok(not has_function_privilege('anon', 'public.publish_my_page(timestamptz)', 'execute'), 'publish');
select ok(not has_function_privilege('anon', 'public.stop_manual_publishing(timestamptz)', 'execute'), 'or switch it off');
select ok(not has_function_privilege('anon', 'public.shown_page(jsonb, jsonb)', 'execute'), 'nor call shown_page');
select ok(not has_function_privilege('anon', 'public.release_copy(jsonb)', 'execute'), 'or release_copy');
select ok(has_function_privilege('authenticated', 'public.start_manual_publishing()', 'execute'), 'accounts may switch publishing on');
select ok(has_function_privilege('authenticated', 'public.publish_my_page(timestamptz)', 'execute'), 'publish');
select ok(has_function_privilege('authenticated', 'public.stop_manual_publishing(timestamptz)', 'execute'), 'and switch it off');
select ok(not has_function_privilege('authenticated', 'public.shown_page(jsonb, jsonb)', 'execute'), 'the two helpers are internal');
select ok(not has_function_privilege('authenticated', 'public.release_copy(jsonb)', 'execute'), 'both of them');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname in ('start_manual_publishing', 'publish_my_page', 'stop_manual_publishing')
     and p.prosecdef and p.proconfig = array['search_path=""']),
  array['publish_my_page', 'start_manual_publishing', 'stop_manual_publishing'],
  'the owner functions are security definer with an empty search path');
select ok(has_function_privilege('anon', 'public.public_page(text)', 'execute'), 'the replaced functions keep their grants: public_page');
select ok(has_function_privilege('anon', 'public.referral_inviter(text)', 'execute'), 'referral_inviter');
select ok(not has_function_privilege('anon', 'public.my_referrals()', 'execute'), 'my_referrals (not for visitors)');
select ok(has_function_privilege('authenticated', 'public.my_referrals()', 'execute'), 'but for accounts');
select ok(has_function_privilege('authenticated', 'public.admin_moderation_target(uuid)', 'execute'), 'admin_moderation_target');
select ok(has_function_privilege('authenticated', 'public.admin_moderate(uuid, text, text, text, text, uuid)', 'execute'), 'admin_moderate');

-- ── 3. Switching it on ──────────────────────────────────────────────────────────────────────
select is(public.public_page('ana-pub')::text, pg_temp.previous_public_page('ana-pub')::text, 'before, Ana''s page is served as always');

select pg_temp.act_as('ana');
set local role authenticated;
select set_config('test.started', public.start_manual_publishing() ->> 'publishedAt', true);
reset role;
select is((pg_temp.release('ana')).page, public.release_copy((select page from public.sites where profile_id = pg_temp.uid('ana'))),
  'switching on copies the working page without its live settings');
select is((pg_temp.release('ana')).theme, '{"template": "nocturne"}'::jsonb, 'and its theme');
select ok(not ((pg_temp.release('ana')).page -> 'profile') ?| array['visibility', 'mediaKit'], 'the copy holds no visibility or media kit');
select is(current_setting('test.started')::timestamptz, (pg_temp.release('ana')).published_at, 'the answer is the time of the copy');

-- A second call keeps the copy and its time, even after the working page changed.
update public.site_releases set published_at = '2026-11-30 09:00:00+00' where profile_id = pg_temp.uid('ana');
select pg_temp.set_profile('ana', '{"bio": "Second words"}');
select pg_temp.act_as('ana');
set local role authenticated;
select is((public.start_manual_publishing() ->> 'publishedAt')::timestamptz, '2026-11-30 09:00:00+00'::timestamptz,
  'switching on again changes nothing and answers the same time');
reset role;
select is((pg_temp.release('ana')).page #>> '{profile,bio}', 'First words', 'the copy is still the first one');

select pg_temp.act_as('cleo');
set local role authenticated;
select throws_ok($$ select public.start_manual_publishing() $$, 'P0001', 'linkyo:notReady', 'a page before the welcome flow cannot be switched');
select pg_temp.act_as('dan');
select throws_ok($$ select public.start_manual_publishing() $$, '42501', 'linkyo:forbidden', 'a suspended account cannot switch');
select throws_ok($$ select public.publish_my_page(now()) $$, '42501', 'linkyo:forbidden', 'or publish');
select throws_ok($$ select public.stop_manual_publishing(now()) $$, '42501', 'linkyo:forbidden', 'or switch off');
select pg_temp.act_as('tom');
select throws_ok($$ select public.start_manual_publishing() $$, 'P0001', 'linkyo:notFound', 'an account without a page has nothing to switch');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.start_manual_publishing() $$, '42501', null, 'and a visitor cannot call it');
reset role;

-- Case 1, continued: each owner reads only her own copy (Dan's exists too).
select pg_temp.act_as('ana');
set local role authenticated;
select is((select array_agg(profile_id) from public.site_releases), array[pg_temp.uid('ana')], 'Ana reads her own published copy, no one else''s');
select pg_temp.act_as('ben');
select is((select count(*)::int from public.site_releases), 0, 'Ben, who has none, reads none of the others');
reset role;

-- ── 4. Visitors keep the published copy ─────────────────────────────────────────────────────
select pg_temp.act_as('ana');
set local role authenticated;
update public.sites set
  page = jsonb_set(jsonb_set(page, '{blocks}', (page -> 'blocks') || '[{"id":"merch","type":"link","title":"Merch","url":"https://example.com/merch"}]'),
    '{profile,displayName}', '"Ana Working"'),
  theme = '{"template":"daylight"}';
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.shown('ana-pub'), array['shop', 'stream', 'tour', 'about'], 'a block added to the working page waits for a publish');
select is(public.public_page('ana-pub') -> 'theme', '{"template": "nocturne"}'::jsonb, 'so does a new theme');
select is(public.public_page('ana-pub') #>> '{page,profile,displayName}', 'Ana Published', 'and a new name');
select is((public.public_page('ana-pub') ->> 'updatedAt')::timestamptz, '2026-11-30 09:00:00+00'::timestamptz,
  'updatedAt is the time of the publish');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.public_page('ana-pub')) k),
  array['legal', 'page', 'theme', 'updatedAt'], 'the answer keeps its four keys');
reset role;

-- ── 5. Live settings and status come from the working page at once ──────────────────────────
select pg_temp.set_profile('ana', '{"visibility": {"paused": true}}');
select is(public.public_page('ana-pub') #> '{page,profile,visibility,paused}', 'true'::jsonb, 'pausing the page applies at once');
-- The QR code on computers (ADR 0101) is a live setting too: the published copy has none (release_copy leaves the
-- visibility out), and switching it off in the working copy reaches visitors without a publish.
select pg_temp.set_profile('ana', '{"visibility": {"desktopQr": false}}');
select ok(not coalesce((pg_temp.release('ana')).page #> '{profile,visibility}', '{}'::jsonb) ? 'desktopQr', 'the published copy holds no QR switch');
select is(public.public_page('ana-pub') #> '{page,profile,visibility,desktopQr}', 'false'::jsonb, 'switching the QR code on computers off applies at once');
select is(public.public_page('ana-pub') #>> '{page,profile,displayName}', 'Ana Published', 'while the page itself is still the published copy');
select pg_temp.set_profile('ana', '{"visibility": {}}');
select ok(not coalesce(public.public_page('ana-pub') #> '{page,profile,visibility}', '{}'::jsonb) ? 'desktopQr', 'and switched on again it is gone at once');
select pg_temp.set_profile('ana', '{"visibility": {"paused": false}, "mediaKit": {"on": true, "email": "deals@ana.example"}}');
select is(public.public_page('ana-pub') #>> '{page,profile,mediaKit,email}', 'deals@ana.example', 'so does switching the media kit on');
select pg_temp.set_block('ana', 'stream', '{"isLive": true, "viewers": 321, "title": "A new title"}');
select is(pg_temp.shown_block('ana-pub', 'stream') -> 'isLive', 'true'::jsonb, 'a live block''s "live now" applies at once');
select is(pg_temp.shown_block('ana-pub', 'stream') -> 'viewers', '321'::jsonb, 'and its viewers');
select is(pg_temp.shown_block('ana-pub', 'stream') ->> 'title', 'Friday stream', 'but its title waits for a publish');
select pg_temp.add_block('ana', '{"id":"second","type":"live","platform":"twitch","isLive":true,"title":"Second"}');
select ok(not 'second' = any (pg_temp.shown('ana-pub')), 'a live block only the working page has is not shown');
select pg_temp.drop_block('ana', 'second');

-- ── 6. Publishing ───────────────────────────────────────────────────────────────────────────
-- The row's physical address (ctid) changes with every update, even inside this one transaction.
select set_config('test.version', (select ctid::text || '/' || updated_at::text from public.sites where profile_id = pg_temp.uid('ana')), true);
select set_config('test.versions', (select count(*)::text from public.site_versions where profile_id = pg_temp.uid('ana')), true);
select pg_temp.act_as('ana');
set local role authenticated;
select throws_ok($$ select public.publish_my_page('2020-01-01 00:00:00+00') $$, 'P0001', 'linkyo:stale', 'a version the row moved on from is refused');
select throws_ok($$ select public.publish_my_page(null) $$, 'P0001', 'linkyo:stale', 'and so is none');
select is((public.publish_my_page((select updated_at from public.sites)) ->> 'publishedAt')::timestamptz, now(),
  'the version Ana saved last is published, now');
reset role;
select is(pg_temp.shown('ana-pub'), array['shop', 'stream', 'tour', 'about', 'merch'], 'visitors get the new blocks');
select is(public.public_page('ana-pub') -> 'theme', '{"template": "daylight"}'::jsonb, 'the new theme');
select is(public.public_page('ana-pub') #>> '{page,profile,displayName}', 'Ana Working', 'and the new name');
select is(pg_temp.shown_block('ana-pub', 'stream') ->> 'title', 'A new title', 'and the live block''s new title');
select ok(not ((pg_temp.release('ana')).page -> 'profile') ?| array['visibility', 'mediaKit'], 'the copy still holds no live settings');
select is((select ctid::text || '/' || updated_at::text from public.sites where profile_id = pg_temp.uid('ana')), current_setting('test.version'),
  'publishing leaves the working row untouched (updated_at, the save guard, does not move)');
select is((select count(*)::text from public.site_versions where profile_id = pg_temp.uid('ana')), current_setting('test.versions'),
  'and writes no history');
select pg_temp.act_as('cleo');
set local role authenticated;
select throws_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'P0001', 'linkyo:notManual',
  'without a published copy there is nothing to publish');
reset role;

-- ── 7. The address and the badge are always the account's ───────────────────────────────────
select pg_temp.act_as('ana');
set local role authenticated;
select is(public.change_username('ana-moved'), 'ok', 'Ana changes her address');
reset role;
select pg_temp.act_as('tom');
set local role authenticated;
select lives_ok($$ select public.admin_set_verified('a6000000-0000-4000-8000-000000000001', true) $$, 'the team verifies her');
reset role;
select is((pg_temp.release('ana')).page #>> '{profile,username}', 'ana-pub', 'the published copy still holds the old address');
select is((pg_temp.release('ana')).page #> '{profile,verified}', 'false'::jsonb, 'and no badge');
select is(public.public_page('ana-pub'), null, 'the old address serves nothing');
select is(public.public_page('ana-moved') #>> '{page,profile,username}', 'ana-moved', 'visitors get the new address');
select is(public.public_page('ana-moved') #> '{page,profile,verified}', 'true'::jsonb, 'and the badge, without a publish');
select is(
  (select public.shown_page(s.page, r.page) -> 'profile' -> 'username' from public.sites s join public.site_releases r using (profile_id)
   where s.profile_id = pg_temp.uid('ana')),
  '"ana-moved"'::jsonb, 'shown_page alone takes the address from the working page');
select is(
  (select public.shown_page(s.page, r.page) #> '{profile,verified}' from public.sites s join public.site_releases r using (profile_id)
   where s.profile_id = pg_temp.uid('ana')),
  'true'::jsonb, 'and the badge');
select pg_temp.act_as('ana');
set local role authenticated;
select is(public.change_username('ana-pub'), 'ok', 'Ana takes her first address back');
reset role;
select is(public.public_page('ana-pub') #>> '{page,profile,username}', 'ana-pub', 'and visitors get it at once');

-- ── 8. Moderation sees what visitors see ────────────────────────────────────────────────────
-- Ana's working page drops the tour (still published), switches the about text off (hidden at once) and renames the
-- shop (not published yet); "news" exists only in the working page.
select pg_temp.drop_block('ana', 'tour');
select pg_temp.set_block('ana', 'about', '{"visible": false}');
select pg_temp.set_block('ana', 'shop', '{"title": "My new shop"}');
select pg_temp.add_block('ana', '{"id":"news","type":"link","title":"News","url":"https://example.com/news"}');
select ok('tour' = any (pg_temp.shown('ana-pub')), 'a block removed from the working page stays published until the next publish');
select ok(not 'about' = any (pg_temp.shown('ana-pub')), 'a block switched off is hidden at once');

select pg_temp.act_as('tom');
set local role authenticated;
select set_config('test.target', public.admin_moderation_target(pg_temp.uid('ana'))::text, true);
select is(
  (select array_agg(b ->> 'id' order by n) from jsonb_array_elements(current_setting('test.target')::jsonb -> 'blocks') with ordinality x (b, n)),
  array['shop', 'stream', 'tour', 'about', 'merch', 'news', 'profile.mediaKit'],
  'the team sees the published blocks first, then the working-only ones, then the kit');
select is(
  (select array_agg(b ->> 'id' order by b ->> 'id') from jsonb_array_elements(current_setting('test.target')::jsonb -> 'blocks') b
   where (b -> 'unpublished') = 'true'::jsonb),
  array['news'], 'the working-only block is marked as not published');
select is(
  (select count(*)::int from jsonb_array_elements(current_setting('test.target')::jsonb -> 'blocks') b where b ? 'unpublished'),
  1, 'and only it carries the mark');
select is(
  (select b ->> 'label' from jsonb_array_elements(current_setting('test.target')::jsonb -> 'blocks') b where b ->> 'id' = 'shop'),
  'My shop', 'a published block is listed as visitors see it');
select is(
  (select (b ->> 'visible')::boolean from jsonb_array_elements(current_setting('test.target')::jsonb -> 'blocks') b where b ->> 'id' = 'about'),
  false, 'a block the working page switched off is listed as off');

select is(public.admin_moderate(pg_temp.uid('ana'), 'hide_block', 'The tour page sells tickets that do not exist.', 'terms', 'tour') ->> 'blockLabel',
  'Tour dates', 'a block only the published copy has can be hidden');
select is(public.admin_moderate(pg_temp.uid('ana'), 'hide_block', 'The shop sells goods that are not allowed here.', 'illegal', 'shop') ->> 'blockLabel',
  'My shop', 'a block is named as visitors see it');
select is(public.admin_moderate(pg_temp.uid('ana'), 'hide_block', 'The news link leads to a phishing page.', 'illegal', 'news') ->> 'blockLabel',
  'News', 'and a block only the working page has can be hidden too');
select ok(
  (select bool_and((b ->> 'hidden')::boolean) from jsonb_array_elements(public.admin_moderation_target(pg_temp.uid('ana')) -> 'blocks') b
   where b ->> 'id' in ('tour', 'shop', 'news')),
  'the team''s view shows all three hidden');
select ok(not exists (
    select 1 from jsonb_array_elements(public.admin_moderation_target(pg_temp.uid('ben')) -> 'blocks') b where b ? 'unpublished'),
  'an account without a published copy has no mark anywhere');
select is(
  (select array_agg(b ->> 'id' order by n) from jsonb_array_elements(public.admin_moderation_target(pg_temp.uid('ben')) -> 'blocks') with ordinality x (b, n)),
  array['one', 'off', 'later', 'live', 'profile.mediaKit'], 'and its list is as before');
reset role;
select is(pg_temp.shown('ana-pub'), array['stream', 'merch'], 'visitors no longer see the hidden blocks');

-- ── 9. The inviter's name is the published one ──────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.referral_inviter(current_setting('test.code_ana')), '{"name": "Ana Working"}'::jsonb,
  'the sign-up page names the inviter as published');
reset role;
select pg_temp.set_profile('ana', '{"displayName": "Ana Unpublished"}');
set local role anon;
select is(public.referral_inviter(current_setting('test.code_ana')), '{"name": "Ana Working"}'::jsonb,
  'not as the working page names her');
reset role;
select pg_temp.act_as('ben');
set local role authenticated;
select is(public.my_referrals() #>> '{invitedBy,name}', 'Ana Working', 'the person she invited sees the published name');
select pg_temp.act_as('tom');
select is(public.my_referrals() #>> '{invited,0,name}', 'Ana Working', 'and so does the person who invited her');
select pg_temp.act_as('ana');
select is(public.my_referrals() #>> '{invited,0,name}', 'Ben Off', 'a page without a published copy is named as saved');
reset role;

-- ── 10. Switching it off ────────────────────────────────────────────────────────────────────
select pg_temp.act_as('ana');
set local role authenticated;
select throws_ok($$ select public.stop_manual_publishing('2020-01-01 00:00:00+00') $$, 'P0001', 'linkyo:stale', 'switching off needs the version Ana saw');
select is(public.stop_manual_publishing((select updated_at from public.sites)), '{"stopped": true}'::jsonb, 'with it, publishing is off');
reset role;
select is((select count(*)::int from public.site_releases where profile_id = pg_temp.uid('ana')), 0, 'the published copy is gone');
select is(public.public_page('ana-pub')::text, pg_temp.previous_public_page('ana-pub')::text, 'and visitors get the working page as before');
select is(public.public_page('ana-pub') #>> '{page,profile,displayName}', 'Ana Unpublished', 'with its name');
select pg_temp.act_as('ana');
set local role authenticated;
select throws_ok($$ select public.stop_manual_publishing((select updated_at from public.sites)) $$, 'P0001', 'linkyo:notManual', 'switching off twice is refused');
select throws_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'P0001', 'linkyo:notManual', 'and so is publishing');
reset role;

-- ── 11. Everyone without a published copy gets the same answer as before, byte for byte ─────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('test.ben', public.public_page('ben-pub')::text, true);
reset role;
select is(current_setting('test.ben'), pg_temp.previous_public_page('ben-pub')::text, 'Ben''s page is byte-identical to the previous body''s');
select is(current_setting('test.ben')::jsonb #>> '{page,profile,mediaKit,email}', 'ben@kit.example', 'kit included');
select is((select array_agg(b ->> 'id') from jsonb_array_elements(current_setting('test.ben')::jsonb #> '{page,blocks}') b),
  array['one', 'live'], 'and the same blocks');
select is(
  (select count(*)::int from public.profiles p
   where not exists (select 1 from public.site_releases r where r.profile_id = p.id)
     and public.public_page(p.username::text)::text is distinct from pg_temp.previous_public_page(p.username::text)::text),
  0, 'and so is every other account''s without a published copy');

-- ── 12. The team's decisions apply whatever is published ────────────────────────────────────
select pg_temp.act_as('ana');
set local role authenticated;
select lives_ok($$ select public.start_manual_publishing() $$, 'Ana switches publishing on again');
reset role;
select pg_temp.act_as('tom');
set local role authenticated;
select set_config('test.unpublish', public.admin_moderate(pg_temp.uid('ana'), 'unpublish', 'The page impersonates another artist.', 'terms') ->> 'decision', true);
reset role;
select is(public.public_page('ana-pub'), null, 'a page the team took offline is offline, published copy or not');
select pg_temp.act_as('tom');
set local role authenticated;
select lives_ok(format($$ select public.admin_lift_moderation(%L, 'The artist proved who she is.') $$, current_setting('test.unpublish')),
  'the team lifts it');
reset role;
select is(pg_temp.shown('ana-pub'), array['stream', 'merch'], 'and visitors get the published copy again, with the team''s hides and Ana''s own');

-- ── 14. Size and shape ──────────────────────────────────────────────────────────────────────
select throws_ok(format($$ insert into public.site_releases (profile_id, page, theme) values (%L, jsonb_build_object('blob', repeat('x', 1100000)), '{}') $$, pg_temp.uid('ben')),
  '23514', null, 'a published copy over 1 MB is refused');
select throws_ok(format($$ insert into public.site_releases (profile_id, page, theme) values (%L, '[]', '{}') $$, pg_temp.uid('ben')),
  '23514', null, 'and so is one that is not an object');
select throws_ok($$ insert into public.site_releases (profile_id, page, theme) values ('a6000000-0000-4000-8000-0000000000ff', '{}', '{}') $$,
  '23503', null, 'and one without a page');

-- ── 15. Hide wins ───────────────────────────────────────────────────────────────────────────
select ok('merch' = any (pg_temp.shown('ana-pub')), 'the published merch block is visible');
select pg_temp.set_block('ana', 'merch', '{"visible": false}');
select ok(not 'merch' = any (pg_temp.shown('ana-pub')), 'switching it off in the working page hides it at once');
select is((select b -> 'visible' from jsonb_array_elements((pg_temp.release('ana')).page -> 'blocks') b where b ->> 'id' = 'merch'), null,
  'without a publish');
select pg_temp.set_block('ana', 'merch', '{"visible": true}');
select ok('merch' = any (pg_temp.shown('ana-pub')), 'switching it on again shows it again (the published copy never hid it)');
select pg_temp.set_block('ana', 'merch', '{"visible": false}');
select pg_temp.act_as('ana');
set local role authenticated;
select lives_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'Ana publishes with merch switched off');
reset role;
select pg_temp.set_block('ana', 'merch', '{"visible": true}');
select ok(not 'merch' = any (pg_temp.shown('ana-pub')), 'switching it on in the working page waits for the next publish');
select pg_temp.act_as('ana');
set local role authenticated;
select lives_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'Ana publishes');
reset role;
select ok('merch' = any (pg_temp.shown('ana-pub')), 'and now visitors see it');

-- ── 16. shown_page never raises on stored garbage ───────────────────────────────────────────
select is(public.shown_page('{"blocks": 5}', null), '{"blocks": 5}'::jsonb, 'without a release it answers the working page as it is');
select is(public.shown_page(
    '{"blocks": [5, "x", null, {"type": "link"}, {"id": "", "visible": false}, {"id": "b", "type": "text"}]}',
    '{"blocks": [7, {"id": "a", "type": "link"}, {"type": "text", "visible": true}, {"id": "", "type": "link"}, "s", {"id": "b", "type": "text"}]}'
  ) -> 'blocks',
  '[7, {"id": "a", "type": "link"}, {"type": "text", "visible": true}, {"id": "", "type": "link"}, "s", {"id": "b", "type": "text"}]'::jsonb,
  'blocks that are not objects or have no id keep the release''s blocks as they are');
select is(public.shown_page('{"blocks": [{"id": "", "visible": false}]}', '{"blocks": [{"id": "", "type": "link"}]}') -> 'blocks',
  '[{"id": "", "type": "link"}]'::jsonb, 'an empty id matches nothing (no hide)');
select is(public.shown_page('{"profile": "x", "blocks": {"id": "a", "visible": false}}', '{"blocks": [{"id": "a"}]}'),
  '{"profile": {}, "blocks": [{"id": "a"}]}'::jsonb, 'a working page whose profile and blocks are not what they should be takes nothing');
select is(public.shown_page('{"profile": {"username": "ana", "displayName": "Working"}}', '{"profile": "x", "blocks": "y"}'),
  '{"profile": {"username": "ana"}, "blocks": []}'::jsonb, 'a release without a profile or a block list still gets the server keys');
select is(public.shown_page('{"blocks": [{"id": "a", "visible": false}, {"id": "a"}]}', '{"blocks": [{"id": "a"}]}') -> 'blocks',
  '[{"id": "a", "visible": false}]'::jsonb, 'the first working block with an id decides');
select is(public.shown_page('{"blocks": [{"id": "a"}, {"id": "a", "visible": false}]}', '{"blocks": [{"id": "a"}]}') -> 'blocks',
  '[{"id": "a"}]'::jsonb, 'the later ones do not');
select is(public.shown_page(
    '{"blocks": [{"id": "l", "type": "text", "isLive": true, "viewers": 9}]}',
    '{"blocks": [{"id": "l", "type": "live", "isLive": false, "viewers": 1}]}') -> 'blocks',
  '[{"id": "l", "type": "live", "isLive": false, "viewers": 1}]'::jsonb, 'live status comes only from a live block');
select is(public.shown_page('{"blocks": [{"id": "l", "type": "live"}]}', '{"blocks": [{"id": "l", "type": "live", "isLive": true, "viewers": 1}]}') -> 'blocks',
  '[{"id": "l", "type": "live"}]'::jsonb, 'and a status the working block no longer has is gone');
select is(public.shown_page(null, '{"profile": {"displayName": "R"}, "blocks": [{"id": "a"}]}'),
  '{"profile": {"displayName": "R"}, "blocks": [{"id": "a"}]}'::jsonb, 'a missing working page takes nothing');
select is(public.release_copy('{"profile": "x"}'), '{"profile": "x"}'::jsonb, 'release_copy leaves a profile that is not an object');
select is(public.release_copy('{"blocks": []}'), '{"blocks": []}'::jsonb, 'and a page without one');

-- ── 17. The daily refresh reads the published copy (drafts × past-events) ──────────────────
-- A run at 2026-12-07 00:00 UTC looks at the 26 hours before it, in which a show of 5 December ends (2026-12-06 12:00
-- UTC). Pia published her tour with that show and then deleted the tour from her working page: visitors still see it
-- until she publishes, so her cached page is due. Rex added the same show to his working page and has not published
-- it: visitors never saw it, so his page is not due. Sol has manual publishing off: her working page is public, as
-- before this migration. pages_due_refresh() is past-events' (20261203100000_past_events.sql), replaced here.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  ('a6000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia@example.com', '{"username":"pia-pub","locale":"de"}', '{}', now(), now(), now()),
  ('a6000000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rex@example.com', '{"username":"rex-pub","locale":"en"}', '{}', now(), now(), now()),
  ('a6000000-0000-4000-8000-000000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sol@example.com', '{"username":"sol-pub","locale":"ar"}', '{}', now(), now(), now());
insert into public.sites (profile_id, onboarded, theme, page) values
  ('a6000000-0000-4000-8000-000000000006', true, '{}', '{"profile":{"displayName":"Pia"},"blocks":[
    {"id":"tour","type":"events","items":[{"date":"2026-12-05","city":"Berlin"},{"date":"2027-03-10","city":"Wien"}]},
    {"id":"shop","type":"link","title":"Shop","url":"https://example.com/shop"}]}'),
  ('a6000000-0000-4000-8000-000000000007', true, '{}', '{"profile":{"displayName":"Rex"},"blocks":[
    {"id":"shop","type":"link","title":"Shop","url":"https://example.com/shop"}]}'),
  ('a6000000-0000-4000-8000-000000000008', true, '{}', '{"profile":{"displayName":"سول"},"blocks":[
    {"id":"tour","type":"events","items":[{"date":"2026-12-05","city":"Dubai"}]}]}');

select set_config('request.jwt.claims', '{"sub":"a6000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.start_manual_publishing() $$, 'Pia switches manual publishing on with her tour published');
reset role;
update public.sites set page = jsonb_set(page, '{blocks}', '[{"id":"shop","type":"link","title":"Shop","url":"https://example.com/shop"}]')
  where profile_id = 'a6000000-0000-4000-8000-000000000006';
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.start_manual_publishing() $$, 'Rex switches it on without a tour');
reset role;
update public.sites set page = jsonb_set(page, '{blocks}', (page -> 'blocks')
    || '[{"id":"tour","type":"events","items":[{"date":"2026-12-05","city":"London"}]}]'::jsonb)
  where profile_id = 'a6000000-0000-4000-8000-000000000007';

select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00') where username in ('pia-pub', 'rex-pub', 'sol-pub')),
  array['pia-pub', 'sol-pub'],
  'the daily refresh lists the pages whose published show ended, and the working page of an account without a release');
select ok('tour' = any (pg_temp.shown('pia-pub')), 'Pia''s visitors still get the tour her working page no longer has');
select ok(not 'tour' = any (pg_temp.shown('rex-pub')), 'Rex''s visitors never got his unpublished tour');
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'Pia publishes her page without the tour');
reset role;
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.publish_my_page((select updated_at from public.sites)) $$, 'Rex publishes his tour');
reset role;
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00') where username in ('pia-pub', 'rex-pub', 'sol-pub')),
  array['rex-pub', 'sol-pub'], 'after both publish, the list follows the published copies');
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.stop_manual_publishing((select updated_at from public.sites)) $$, 'Rex switches manual publishing off');
reset role;
select is(array(select username from public.pages_due_refresh('2026-12-05 22:00+00', '2026-12-07 00:00+00') where username in ('pia-pub', 'rex-pub', 'sol-pub')),
  array['rex-pub', 'sol-pub'], 'and without a release his working page counts, as before');
select is((select prosecdef from pg_proc where oid = 'public.pages_due_refresh(timestamptz, timestamptz, text)'::regprocedure), true,
  'pages_due_refresh still runs as its owner (it reads site_releases, which no client may read for others)');
select ok(not has_function_privilege('authenticated', 'public.pages_due_refresh(timestamptz, timestamptz, text)', 'execute')
    and has_function_privilege('service_role', 'public.pages_due_refresh(timestamptz, timestamptz, text)', 'execute'),
  'and only our server may call it');

-- ── 13. Deleting the account deletes its published copy (last: Ana is gone afterwards) ──────
delete from auth.users where id = pg_temp.uid('ana');
select is((select count(*)::int from public.site_releases where profile_id = pg_temp.uid('ana')), 0, 'the published copy goes with the account');
select is((select count(*)::int from public.site_releases where profile_id = pg_temp.uid('dan')), 1, 'and only hers');

select * from finish();
rollback;
