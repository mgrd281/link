-- The fan list (20261212110000_fan_list.sql, ADR 0122): a visitor signs up on a page that shows a sign-up block and a
-- complete legal notice; the row waits for its confirmation link; confirming, unsubscribing and the links' pages; the
-- cap per account and the new rows per page and hour; the owner reads confirmed rows (never a hash) and deletes rows;
-- the team reads numbers only; nobody but our server writes; the nightly sweep; the account takes its list along.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** The ids of this file's people. */
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'mila' then 'a9000000-0000-4000-8000-000000000001'
    when 'noor' then 'a9000000-0000-4000-8000-000000000002'
    when 'olli' then 'a9000000-0000-4000-8000-000000000003'
    when 'tess' then 'a9000000-0000-4000-8000-000000000004'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** 64 hex digits, as the server's sha256 of a token. */
create function pg_temp.hash(seed text) returns text
language sql immutable as $$
  select encode(extensions.digest(seed, 'sha256'), 'hex');
$$;

/** A sign-up as POST /api/fans/subscribe makes it (as the service role), with this file's numbers. */
create function pg_temp.subscribe(handle text, block text, address text, seed text, cap integer default 100, hourly integer default 50)
returns jsonb
language sql as $$
  select public.fan_subscribe(fan_handle => handle, fan_block => block, fan_email => address, fan_locale => 'de',
    fan_consent_version => '2026-12-12', fan_consent_hash => pg_temp.hash('consent'),
    fan_confirm_hash => pg_temp.hash('confirm-' || seed), fan_unsubscribe_hash => pg_temp.hash('unsubscribe-' || seed),
    list_cap => cap, page_hourly => hourly, confirm_days => 7, resend_minutes => 10);
$$;

/** A row of the list (read as postgres). */
create function pg_temp.row_of(handle text, address text) returns public.fan_subscribers
language sql stable as $$
  select * from public.fan_subscribers f where f.profile_id = pg_temp.uid(handle) and f.email = address;
$$;

/** A sign-up block. */
create function pg_temp.signup(block_id text, visible boolean default true) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', block_id, 'type', 'newsletter', 'title', 'Neue Musik zuerst', 'visible', visible);
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Mila's page shows a sign-up block and a complete legal notice. Noor's has a sign-up block but no legal notice.
-- Olli's page has a hidden sign-up block and a complete legal notice. Tess owns the team.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('mila'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mila-fans@example.com', '{"username":"mila-fans","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('noor'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'noor-fans@example.com', '{"username":"noor-fans","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('olli'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olli-fans@example.com', '{"username":"olli-fans","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('tess'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tess-fans@example.com', '{"username":"tess-fans","locale":"de"}', '{}', now(), now(), now());
insert into public.team_members (user_id, role) values (pg_temp.uid('tess'), 'owner');
insert into public.sites (profile_id, onboarded, theme, page, legal) values
  (pg_temp.uid('mila'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Mila Sommer'),
    'blocks', jsonb_build_array(pg_temp.signup('news'))),
    '{"name":"Mila Sommer","address":"Hafenstraße 1\n20457 Hamburg","email":"mila@example.com","phone":""}'),
  (pg_temp.uid('noor'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Noor'),
    'blocks', jsonb_build_array(pg_temp.signup('news'))), '{"name":"","address":"","email":"","phone":""}'),
  (pg_temp.uid('olli'), true, '{}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Olli'),
    'blocks', jsonb_build_array(pg_temp.signup('news', false))),
    '{"name":"Olli Berg","address":"Am Markt 2\n24103 Kiel","email":"olli@example.com","phone":""}');

-- ── 1. The table ────────────────────────────────────────────────────────────────────────────
select has_table('public', 'fan_subscribers', 'the fan list has a table');
select columns_are('public', 'fan_subscribers', array['id', 'profile_id', 'email', 'status', 'source_block', 'locale', 'consent_version',
  'consent_hash', 'consented_at', 'confirmed_at', 'unsubscribed_at', 'confirm_hash', 'unsubscribe_hash', 'confirm_until', 'mailed_at', 'created_at'],
  'an address, its state, the consent and the links'' hashes: no IP address, no browser string, no raw token');
