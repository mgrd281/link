-- AI assistants over MCP (20261212140000_mcp.sql, ADR 0126; 20270105100000_mcp_pro.sql, ADR 0144: part of Pro): only our
-- server writes the OAuth state, codes and tokens work once and only for what they were made for, a reused refresh token
-- ends the connection, owners read and end only their own connections and suggestions, and everything goes with the account.
-- Run: pnpm db:test. Everything happens in one transaction and is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── Helpers for this file ───────────────────────────────────────────────────────────────────
create function pg_temp.uid(handle text) returns uuid
language sql immutable as $$
  select (case handle
    when 'mia' then 'a8000000-0000-4000-8000-000000000001'
    when 'nils' then 'a8000000-0000-4000-8000-000000000002'
    when 'olga' then 'a8000000-0000-4000-8000-000000000003'
  end)::uuid;
$$;

create function pg_temp.act_as(handle text) returns void
language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid(handle), 'role', 'authenticated')::text, true);
$$;

/** A SHA-256 hex hash of a word, as our server stores codes, tokens and nonces. */
create function pg_temp.h(word text) returns text
language sql immutable as $$
  select encode(extensions.digest(word, 'sha256'), 'hex');
$$;

create function pg_temp.challenge() returns text
language sql immutable as $$
  select 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
$$;

create function pg_temp.resource() returns text
language sql immutable as $$
  select 'http://localhost:3100/api/mcp';
