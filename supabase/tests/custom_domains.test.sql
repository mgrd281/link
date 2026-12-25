-- Custom domains for creator pages (20261212130000_custom_domains.sql, ADR 0125): one domain per account, added and
-- removed only by its owner through functions (adding needs Pro now), checked only by our server, read by its owner and
-- the team; visitors learn only which page an active domain serves (domain_page) and a page's canonical domain
-- (public_domain).
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
/** The ids of this file's people. */
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'ana' then 'a8000000-0000-4000-8000-000000000001'
    when 'ben' then 'a8000000-0000-4000-8000-000000000002'
    when 'sue' then 'a8000000-0000-4000-8000-000000000003'
    when 'neo' then 'a8000000-0000-4000-8000-000000000004'
    when 'pia' then 'a8000000-0000-4000-8000-000000000005'
    when 'una' then 'a8000000-0000-4000-8000-000000000006'
    when 'tess' then 'a8000000-0000-4000-8000-000000000007'
    when 'eddie' then 'a8000000-0000-4000-8000-000000000008'
    when 'cara' then 'a8000000-0000-4000-8000-000000000009'
  end)::uuid;
$$;

/** The next statements run as this account (after `set local role authenticated`). */
create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** Pro the team gave (an entitlement without an end). */
create function pg_temp.grant_pro(handle text) returns void
language sql as $$
  insert into public.entitlements (profile_id, product, source, status) values (pg_temp.uid(handle), 'pro', 'team', 'active');
$$;

/** One account's domain row (read as postgres). */
create function pg_temp.domain(handle text) returns public.custom_domains
language sql stable as $$
  select * from public.custom_domains where profile_id = pg_temp.uid(handle);
$$;

/** A check as our server records it (named notation). */
create function pg_temp.checked(handle text, txt boolean, route boolean, problem text default null, records jsonb default null) returns text
language sql as $$
  select public.custom_domain_checked(account => pg_temp.uid(handle), domain => (pg_temp.domain(handle)).id,
    txt_ok => txt, route_ok => route, problem => problem, records => records);
$$;