select fk_ok('public', 'fan_subscribers', 'profile_id', 'public', 'profiles', 'id', 'every row belongs to an account');
select ok((select confdeltype = 'c' from pg_constraint where conrelid = 'public.fan_subscribers'::regclass and contype = 'f'),
  'and goes with it');
select ok((select relrowsecurity from pg_class where oid = 'public.fan_subscribers'::regclass), 'the rows have row-level security');
select policies_are('public', 'fan_subscribers', array['owners read their confirmed fans', 'owners delete their fans'],
  'a read and a delete policy for owners, no write policy and none for the team');
select throws_ok($$ insert into public.fan_subscribers (profile_id, email, source_block, locale, consent_version, consent_hash, unsubscribe_hash, confirm_hash, confirm_until)
  values ('a9000000-0000-4000-8000-000000000001', 'Big@Example.com', 'news', 'de', '1', repeat('a', 64), repeat('b', 64), repeat('c', 64), now()) $$,
  '23514', null, 'an address is stored in lower case');
select throws_ok($$ insert into public.fan_subscribers (profile_id, email, source_block, locale, consent_version, consent_hash, unsubscribe_hash, confirm_hash, confirm_until)
  values ('a9000000-0000-4000-8000-000000000001', 'fan@example.com', 'news', 'de', '1', 'not a hash', repeat('b', 64), repeat('c', 64), now()) $$,
  '23514', null, 'a consent hash is 64 hex digits');
select throws_ok($$ insert into public.fan_subscribers (profile_id, email, status, source_block, locale, consent_version, consent_hash, unsubscribe_hash, confirm_until, unsubscribed_at)
  values ('a9000000-0000-4000-8000-000000000001', 'fan@example.com', 'unsubscribed', 'news', 'de', '1', repeat('a', 64), repeat('b', 64), now(), now()) $$,
  '23514', null, 'an unsubscribed row keeps no address');

-- ── 2. Signing up ───────────────────────────────────────────────────────────────────────────
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.subscribe('nobody-here', 'news', 'fan@example.com', 'x') ->> 'state', 'unknown', 'no such page: unknown');
select is(pg_temp.subscribe('mila-fans', 'other', 'fan@example.com', 'x') ->> 'state', 'unknown', 'a block the page does not show: unknown');
select is(pg_temp.subscribe('noor-fans', 'news', 'fan@example.com', 'x') ->> 'state', 'unknown',
  'a page without a complete legal notice takes no sign-up (the controller must be named)');
select is(pg_temp.subscribe('olli-fans', 'news', 'fan@example.com', 'x') ->> 'state', 'unknown', 'a switched-off block takes none');
select is(pg_temp.subscribe('mila-fans', 'news', 'fan@example.com', 'a1'), '{"state":"mail","name":"Mila Sommer"}'::jsonb,
  'a sign-up on a page that shows the block: an e-mail goes out, with the page''s name');
reset role;
select ok((select status = 'pending' and source_block = 'news' and locale = 'de' and consent_version = '2026-12-12'
    and consent_hash = pg_temp.hash('consent') and confirm_hash = pg_temp.hash('confirm-a1') and unsubscribe_hash = pg_temp.hash('unsubscribe-a1')
    and confirm_until > now() + interval '6 days 23 hours' and mailed_at = now() and consented_at = now() and confirmed_at is null
  from pg_temp.row_of('mila', 'fan@example.com')), 'a pending row with the consent, both hashes and a link for 7 days');

