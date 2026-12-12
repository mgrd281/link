-- Page versions (20261119100000_core.sql's history, 20261212100000_version_history.sql, ADR 0120): the trigger keeps
-- the page as it was before a change (one version per ten minutes, the newest 30, dated by when that state was saved),
-- owners read only their own, nobody writes the table but the trigger and keep_my_page_version(), and the history
-- goes with the account.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'vera' then 'a7000000-0000-4000-8000-000000000001'
    when 'wim' then 'a7000000-0000-4000-8000-000000000002'
    when 'xia' then 'a7000000-0000-4000-8000-000000000003'
    when 'yan' then 'a7000000-0000-4000-8000-000000000004'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** How many versions an account has (read as postgres). */
create function pg_temp.versions(handle text) returns int
language sql stable as $$
  select count(*)::int from public.site_versions where profile_id = pg_temp.uid(handle);
$$;

/** An account's newest version (read as postgres). */
create function pg_temp.newest(handle text) returns public.site_versions
language sql stable as $$
  select * from public.site_versions where profile_id = pg_temp.uid(handle) order by created_at desc, id desc limit 1;
$$;

/** The ten minutes have passed: every version of the account counts as kept eleven minutes ago. */
create function pg_temp.later(handle text) returns void
language sql as $$
  update public.site_versions set created_at = created_at - interval '11 minutes' where profile_id = pg_temp.uid(handle);
$$;

/** A new display name, as the editor's autosave writes it. */
create function pg_temp.rename(handle text, name text) returns void
language sql as $$
  update public.sites set page = jsonb_set(page, '{profile,displayName}', to_jsonb(name)) where profile_id = pg_temp.uid(handle);
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Vera edits her page; Wim is another creator; Xia was suspended by the team; Yan has no page yet.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('vera'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vera@example.com', '{"username":"vera-v","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('wim'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wim@example.com', '{"username":"wim-v","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('xia'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'xia@example.com', '{"username":"xia-v","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('yan'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'yan@example.com', '{"username":"yan-v","locale":"de"}', '{}', now(), now(), now());
insert into public.sites (profile_id, onboarded, theme, page, legal) values
  (pg_temp.uid('vera'), true, '{"template":"nocturne"}', '{"profile":{"displayName":"Vera 1"},"blocks":[{"id":"a","type":"link","title":"A"}]}',
    '{"name":"Vera V","address":"Weg 1, Berlin","email":"vera@example.com","phone":""}'),
  (pg_temp.uid('wim'), true, '{"template":"daylight"}', '{"profile":{"displayName":"Wim 1"},"blocks":[]}', '{}'),
  (pg_temp.uid('xia'), true, '{}', '{"profile":{"displayName":"Xia"},"blocks":[]}', '{}');
update public.profiles set status = 'suspended' where id = pg_temp.uid('xia');
-- The row as it was saved before the first change: its updated_at is what a kept version is dated by.
update public.sites set updated_at = now() - interval '2 days' where profile_id = pg_temp.uid('vera');
select set_config('test.saved', (select updated_at::text from public.sites where profile_id = pg_temp.uid('vera')), true);

-- ── 1. The table: row-level security, no client writes ──────────────────────────────────────
select has_column('public', 'site_versions', 'saved_at', 'a version knows when its state was saved');
select col_is_null('public', 'site_versions', 'saved_at', 'empty for versions kept before it existed');
select ok((select relrowsecurity from pg_class where oid = 'public.site_versions'::regclass), 'the history has row-level security');
select ok(not has_table_privilege('anon', 'public.site_versions', 'select'), 'visitors cannot read a history');
select ok(has_table_privilege('authenticated', 'public.site_versions', 'select'), 'accounts may read (their own, below)');
select ok(not has_table_privilege('authenticated', 'public.site_versions', 'insert'), 'but not insert');
select ok(not has_table_privilege('authenticated', 'public.site_versions', 'update'), 'update');
select ok(not has_table_privilege('authenticated', 'public.site_versions', 'delete'), 'or delete');
select ok(not has_function_privilege('anon', 'public.keep_my_page_version()', 'execute'), 'visitors cannot keep a version');
select ok(has_function_privilege('authenticated', 'public.keep_my_page_version()', 'execute'), 'accounts may keep their own');

-- ── 2. The trigger keeps the page as it was, dated by when it was saved ─────────────────────
select pg_temp.rename('vera', 'Vera 2');
select is(pg_temp.versions('vera'), 1, 'a change of the page keeps one version');
select is((pg_temp.newest('vera')).snapshot #>> '{page,profile,displayName}', 'Vera 1', 'the page as it was before the change');
select is((pg_temp.newest('vera')).snapshot -> 'theme', '{"template":"nocturne"}'::jsonb, 'with its look');
select is((pg_temp.newest('vera')).snapshot #>> '{legal,name}', 'Vera V', 'and its legal notice');
select is((pg_temp.newest('vera')).saved_at::text, current_setting('test.saved'), 'dated by when that state was saved, not by the change');
select pg_temp.rename('vera', 'Vera 3');
select is(pg_temp.versions('vera'), 1, 'another change within ten minutes keeps nothing more');
select pg_temp.later('vera');
update public.sites set legal = '{"name":"Vera W","address":"Weg 2, Berlin","email":"vera@example.com","phone":""}' where profile_id = pg_temp.uid('vera');
select is(pg_temp.versions('vera'), 1, 'a change of the legal notice alone keeps nothing');
update public.sites set theme = '{"template":"daylight"}' where profile_id = pg_temp.uid('vera');
select is(pg_temp.versions('vera'), 2, 'a change of the look does, once the ten minutes have passed');
select is((pg_temp.newest('vera')).snapshot #>> '{page,profile,displayName}', 'Vera 3', 'the page as it was then');
select is((pg_temp.newest('vera')).snapshot #>> '{legal,name}', 'Vera W', 'with the legal notice it had then');

-- ── 3. Owners read their own history only ───────────────────────────────────────────────────
select pg_temp.rename('wim', 'Wim 2');
select pg_temp.act_as('vera');
set local role authenticated;
select is((select count(*)::int from public.site_versions), 2, 'Vera reads her two versions');
select is((select count(*)::int from public.site_versions where profile_id = 'a7000000-0000-4000-8000-000000000002'), 0, 'and none of Wim''s');
select throws_ok($$ insert into public.site_versions (profile_id, snapshot) values ('a7000000-0000-4000-8000-000000000001', '{}') $$,
  '42501', null, 'she cannot write a version around the trigger');
select throws_ok($$ update public.site_versions set snapshot = '{}' $$, '42501', null, 'nor change one');
select throws_ok($$ delete from public.site_versions $$, '42501', null, 'nor delete one');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select count(*) from public.site_versions $$, '42501', null, 'a visitor cannot select from the table at all');
select throws_ok($$ select public.keep_my_page_version() $$, '42501', null, 'or keep a version');
reset role;

-- ── 4. Before a restore: the page as it is now ──────────────────────────────────────────────
-- Vera changed her page a minute ago (within the ten minutes): the trigger kept nothing of it.
select pg_temp.rename('vera', 'Vera 4');
select is(pg_temp.versions('vera'), 2, 'the trigger kept nothing within the ten minutes');
select set_config('test.row', (select ctid::text || '/' || updated_at::text from public.sites where profile_id = pg_temp.uid('vera')), true);
select pg_temp.act_as('vera');
set local role authenticated;
select is(public.keep_my_page_version(), (select updated_at from public.sites), 'keeping answers when the kept state was saved');
reset role;
select is(pg_temp.versions('vera'), 3, 'the page as it is now is kept, whatever the ten minutes say');
select is((pg_temp.newest('vera')).snapshot #>> '{page,profile,displayName}', 'Vera 4', 'as the newest version');
select is((pg_temp.newest('vera')).snapshot -> 'theme', '{"template":"daylight"}'::jsonb, 'with its look');
select is((pg_temp.newest('vera')).saved_at, (select updated_at from public.sites where profile_id = pg_temp.uid('vera')), 'dated by the row');
select is((select ctid::text || '/' || updated_at::text from public.sites where profile_id = pg_temp.uid('vera')), current_setting('test.row'),
  'the page itself is left untouched (updated_at, the save guard, does not move)');
select pg_temp.act_as('vera');
set local role authenticated;
select lives_ok($$ select public.keep_my_page_version() $$, 'keeping again');
reset role;
select is(pg_temp.versions('vera'), 3, 'adds nothing while the newest version holds the same page');
-- The restore itself is a normal save: within the ten minutes of the kept version, the trigger adds nothing.
update public.sites set page = (select snapshot -> 'page' from public.site_versions
  where profile_id = pg_temp.uid('vera') and snapshot #>> '{page,profile,displayName}' = 'Vera 1') where profile_id = pg_temp.uid('vera');
select is(pg_temp.versions('vera'), 3, 'the restore that follows keeps no second copy');
select is((select page #>> '{profile,displayName}' from public.sites where profile_id = pg_temp.uid('vera')), 'Vera 1', 'and the page is the restored one');

select pg_temp.act_as('xia');
set local role authenticated;
select throws_ok($$ select public.keep_my_page_version() $$, '42501', 'linkyo:forbidden', 'a suspended account keeps nothing');
reset role;
select pg_temp.act_as('yan');
set local role authenticated;
select throws_ok($$ select public.keep_my_page_version() $$, 'P0001', 'linkyo:notFound', 'an account without a page keeps nothing');
reset role;

-- ── 5. The newest 30 ────────────────────────────────────────────────────────────────────────
do $$
begin
  for step in 1..32 loop
    perform pg_temp.later('wim');
    perform pg_temp.rename('wim', 'Wim step ' || step);
  end loop;
end;
$$;
select is(pg_temp.versions('wim'), 30, 'the trigger keeps the newest 30');
select is((pg_temp.newest('wim')).snapshot #>> '{page,profile,displayName}', 'Wim step 31', 'the newest is the state before the last change');
select pg_temp.rename('wim', 'Wim now');
select pg_temp.act_as('wim');
set local role authenticated;
select lives_ok($$ select public.keep_my_page_version() $$, 'keeping with a full history');
reset role;
select is(pg_temp.versions('wim'), 30, 'still keeps the newest 30');
select is((pg_temp.newest('wim')).snapshot #>> '{page,profile,displayName}', 'Wim now', 'with the page as it is now first');

-- ── 6. The history goes with the account ────────────────────────────────────────────────────
delete from auth.users where id = pg_temp.uid('vera');
select is(pg_temp.versions('vera'), 0, 'deleting the account deletes its history');
select is(pg_temp.versions('wim'), 30, 'and only its own');

select * from finish();
rollback;