/** What domain_page() answers for a host, as "username:action", or null. */
create function pg_temp.page_for(host text) returns text
language sql stable as $$
  select (select username || ':' || action from public.domain_page(host));
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Ana and Pia have Pro; Ben is Free; Sue (Pro) is suspended; Neo (Pro) has not finished the welcome flow; Una (Pro) was
-- taken off the web by the team; Cara (Pro) tries Ana's domain; Tess owns the team (customers.view), Eddie is an editor.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('ana'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.com', '{"username":"ana-domain","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('ben'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.com', '{"username":"ben-domain","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('sue'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sue@example.com', '{"username":"sue-domain","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('neo'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'neo@example.com', '{"username":"neo-domain","locale":"ar"}', '{}', now(), now(), now()),
  (pg_temp.uid('pia'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pia@example.com', '{"username":"pia-domain","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('una'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'una@example.com', '{"username":"una-domain","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('tess'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tess@example.com', '{"username":"tess-domain","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('eddie'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eddie@example.com', '{"username":"eddie-domain","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('cara'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cara@example.com', '{"username":"cara-domain","locale":"en"}', '{}', now(), now(), now());
insert into public.team_members (user_id, role) values (pg_temp.uid('tess'), 'owner'), (pg_temp.uid('eddie'), 'editor');
insert into public.sites (profile_id, onboarded, theme, page)
  select pg_temp.uid(h), h <> 'neo', '{}', jsonb_build_object('profile', jsonb_build_object('displayName', initcap(h)), 'blocks', '[]'::jsonb)
  from unnest(array['ana', 'ben', 'sue', 'neo', 'pia', 'una', 'cara']) as people (h);
select pg_temp.grant_pro(h) from unnest(array['ana', 'sue', 'neo', 'pia', 'una', 'cara']) as people (h);

-- ── 1. Schema ───────────────────────────────────────────────────────────────────────────────
select has_table('public', 'custom_domains', 'custom domains have a table');
select columns_are('public', 'custom_domains', array['id', 'profile_id', 'hostname', 'status', 'token', 'vercel_records',
    'created_at', 'verified_at', 'active_at', 'last_checked_at', 'last_error', 'updated_at'],
  'a domain holds its host, its state, its token and the times of its checks, nothing else');
select ok((select relrowsecurity from pg_class where oid = 'public.custom_domains'::regclass), 'domains have row-level security');
select col_is_unique('public', 'custom_domains', array['profile_id'], 'one domain per account');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'custom_domains'
    and indexname = 'custom_domains_verified_host' and indexdef ~ 'UNIQUE.*WHERE \(verified_at IS NOT NULL\)'),
  'a verified hostname is unique');
select fk_ok('public', 'custom_domains', 'profile_id', 'public', 'profiles', 'id', 'every domain belongs to an account');

-- ── 2. The hostname rules ───────────────────────────────────────────────────────────────────
select is(
  (select array_agg(h order by h) from unnest(array['www.example.de', 'example.de', 'musik.mila-aurel.de', 'xn--bcher-kva.de',
      'a.b.c.example.co.uk', 'shop.example.com', 'mila.xn--p1ai', 'musik.example.test']) as t (h)
   where public.domain_hostname_ok(h)),
  array['a.b.c.example.co.uk', 'example.de', 'mila.xn--p1ai', 'musik.example.test', 'musik.mila-aurel.de', 'shop.example.com',
    'www.example.de', 'xn--bcher-kva.de'],
  'ordinary hostnames, punycode and test names pass');
select is(
  (select count(*)::int from unnest(array['WWW.Example.de', 'example.de.', 'example.de:8080', 'https://example.de', 'example.de/musik',
      'localhost', 'de', '127.0.0.1', '10.0.0.1', '[::1]', '-mila.de', 'mila-.de', 'mi la.de', 'mila..de', '*.mila.de',
      'linkyo.app', 'mila.linkyo.app', 'www.linkyo.app', 'link-web-one.vercel.app', 'vercel.com', 'cname.vercel-dns.com',
      'abc.supabase.co', 'printer.local', 'nas.internal', 'x.onion', '1.0.0.127.in-addr.arpa', 'router.home', 'box.lan',
      'files.corp', 'mila.invalid', 'mila.localhost', 'bücher.de', repeat('a', 64) || '.de',
      repeat('abcdefghi.', 25) || 'abcd', '', null]) as t (h)
   where coalesce(public.domain_hostname_ok(h), true)),
  0, 'uppercase, a trailing dot, ports, schemes, paths, IPs, bad labels, wildcards, Linkyo''s and the platforms'' hosts, special-use names, raw IDN, a 64-letter label and 254 characters fail');
select ok(public.domain_hostname_ok(repeat('abcdefghi.', 24) || 'example.de') and char_length(repeat('abcdefghi.', 24) || 'example.de') = 250,
  'a name of 250 characters passes');
select throws_ok($$ insert into public.custom_domains (profile_id, hostname) values ('a8000000-0000-4000-8000-000000000001', 'Mila.de') $$,
  '23514', null, 'the table refuses a hostname that breaks the rules');
select throws_ok($$ insert into public.custom_domains (profile_id, hostname, status) values ('a8000000-0000-4000-8000-000000000001', 'mila.de', 'active') $$,
  '23514', null, 'and a row that is active without being verified');
select throws_ok($$ insert into public.custom_domains (profile_id, hostname, token) values ('a8000000-0000-4000-8000-000000000001', 'mila.de', 'chosen') $$,
  '23514', null, 'and a token that is not 32 hex characters');
select throws_ok($$ insert into public.custom_domains (profile_id, hostname, last_error) values ('a8000000-0000-4000-8000-000000000001', 'mila.de', 'oops') $$,
  '23514', null, 'and an unknown problem');

-- ── 3. Adding ───────────────────────────────────────────────────────────────────────────────
update public.profiles set status = 'suspended' where id = pg_temp.uid('sue');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.add_custom_domain('www.ana.de') $$, '42501', null, 'a visitor cannot add a domain');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.add_custom_domain('www.ana.de') $$, '42501', 'linkyo:unauthorized', 'nor a request without an account');
select pg_temp.act_as('ben');
select is(public.add_custom_domain('www.ben.de'), 'notPro', 'a Free account cannot add one');
select pg_temp.act_as('sue');
select is(public.add_custom_domain('www.sue.de'), 'inactive', 'nor a suspended one, even with Pro');
select pg_temp.act_as('ana');
select is(public.add_custom_domain('mila.linkyo.app'), 'invalid', 'a Linkyo host is refused');
select is(public.add_custom_domain('192.168.0.1'), 'invalid', 'so is an IP address');
select is(public.add_custom_domain('  WWW.Ana-Musik.DE  '), 'ok', 'a Pro account adds its domain (trimmed, lowercased)');
select is(public.add_custom_domain('ana-musik.de'), 'exists', 'one per account');
select pg_temp.act_as('cara');
select is(public.add_custom_domain('www.ana-musik.de'), 'ok', 'a pending domain blocks nobody: another account may claim it too');
reset role;
select is((select array[hostname, status, last_error] from pg_temp.domain('ana')), array['www.ana-musik.de', 'pending', null],
  'the row starts pending');
select ok((pg_temp.domain('ana')).token ~ '^[0-9a-f]{32}$' and (pg_temp.domain('ana')).token <> (pg_temp.domain('cara')).token,
  'with a token of its own');

-- ── 4. Reading ──────────────────────────────────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select hostname from public.custom_domains $$, '42501', null, 'a visitor reads no domain');
reset role;
set local role authenticated;
select pg_temp.act_as('ana');
select is((select array_agg(hostname) from public.custom_domains), array['www.ana-musik.de'], 'an owner reads her own domain only');
select is((select count(*)::int from public.custom_domains where token ~ '^[0-9a-f]{32}$'), 1, 'with its token (she puts it in her DNS)');
select throws_ok($$ insert into public.custom_domains (profile_id, hostname) values ('a8000000-0000-4000-8000-000000000001', 'other.de') $$,
  '42501', null, 'she cannot write the table');
select throws_ok($$ update public.custom_domains set status = 'active' $$, '42501', null, 'nor mark her domain active');
select throws_ok($$ update public.custom_domains set verified_at = now() $$, '42501', null, 'nor verified');
select throws_ok($$ delete from public.custom_domains $$, '42501', null, 'nor delete rows around the function');
select throws_ok($$ select public.custom_domain_checked('a8000000-0000-4000-8000-000000000001', gen_random_uuid(), true, true) $$,
  '42501', null, 'nor record a check');
select pg_temp.act_as('ben');
select is((select count(*)::int from public.custom_domains), 0, 'another customer reads none');
select pg_temp.act_as('tess');
select is((select count(*)::int from public.custom_domains), 2, 'the team with customers.view reads every domain');
select pg_temp.act_as('eddie');
select is((select count(*)::int from public.custom_domains), 0, 'an editor without customers.view reads none');
reset role;

-- ── 5. Who may call what ────────────────────────────────────────────────────────────────────
select ok(has_function_privilege('anon', 'public.domain_page(text)', 'execute'), 'visitors may ask which page a domain serves');
select ok(has_function_privilege('anon', 'public.public_domain(text)', 'execute'), 'and a page''s domain');
select is(
  (select count(*)::int from unnest(array['public.add_custom_domain(text)', 'public.remove_custom_domain()',
      'public.custom_domain_checked(uuid, uuid, boolean, boolean, text, jsonb)']) as f (signature)
   where has_function_privilege('anon', f.signature, 'execute')),
  0, 'but write nothing');
select ok(not has_function_privilege('authenticated', 'public.custom_domain_checked(uuid, uuid, boolean, boolean, text, jsonb)', 'execute'),
  'accounts cannot record checks');
select ok(has_function_privilege('service_role', 'public.custom_domain_checked(uuid, uuid, boolean, boolean, text, jsonb)', 'execute'),
  'our server can');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('add_custom_domain', 'remove_custom_domain', 'custom_domain_checked', 'domain_page', 'public_domain')
     and p.prosecdef and p.proconfig = array['search_path=""']),
  array['add_custom_domain', 'custom_domain_checked', 'domain_page', 'public_domain', 'remove_custom_domain'],
  'the five entry points are security definer with an empty search path');