set local role service_role;
select is(pg_temp.subscribe('mila-fans', 'news', 'fan@example.com', 'a2') ->> 'state', 'wait', 'the same address again within 10 minutes: no second e-mail');
reset role;
select is((select confirm_hash from pg_temp.row_of('mila', 'fan@example.com')), pg_temp.hash('confirm-a1'), 'and the first link still works');
update public.fan_subscribers set mailed_at = now() - interval '11 minutes', confirm_until = now() + interval '1 day' where email = 'fan@example.com';
set local role service_role;
select is(pg_temp.subscribe('mila-fans', 'news', 'fan@example.com', 'a3') ->> 'state', 'mail', 'later: a new e-mail');
reset role;
select ok((select confirm_hash = pg_temp.hash('confirm-a3') and unsubscribe_hash = pg_temp.hash('unsubscribe-a3') and confirm_until > now() + interval '6 days'
  from pg_temp.row_of('mila', 'fan@example.com')), 'with new links and 7 more days; still one row');
select is((select count(*)::int from public.fan_subscribers where email = 'fan@example.com'), 1, 'one row per account and address');

-- ── 3. The links' pages, confirming ─────────────────────────────────────────────────────────
set local role service_role;
select is(public.fan_link('confirm', pg_temp.hash('confirm-a1')) ->> 'state', 'unknown', 'a replaced link leads nowhere');
select is(public.fan_link('confirm', pg_temp.hash('confirm-a3')), '{"state":"pending","locale":"de","username":"mila-fans","name":"Mila Sommer"}'::jsonb,
  'the confirmation page names the page, never the address');
select is(public.fan_link('unsubscribe', pg_temp.hash('unsubscribe-a3')) ->> 'state', 'listed', 'the unsubscribe page knows the row');
select is(public.fan_link('anything', pg_temp.hash('confirm-a3')) ->> 'state', 'unknown', 'an unknown kind of link is unknown');
select is(public.fan_confirm(pg_temp.hash('confirm-a3')) ->> 'state', 'confirmed', 'confirming');
reset role;
select ok((select status = 'confirmed' and confirmed_at = now() from pg_temp.row_of('mila', 'fan@example.com')), 'makes the row confirmed, now');
set local role service_role;
select is(public.fan_confirm(pg_temp.hash('confirm-a3')) ->> 'state', 'already', 'a second click says so');
select is(public.fan_link('confirm', pg_temp.hash('confirm-a3')) ->> 'state', 'confirmed', 'and so does the page');
select is(public.fan_confirm(pg_temp.hash('nothing')) ->> 'state', 'unknown', 'an unknown link confirms nothing');
select is(pg_temp.subscribe('mila-fans', 'news', 'fan@example.com', 'a4') ->> 'state', 'listed', 'a confirmed address signing up again: nothing changes');
reset role;
select is((select confirm_hash from pg_temp.row_of('mila', 'fan@example.com')), pg_temp.hash('confirm-a3'), 'not even its links');

-- An expired link.
set local role service_role;
select is(pg_temp.subscribe('mila-fans', 'news', 'late@example.com', 'b1') ->> 'state', 'mail', 'another fan');
reset role;
update public.fan_subscribers set confirm_until = now() - interval '1 minute' where email = 'late@example.com';
set local role service_role;
select is(public.fan_link('confirm', pg_temp.hash('confirm-b1')) ->> 'state', 'expired', 'its link expired: the page says so');
select is(public.fan_confirm(pg_temp.hash('confirm-b1')) ->> 'state', 'expired', 'and confirming does nothing');
reset role;
select is((select status from pg_temp.row_of('mila', 'late@example.com')), 'pending', 'the row stays pending');

-- ── 4. Unsubscribing ────────────────────────────────────────────────────────────────────────
set local role service_role;
select is(public.fan_unsubscribe(pg_temp.hash('unsubscribe-a3')) ->> 'state', 'unsubscribed', 'leaving the list');
reset role;
select is((select count(*)::int from public.fan_subscribers where email = 'fan@example.com'), 0, 'the address is gone at once');
select ok((select status = 'unsubscribed' and email is null and confirm_hash is null and unsubscribed_at = now()
  from public.fan_subscribers where unsubscribe_hash = pg_temp.hash('unsubscribe-a3')), 'the row only says someone left, and when');