$$;

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Mia connects an assistant; Nils is another creator; Olga was suspended by the team.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at) values
  (pg_temp.uid('mia'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mia@example.com', '{"username":"mia-m","locale":"de"}', '{}', now(), now(), now()),
  (pg_temp.uid('nils'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nils@example.com', '{"username":"nils-m","locale":"en"}', '{}', now(), now(), now()),
  (pg_temp.uid('olga'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olga@example.com', '{"username":"olga-m","locale":"ar"}', '{}', now(), now(), now());
update public.profiles set status = 'suspended' where id = pg_temp.uid('olga');

-- ── 1. Tables: row-level security, no client writes ─────────────────────────────────────────
select ok((select bool_and(relrowsecurity) from pg_class where oid in (
  'public.mcp_clients'::regclass, 'public.mcp_requests'::regclass, 'public.mcp_grants'::regclass, 'public.mcp_codes'::regclass,
  'public.mcp_tokens'::regclass, 'public.mcp_suggestions'::regclass, 'public.mcp_limits'::regclass)), 'every MCP table has row-level security');
select ok(not has_table_privilege('anon', 'public.mcp_clients', 'select'), 'visitors cannot read assistants');
select ok(not has_table_privilege('authenticated', 'public.mcp_clients', 'select'), 'nor can accounts');
select ok(not has_table_privilege('authenticated', 'public.mcp_requests', 'select'), 'waiting authorizations are our server''s');
select ok(not has_table_privilege('authenticated', 'public.mcp_codes', 'select'), 'codes too');
select ok(not has_table_privilege('authenticated', 'public.mcp_tokens', 'select'), 'tokens too');
select ok(not has_table_privilege('authenticated', 'public.mcp_limits', 'select'), 'counters too');
select ok(has_table_privilege('authenticated', 'public.mcp_grants', 'select'), 'accounts read connections (their own, below)');
select ok(not has_table_privilege('authenticated', 'public.mcp_grants', 'insert'), 'but do not write them');
select ok(not has_table_privilege('authenticated', 'public.mcp_grants', 'update'), 'or change them');
select ok(has_table_privilege('authenticated', 'public.mcp_suggestions', 'select'), 'accounts read suggestions (their own)');
select ok(not has_table_privilege('authenticated', 'public.mcp_suggestions', 'update'), 'but do not change them');
select ok(not has_table_privilege('anon', 'public.mcp_suggestions', 'select'), 'visitors never see suggestions');
select ok(not has_function_privilege('authenticated', 'public.mcp_exchange_code(text, text, text, text, text, text, text, int, int)', 'execute'), 'only our server exchanges codes');
select ok(has_function_privilege('service_role', 'public.mcp_exchange_code(text, text, text, text, text, text, text, int, int)', 'execute'), 'our server can');
select ok(not has_function_privilege('authenticated', 'public.mcp_access(text, text)', 'execute'), 'only our server checks tokens');
select ok(not has_function_privilege('authenticated', 'public.mcp_save_suggestion(uuid, int, jsonb)', 'execute'), 'only our server saves suggestions');
select ok(not has_function_privilege('authenticated', 'public.mcp_decide(text, uuid, text, text, boolean, text)', 'execute'), 'only our server stores the answer of the consent screen');
select ok(not has_function_privilege('anon', 'public.my_mcp_pro()', 'execute'), 'visitors have no plan to ask for');
select ok(has_function_privilege('authenticated', 'public.my_mcp_pro()', 'execute'), 'accounts ask for their own plan');
select ok(not has_function_privilege('anon', 'public.revoke_my_mcp_grant(uuid)', 'execute'), 'visitors cannot revoke');
select ok(has_function_privilege('authenticated', 'public.revoke_my_mcp_grant(uuid)', 'execute'), 'accounts can revoke their own');
select ok(has_function_privilege('authenticated', 'public.close_my_mcp_suggestion(uuid)', 'execute'), 'and close their suggestions');

-- ── 2. Registration and consent ─────────────────────────────────────────────────────────────
insert into public.mcp_clients (client_id, client_name, redirect_uris) values
  ('lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Test Assistant', array['https://assistant.example/callback']);
select throws_ok($$ insert into public.mcp_clients (client_id, redirect_uris) values ('bad', array['https://x.example/cb']) $$,
  '23514', null, 'a client id has our form');
select throws_ok($$ insert into public.mcp_clients (client_id, redirect_uris) values ('lkc_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', array[]::text[]) $$,
  '23514', null, 'a client has a redirect address');

insert into public.mcp_requests (id, client_id, redirect_uri, state, code_challenge, scopes, resource) values
  ('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', 'st-1', pg_temp.challenge(), array['page:read', 'page:suggest'], pg_temp.resource()),
  ('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr2', 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', null, pg_temp.challenge(), array['page:read'], pg_temp.resource());
select is((select expires_at - created_at from public.mcp_requests where id = 'rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1'), interval '60 minutes', 'an authorization waits an hour: long enough to sign up and get Pro');
update public.mcp_requests set expires_at = now() - interval '1 minute' where id = 'rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr2';

select is(public.mcp_open_request('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-1')) ->> 'clientName', 'Test Assistant', 'the consent screen learns the assistant''s name');
select is(public.mcp_open_request('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('nils'), 'sess-nils', pg_temp.h('nonce-x')), null, 'another account gets nothing once Mia opened it');
select is(public.mcp_open_request('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-other', pg_temp.h('nonce-x')), null, 'nor does another session of hers');
select is(public.mcp_open_request('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr2', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-2')), null, 'an expired request opens nothing');
-- Connecting is part of Pro (ADR 0144): without it an "allow" is refused and the request stays open for the way back.
select is(public.mcp_open_request('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-1')) -> 'pro', 'false', 'the consent screen learns that Mia has no Pro');
select is(public.mcp_decide('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-1'), true, pg_temp.h('code-1')) ->> 'error', 'notPro', 'without Pro nothing is allowed');
select is((select count(*)::int from public.mcp_grants where profile_id = pg_temp.uid('mia')), 0, 'and no connection is made');
select is((select decided_at from public.mcp_requests where id = 'rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1'), null, 'the request waits on');
insert into public.entitlements (profile_id, product, source, status)
  select pg_temp.uid(h), 'pro', 'team', 'active' from unnest(array['mia', 'nils', 'olga']) as people (h);
select is(public.mcp_open_request('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-1')) -> 'pro', 'true', 'back with Pro, the same request goes on');
select is(public.mcp_decide('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('wrong'), true, pg_temp.h('code-1')), null, 'an answer without the screen''s nonce is refused');
select is(public.mcp_decide('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-1'), true, pg_temp.h('code-1')) ->> 'state', 'st-1', 'allowing answers where to send the browser back, with the state');
select is(public.mcp_decide('rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr1', pg_temp.uid('mia'), 'sess-mia', pg_temp.h('nonce-1'), true, pg_temp.h('code-2')), null, 'a request is answered once');
select is((select count(*)::int from public.mcp_grants where profile_id = pg_temp.uid('mia') and revoked_at is null), 1, 'Mia has a connection');
select is((select redirect_host from public.mcp_grants where profile_id = pg_temp.uid('mia')), 'assistant.example', 'it names where the assistant lives');
select is((select scopes from public.mcp_grants where profile_id = pg_temp.uid('mia')), array['page:read', 'page:suggest'], 'and what it may do');

-- ── 3. Codes ────────────────────────────────────────────────────────────────────────────────
select is(public.mcp_exchange_code(pg_temp.h('code-1'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', 'x' || substr(pg_temp.challenge(), 2), pg_temp.resource(), pg_temp.h('at-0'), pg_temp.h('rt-0'), 3600, 2592000) ->> 'error', 'invalid_grant', 'a wrong verifier gets nothing');
select is(public.mcp_exchange_code(pg_temp.h('code-1'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://evil.example/callback', pg_temp.challenge(), pg_temp.resource(), pg_temp.h('at-0'), pg_temp.h('rt-0'), 3600, 2592000) ->> 'error', 'invalid_grant', 'nor another redirect address');
select is(public.mcp_exchange_code(pg_temp.h('code-1'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', pg_temp.challenge(), 'https://other.example/api/mcp', pg_temp.h('at-0'), pg_temp.h('rt-0'), 3600, 2592000) ->> 'error', 'invalid_grant', 'nor another resource');
select is(public.mcp_exchange_code(pg_temp.h('code-1'), 'lkc_cccccccccccccccccccccccccccccccc', 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), pg_temp.h('at-0'), pg_temp.h('rt-0'), 3600, 2592000) ->> 'error', 'invalid_grant', 'nor another client');
select isnt(public.mcp_exchange_code(pg_temp.h('code-1'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), pg_temp.h('at-1'), pg_temp.h('rt-1'), 3600, 2592000) ->> 'grantId', null, 'the right verifier gets tokens');
select is((select count(*)::int from public.mcp_tokens where token_hash in (pg_temp.h('at-1'), pg_temp.h('rt-1'))), 2, 'an access and a refresh token, stored as hashes');
select is((public.mcp_access(pg_temp.h('at-1'), pg_temp.resource())) ->> 'profileId', pg_temp.uid('mia')::text, 'the access token speaks for Mia');
select is(public.mcp_access(pg_temp.h('at-1'), 'https://other.example/api/mcp'), null, 'only at the resource it was made for');
select is(public.mcp_access(pg_temp.h('rt-1'), pg_temp.resource()), null, 'a refresh token is no access token');
select is(public.mcp_exchange_code(pg_temp.h('code-1'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), pg_temp.h('at-9'), pg_temp.h('rt-9'), 3600, 2592000) ->> 'reused', 'true', 'a code works once');
select is((select count(*)::int from public.mcp_tokens where token_hash in (pg_temp.h('at-1'), pg_temp.h('rt-1'))), 0, 'and its second use removes the tokens made from it');

-- An expired code.
insert into public.mcp_codes (code_hash, grant_id, redirect_uri, code_challenge, resource, scopes, expires_at)
  select pg_temp.h('code-old'), id, 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), scopes, now() - interval '1 second'
  from public.mcp_grants where profile_id = pg_temp.uid('mia');
select is(public.mcp_exchange_code(pg_temp.h('code-old'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), pg_temp.h('at-8'), pg_temp.h('rt-8'), 3600, 2592000) ->> 'error', 'invalid_grant', 'an expired code gets nothing');

-- ── 4. Refresh tokens rotate; a reused one ends the connection ──────────────────────────────
insert into public.mcp_codes (code_hash, grant_id, redirect_uri, code_challenge, resource, scopes)
  select pg_temp.h('code-3'), id, 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), scopes
  from public.mcp_grants where profile_id = pg_temp.uid('mia');
select isnt(public.mcp_exchange_code(pg_temp.h('code-3'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://assistant.example/callback', pg_temp.challenge(), pg_temp.resource(), pg_temp.h('at-3'), pg_temp.h('rt-3'), 3600, 2592000) ->> 'grantId', null, 'a fresh code');
select is(public.mcp_refresh(pg_temp.h('rt-3'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'https://other.example/api/mcp', pg_temp.h('at-4'), pg_temp.h('rt-4'), 3600, 2592000) ->> 'error', 'invalid_grant', 'a refresh for another resource is refused');
select isnt(public.mcp_refresh(pg_temp.h('rt-3'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', null, pg_temp.h('at-4'), pg_temp.h('rt-4'), 3600, 2592000) ->> 'grantId', null, 'a refresh gives new tokens');
select isnt(public.mcp_access(pg_temp.h('at-4'), pg_temp.resource()), null, 'the new access token works');
select is(public.mcp_refresh(pg_temp.h('rt-3'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', null, pg_temp.h('at-5'), pg_temp.h('rt-5'), 3600, 2592000) ->> 'reused', 'true', 'the old refresh token works no more');
select isnt((select revoked_at from public.mcp_grants where profile_id = pg_temp.uid('mia') order by created_at limit 1), null, 'its reuse ends the connection');
select is(public.mcp_access(pg_temp.h('at-4'), pg_temp.resource()), null, 'and every token of it');

-- ── 5. The owner: their connections, revoking, suggestions ──────────────────────────────────
-- Mia connects again (a new connection: the old one is revoked).
insert into public.mcp_grants (profile_id, client_id, client_name, redirect_host, scopes)
  values (pg_temp.uid('mia'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Test Assistant', 'assistant.example', array['page:read', 'page:suggest']);
insert into public.mcp_grants (profile_id, client_id, client_name, redirect_host, scopes)
  values (pg_temp.uid('nils'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Test Assistant', 'assistant.example', array['page:read']);
select throws_ok($$ insert into public.mcp_grants (profile_id, client_id, redirect_host, scopes)
  values (pg_temp.uid('mia'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'assistant.example', array['page:read']) $$,
  '23505', null, 'one open connection per account and assistant');
select set_config('test.grant', (select id::text from public.mcp_grants where profile_id = pg_temp.uid('mia') and revoked_at is null), true);
select set_config('test.nils', (select id::text from public.mcp_grants where profile_id = pg_temp.uid('nils')), true);
insert into public.mcp_tokens (token_hash, kind, grant_id, family, resource, scopes, expires_at)
  values (pg_temp.h('at-6'), 'access', current_setting('test.grant')::uuid, gen_random_uuid(), pg_temp.resource(), array['page:read', 'page:suggest'], now() + interval '1 hour');

-- Pro ends: the connection stays, and every call learns that there is no Pro now; it works again with Pro (ADR 0144).
select is(public.mcp_access(pg_temp.h('at-6'), pg_temp.resource()) -> 'pro', 'true', 'with Pro a call may go on');
update public.entitlements set status = 'canceled' where profile_id = pg_temp.uid('mia');
select is(public.mcp_access(pg_temp.h('at-6'), pg_temp.resource()) -> 'pro', 'false', 'without Pro the call learns it at once');
select is((select count(*)::int from public.mcp_grants where profile_id = pg_temp.uid('mia') and revoked_at is null), 1, 'the connection itself stays');
set local role authenticated;
select pg_temp.act_as('mia');
select is(public.my_mcp_pro(), false, 'the settings say it too');
select pg_temp.act_as('nils');
select is(public.my_mcp_pro(), true, 'each account hears about its own plan only');
reset role;
update public.entitlements set status = 'active' where profile_id = pg_temp.uid('mia');
select is(public.mcp_access(pg_temp.h('at-6'), pg_temp.resource()) -> 'pro', 'true', 'with Pro again the same connection works');

select is((public.mcp_save_suggestion(current_setting('test.grant')::uuid, 0, '[{"op":"remove","id":"a"}]')) ->> 'revision', '1', 'the first change makes a suggestion');
select is((public.mcp_save_suggestion(current_setting('test.grant')::uuid, 0, '[{"op":"remove","id":"b"}]')) ->> 'conflict', 'true', 'a write from an old read is refused');
select is((public.mcp_save_suggestion(current_setting('test.grant')::uuid, 1, '[{"op":"remove","id":"a"},{"op":"remove","id":"b"}]')) ->> 'revision', '2', 'a write from the current read extends it');
select is((select count(*)::int from public.mcp_suggestions where profile_id = pg_temp.uid('mia')), 1, 'one suggestion per connection');
select throws_ok($$ select public.mcp_save_suggestion(current_setting('test.grant')::uuid, 2, (select jsonb_agg(jsonb_build_object('op', 'remove', 'id', i::text)) from generate_series(1, 51) i)) $$,
  '23514', null, 'at most 50 changes');

set local role authenticated;
select pg_temp.act_as('mia');
select is((select count(*)::int from public.mcp_grants), 2, 'Mia reads her connections (the revoked one too)');
select is((select count(*)::int from public.mcp_suggestions), 1, 'and her suggestion');
select is(public.revoke_my_mcp_grant(current_setting('test.nils')::uuid), false, 'she cannot end Nils''s connection');
select pg_temp.act_as('nils');
select is((select count(*)::int from public.mcp_grants), 1, 'Nils reads only his own');
select is((select count(*)::int from public.mcp_suggestions), 0, 'and not Mia''s suggestion');
select is(public.close_my_mcp_suggestion((select id from public.mcp_suggestions limit 1)), false, 'nor can he close it');
select throws_ok($$ update public.mcp_grants set revoked_at = null $$, '42501', null, 'nobody writes connections directly');
select pg_temp.act_as('mia');
select is(public.revoke_my_mcp_grant(current_setting('test.grant')::uuid), true, 'Mia ends her connection');
reset role;
select is(public.mcp_access(pg_temp.h('at-6'), pg_temp.resource()), null, 'its token stops at once');
select is((public.mcp_save_suggestion(current_setting('test.grant')::uuid, 2, '[]')) ->> 'error', 'revoked', 'and it can suggest nothing more');
select is((select count(*)::int from public.mcp_suggestions where profile_id = pg_temp.uid('mia')), 1, 'its suggestion stays for her to review');
set local role authenticated;
select pg_temp.act_as('mia');
select is(public.close_my_mcp_suggestion((select id from public.mcp_suggestions limit 1)), true, 'she applies or discards it');
reset role;
select is((select count(*)::int from public.mcp_suggestions where profile_id = pg_temp.uid('mia')), 0, 'and it is gone');

-- ── 6. Suspended accounts and counters ──────────────────────────────────────────────────────
insert into public.mcp_grants (profile_id, client_id, client_name, redirect_host, scopes)
  values (pg_temp.uid('olga'), 'lkc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', null, 'assistant.example', array['page:read']);
insert into public.mcp_tokens (token_hash, kind, grant_id, family, resource, scopes, expires_at)
  select pg_temp.h('at-olga'), 'access', id, gen_random_uuid(), pg_temp.resource(), scopes, now() + interval '1 hour'
  from public.mcp_grants where profile_id = pg_temp.uid('olga');
select is(public.mcp_access(pg_temp.h('at-olga'), pg_temp.resource()), null, 'a suspended account''s assistant gets nothing');
select ok(public.mcp_take('test-bucket', 60, 2), 'a counter allows the first hit');
select ok(public.mcp_take('test-bucket', 60, 2), 'and the second');
select ok(not public.mcp_take('test-bucket', 60, 2), 'but not the third in the same window');

-- ── 7. Purge and deletion ───────────────────────────────────────────────────────────────────
update public.mcp_grants set revoked_at = now() - interval '31 days' where profile_id = pg_temp.uid('mia');
select public.mcp_purge();
select is((select count(*)::int from public.mcp_grants where profile_id = pg_temp.uid('mia')), 0, 'connections revoked a month ago are removed');
select is((select count(*)::int from public.mcp_requests where id = 'rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr2'), 1, 'a request that expired a minute ago stays a day');
select ok((select count(*) from cron.job where jobname = 'linkyo-purge-mcp') = 1, 'the purge runs daily');
delete from auth.users where id = pg_temp.uid('nils');
select is((select count(*)::int from public.mcp_grants where profile_id = pg_temp.uid('nils')), 0, 'a deleted account''s connections go with it');

select * from finish();
rollback;