-- ── 6. Checks ───────────────────────────────────────────────────────────────────────────────
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.checked('ana', false, false, 'txt'), 'pending', 'no TXT record: still pending');
select is((select array[status, last_error] from pg_temp.domain('ana')), array['pending', 'txt'], 'the problem is kept');
select ok((pg_temp.domain('ana')).last_checked_at is not null, 'with the time of the check');
select is(pg_temp.checked('ana', false, true, 'txt'), 'pending', 'a route without the TXT record verifies nothing');
select is(pg_temp.checked('ana', true, false, 'route', '[{"type":"TXT","name":"_vercel.ana-musik.de","value":"vc-domain-verify=1"}]'),
  'verified', 'the TXT record verifies the domain');
select is((select array[status, last_error, vercel_records ->> 0] from pg_temp.domain('ana')),
  array['verified', 'route', '{"name": "_vercel.ana-musik.de", "type": "TXT", "value": "vc-domain-verify=1"}'],
  'not routed yet, with the records Vercel asks for');
select ok((pg_temp.domain('ana')).verified_at is not null and (pg_temp.domain('ana')).active_at is null, 'verified, never active');
select is(pg_temp.checked('cara', true, true), 'taken', 'Cara''s pending claim of the same host cannot be verified any more');
select is((select array[status, last_error] from pg_temp.domain('cara')), array['pending', 'taken'], 'it stays pending, marked taken');
select is(pg_temp.checked('ana', false, true, null, '[]'), 'active', 'routed: active (the TXT record may go once verified)');
select is((select array[status, last_error, vercel_records::text] from pg_temp.domain('ana')), array['active', null, '[]'],
  'with no problem left');
select is(pg_temp.checked('ana', true, false, 'route'), 'failing', 'an active domain whose route went is failing');
select ok((pg_temp.domain('ana')).active_at is not null, 'and keeps when it became active');
select is(pg_temp.checked('ana', true, true), 'active', 'and active again once routed');
select is(public.custom_domain_checked(pg_temp.uid('ben'), (pg_temp.domain('ana')).id, true, true), 'gone',
  'a check names the domain together with its account');