set local role service_role;
select is(public.fan_unsubscribe(pg_temp.hash('unsubscribe-a3')) ->> 'state', 'already', 'a second click says so');
select is(public.fan_link('unsubscribe', pg_temp.hash('unsubscribe-a3')) ->> 'state', 'unsubscribed', 'and so does the page');
select is(public.fan_link('confirm', pg_temp.hash('confirm-a3')) ->> 'state', 'unknown', 'the old confirmation link leads nowhere');
select is(pg_temp.subscribe('mila-fans', 'news', 'fan@example.com', 'a5') ->> 'state', 'mail', 'the same fan may sign up again');
select is(public.fan_unsubscribe(pg_temp.hash('nothing')) ->> 'state', 'unknown', 'an unknown link unsubscribes nothing');
reset role;

-- ── 5. The cap and the hourly limit ─────────────────────────────────────────────────────────
-- Mila now has two rows with an address (fan, late) and one without (the unsubscribed one).
set local role service_role;
select is(pg_temp.subscribe('mila-fans', 'news', 'third@example.com', 'c1', 2) ->> 'state', 'full',
  'at the cap (pending and confirmed rows): full, nothing stored');
select is(pg_temp.subscribe('mila-fans', 'news', 'third@example.com', 'c1', 3, 3) ->> 'state', 'busy',
  'three new rows in the last hour at a limit of 3: busy');
select is(pg_temp.subscribe('mila-fans', 'news', 'third@example.com', 'c1', 3, 4) ->> 'state', 'mail', 'under both: stored');
reset role;
select is((select count(*)::int from public.fan_subscribers where profile_id = pg_temp.uid('mila') and email is not null), 3, 'three addresses');

-- A paused page takes no sign-up.
update public.sites set page = jsonb_set(page, '{profile,visibility}', '{"paused":true}') where profile_id = pg_temp.uid('mila');
set local role service_role;
select is(pg_temp.subscribe('mila-fans', 'news', 'fourth@example.com', 'd1') ->> 'state', 'unknown', 'a paused page takes no sign-up');
reset role;
update public.sites set page = page #- '{profile,visibility}' where profile_id = pg_temp.uid('mila');

-- ── 6. Who reads and writes ─────────────────────────────────────────────────────────────────
set local role service_role;
select is(public.fan_confirm(pg_temp.hash('confirm-c1')) ->> 'state', 'confirmed', 'third@ confirms');
reset role;

set local role authenticated;
select pg_temp.act_as('mila');
select is((select array_agg(email order by email) from public.fan_subscribers), array['third@example.com'],
  'the owner reads only confirmed rows, not the pending ones');
select throws_ok($$ select confirm_hash from public.fan_subscribers $$, '42501', null, 'and never a hash');
select throws_ok($$ select mailed_at, confirm_until from public.fan_subscribers $$, '42501', null, 'nor the mail bookkeeping');
select throws_ok($$ insert into public.fan_subscribers (profile_id, email, source_block, locale, consent_version, consent_hash, unsubscribe_hash, confirm_hash, confirm_until)
  values ('a9000000-0000-4000-8000-000000000001', 'own@example.com', 'news', 'de', '1', repeat('a', 64), repeat('b', 64), repeat('c', 64), now()) $$,
  '42501', null, 'the owner cannot add an address (only a confirmed sign-up can)');
select throws_ok($$ update public.fan_subscribers set status = 'confirmed' $$, '42501', null, 'nor confirm one');
select throws_ok($$ select public.fan_subscribe('mila-fans', 'news', 'x@example.com', 'de', '1', repeat('a', 64), repeat('b', 64), repeat('c', 64), 10, 10, 7, 10) $$,
  '42501', null, 'nor call the server''s functions');
select throws_ok($$ select public.fan_confirm(repeat('a', 64)) $$, '42501', null, 'not even to confirm');
select is(public.my_fan_counts(), '{"confirmed":1,"pending":1,"unsubscribed":1}'::jsonb,
  'the owner''s numbers: confirmed, waiting (a link that still works) and left in the last 30 days');
select throws_ok($$ select public.admin_fan_counts('a9000000-0000-4000-8000-000000000001') $$, '42501', null, 'a customer gets no team numbers');

select pg_temp.act_as('noor');
select is_empty($$ select 1 from public.fan_subscribers $$, 'another account reads none of Mila''s rows');
select lives_ok($$ delete from public.fan_subscribers $$, 'and its delete');
reset role;
select is((select count(*)::int from public.fan_subscribers where profile_id = pg_temp.uid('mila')), 4, 'removes none of them');

set local role authenticated;
select pg_temp.act_as('tess');
select is_empty($$ select 1 from public.fan_subscribers $$, 'the team reads no address');
select is(public.admin_fan_counts(pg_temp.uid('mila')), '{"confirmed":1,"pending":1}'::jsonb, 'only the numbers (customers.view)');

select pg_temp.act_as('mila');
select lives_ok($$ delete from public.fan_subscribers where email = 'third@example.com' $$, 'the owner deletes an entry');
reset role;
select is((select count(*)::int from public.fan_subscribers where email = 'third@example.com'), 0, 'and it is gone');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select 1 from public.fan_subscribers $$, '42501', null, 'visitors read nothing');
select throws_ok($$ select public.fan_link('confirm', repeat('a', 64)) $$, '42501', null, 'and call nothing directly');
select throws_ok($$ select public.my_fan_counts() $$, '42501', null, 'not even the numbers');
reset role;

-- ── 7. The nightly sweep ────────────────────────────────────────────────────────────────────
update public.fan_subscribers set unsubscribed_at = now() - interval '31 days' where status = 'unsubscribed';
set local role service_role;
select is(pg_temp.subscribe('mila-fans', 'news', 'stays@example.com', 'e1') ->> 'state', 'mail', 'a fresh sign-up');
select is(public.fans_sweep(), '{"expired":1,"unsubscribed":1}'::jsonb, 'the sweep deletes the expired sign-up and the row left 31 days ago');
reset role;
select is((select array_agg(email order by email) from public.fan_subscribers where profile_id = pg_temp.uid('mila')),
  array['fan@example.com', 'stays@example.com'], 'and keeps the rows whose link still works');
select is((select count(*)::int from cron.job where jobname = 'linkyo-fans-sweep' and schedule = '23 3 * * *'), 1, 'every night at 03:23 UTC');
set local role authenticated;
select pg_temp.act_as('mila');
select throws_ok($$ select public.fans_sweep() $$, '42501', null, 'only the database runs it');
reset role;

-- ── 8. Another account, the same fan; deleting the account ──────────────────────────────────
update public.sites set legal = '{"name":"Noor Haddad","address":"Lindenweg 3\n50667 Köln","email":"noor@example.com","phone":""}' where profile_id = pg_temp.uid('noor');
set local role service_role;
select is(pg_temp.subscribe('noor-fans', 'news', 'fan@example.com', 'f1') ->> 'state', 'mail', 'the same address on another page is another list');
reset role;
delete from auth.users where id = pg_temp.uid('mila');
select is((select count(*)::int from public.fan_subscribers where profile_id = pg_temp.uid('mila')), 0, 'a deleted account takes its list along');
select is((select count(*)::int from public.fan_subscribers where profile_id = pg_temp.uid('noor')), 1, 'and leaves the other lists');

-- ── 9. The visitors' pages' first segment ───────────────────────────────────────────────────
select is(public.username_status('fans'), 'reservedUsername', 'nobody can take "fans" as a page address (/<locale>/fans/*)');

select * from finish();
rollback;