select is((pg_temp.domain('ana')).status, 'active', 'and changes nothing for a wrong account');
select throws_ok($$ select pg_temp.checked('ana', true, false, 'oops') $$, '23514', null, 'an unknown problem is refused');
reset role;

-- Pia: active. Una: active, then taken off the web. Neo: active, but not onboarded. Sue: active, suspended since.
insert into public.custom_domains (profile_id, hostname, status, verified_at, active_at) values
  (pg_temp.uid('pia'), 'pia-musik.de', 'active', now(), now()),
  (pg_temp.uid('una'), 'una.example', 'active', now(), now()),
  (pg_temp.uid('neo'), 'neo.example', 'active', now(), now()),
  (pg_temp.uid('sue'), 'sue.example', 'active', now(), now());
insert into public.moderation_decisions (profile_id, username, action, ground, reason)
  values (pg_temp.uid('una'), 'una-domain', 'unpublish', 'terms', 'Verstößt gegen die Bedingungen.');
select throws_ok($$ insert into public.custom_domains (profile_id, hostname, status, verified_at, active_at) values ('a8000000-0000-4000-8000-000000000002', 'pia-musik.de', 'active', now(), now()) $$,
  '23505', null, 'a verified hostname cannot be held twice');

-- ── 7. What visitors get ────────────────────────────────────────────────────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.page_for('www.ana-musik.de'), 'ana-domain:serve', 'an active domain with Pro serves its page');
select is(pg_temp.page_for('WWW.Ana-Musik.DE.'), 'ana-domain:serve', 'whatever the case, with a trailing dot');
select is(pg_temp.page_for('pia-musik.de'), 'pia-domain:serve', 'Pia''s too');
select is(pg_temp.page_for('www.pia-musik.de'), null, 'a host nobody connected answers nothing');
select is(pg_temp.page_for('una.example'), null, 'nor a page the team took off the web');
select is(pg_temp.page_for('neo.example'), null, 'nor one not finished yet');
select is(pg_temp.page_for('sue.example'), null, 'nor a suspended account');
select is(pg_temp.page_for(''), null, 'nor an empty host');
select is(public.public_domain('ana-domain'), 'www.ana-musik.de', 'an active domain with Pro is the page''s canonical address');
select is(public.public_domain('ANA-domain'), 'www.ana-musik.de', 'any case');
select is(public.public_domain('ben-domain'), null, 'a page without one keeps linkyo.app');
select is(public.public_domain('una-domain'), null, 'none for a page taken off the web');
reset role;

-- A pending domain is unknown to visitors.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.page_for('www.ana-musik.de'), 'ana-domain:serve', 'Cara''s pending claim does not change what Ana''s domain serves');
reset role;

-- A failing domain still serves what reaches it, but is no canonical address.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.checked('pia', true, false, 'route'), 'failing', 'Pia''s route went');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.page_for('pia-musik.de'), 'pia-domain:serve', 'requests that still reach Linkyo are served');
select is(public.public_domain('pia-domain'), null, 'but the page''s canonical address is linkyo.app again');
reset role;

-- Pro ends: the domain forwards to linkyo.app/<username>.
delete from public.entitlements where profile_id = pg_temp.uid('ana');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.page_for('www.ana-musik.de'), 'ana-domain:forward', 'without Pro the domain forwards');
select is(public.public_domain('ana-domain'), null, 'and is no canonical address');
reset role;
set local role authenticated;
select pg_temp.act_as('ana');
select is((public.remove_custom_domain()) ->> 'hostname', 'www.ana-musik.de', 'removing needs no Pro: the owner removes her domain');
select is(public.remove_custom_domain(), null, 'a second removal finds none');
select pg_temp.act_as('ben');
select is(public.remove_custom_domain(), null, 'an account without a domain removes nothing');
reset role;
select is((select count(*)::int from public.custom_domains where profile_id = pg_temp.uid('ana')), 0, 'Ana''s row is gone');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.page_for('www.ana-musik.de'), null, 'and her domain answers nothing');
reset role;
set local role authenticated;
select pg_temp.act_as('cara');
select is(public.remove_custom_domain(), '{"hostname": "www.ana-musik.de", "verified": false}'::jsonb,
  'Cara''s pending claim says it was never verified (nothing to take off Vercel)');
reset role;

-- ── 8. Accounts that go ─────────────────────────────────────────────────────────────────────
delete from auth.users where id = pg_temp.uid('pia');
select is((select count(*)::int from public.custom_domains where hostname = 'pia-musik.de'), 0, 'a deleted account takes its domain along');

select * from finish();
rollback;
