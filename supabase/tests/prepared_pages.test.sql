-- Prepared pages on the server (prepared_pages). One rolled-back transaction.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.prepared_pages;
delete from public.team_members;
delete from public.storage_purge;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
  select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'authenticated', 'authenticated', 'pp-' || who || '@example.com', jsonb_build_object('username', 'pp-' || who)
  from (values ('c1', 'owner'), ('a1', 'admin'), ('e1', 'editor'), ('d1', 'viewer'), ('b1', 'creator')) x(n, who);
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u where u.email ~ '^pp-(owner|admin|editor|viewer)@';
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'pp-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.hash(address text) returns text language sql as $$ select encode(extensions.digest(address, 'sha256'), 'hex'); $$;
create function pg_temp.page(said text) returns jsonb language sql as $$
  select jsonb_build_object('profile', jsonb_build_object('displayName', said), 'blocks', jsonb_build_array(jsonb_build_object('id', 'one', 'title', said)));
$$;
create function pg_temp.draft(changes jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('slug', 'mila-k3x9', 'username', 'mila-koch', 'name', '{"de": "Mila Koch"}'::jsonb, 'theme', '{"template": "nocturne"}'::jsonb,
    'pages', jsonb_build_object('de', pg_temp.page('eins'))) || changes;
$$;
/** What a call says: its error, or 'ok'. */
create function pg_temp.said(call text) returns text language plpgsql as $$
begin
  execute 'select ' || call;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;

/** The version a page was made with, and `more` changes later: versions do not start at 1. */
create temporary table began (slug text primary key, version integer);
create function pg_temp.begin(page text) returns void language sql as $$ insert into began select p.slug, p.version from public.prepared_pages p where p.slug = page; $$;
create function pg_temp.v(page text, more integer default 0) returns integer language sql as $$ select b.version + more from began b where b.slug = page; $$;
create function pg_temp.version(more integer, page text) returns jsonb language sql as $$ select to_jsonb(pg_temp.v(page, more)); $$;

-- ── 1–2 Shape and rights ────────────────────────────────────────────────────────────────────
select ok(c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid), '1 ' || c.relname || ': RLS on, no policy')
  from pg_class c where c.oid in ('public.prepared_pages'::regclass, 'public.prepared_invites'::regclass);
select ok(not has_table_privilege(r, t, p), '1 ' || r || ' may not ' || p || ' ' || t)
  from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array['public.prepared_pages', 'public.prepared_invites']) t
  cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p;
select is_empty($$ select column_name from information_schema.columns where table_schema = 'public' and table_name = 'prepared_invites' and column_name ~ '^(email|address|mail)$' $$, '1 no plain address');
create temporary table calls as select p.oid::regprocedure::text as f, p.proname::text as name, p.oid from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(admin_|queue_)?prepared_';
select is((select count(*)::int from calls where name like 'admin\_%'), 11, '2 eleven functions for the team');
select ok(has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute'), '2 signed-in accounts only: ' || f) from calls where name like 'admin\_%';
select ok(has_function_privilege('service_role', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute')
  and not has_function_privilege('anon', oid, 'execute'), '2 the server only: ' || f) from calls where name in ('prepared_page', 'prepared_claim', 'queue_prepared_orphans');
select ok(not has_function_privilege(r, oid, 'execute'), '2 nobody: ' || r || ' ' || f) from calls cross join unnest(array['anon', 'authenticated', 'service_role']) r
  where name in ('prepared_row', 'prepared_documents');
select is((select count(*)::int from calls), 16, '2 and every one of them was looked at: eleven, three for the server, two of the file''s own');
select ok(bool_and('search_path=""' = any (p.proconfig)), '2 an empty search_path everywhere') from pg_proc p join calls c on c.oid = p.oid;

-- ── 3 Who may do what (ADR 0016) ────────────────────────────────────────────────────────────
create function pg_temp.may(who text, call text) returns boolean language plpgsql as $$
begin
  perform pg_temp.act(who);
  execute 'select ' || call;
  return true;
exception when insufficient_privilege then return false;
when others then return true;
end;
$$;
create temporary table rights (call text, least text);
insert into rights values
  ('public.admin_prepared_pages()', 'viewer'), ('public.admin_prepared_page(''none'')', 'viewer'),
  ('public.admin_prepared_create(''{}'', ''new'')', 'editor'), ('public.admin_prepared_save(''none'', 1, ''{}'')', 'editor'),
  ('public.admin_prepared_status(''none'', 1, ''ready'')', 'admin'), ('public.admin_prepared_verify(''none'', 1, true)', 'admin'),
  ('public.admin_prepared_invite(''none'', ''x'')', 'admin'), ('public.admin_prepared_uninvite(''none'', gen_random_uuid())', 'admin'),
  ('public.admin_prepared_publish(''none'', 1, ''{}'')', 'admin'), ('public.admin_prepared_unpublish(''none'')', 'admin'),
  ('public.admin_prepared_delete(''none'')', 'admin');
select is((select count(*)::int from rights), 11, '3 every one is checked');
select is(pg_temp.may(w.who, r.call), w.rank >= (case r.least when 'viewer' then 1 when 'editor' then 2 else 3 end), '3 ' || w.who || ': ' || r.call)
  from rights r cross join (values ('creator', 0), ('viewer', 1), ('editor', 2), ('admin', 3), ('owner', 4)) w(who, rank);

-- ── 4 Creating ──────────────────────────────────────────────────────────────────────────────
select pg_temp.act('editor');
select is(public.admin_prepared_create(pg_temp.draft('{"verified": true}')) - array['createdBy', 'updatedAt', 'updatedBy', 'theme', 'pages', 'name', 'version'],
  '{"slug": "mila-k3x9", "username": "mila-koch", "status": "draft", "verified": false, "changed": true, "whole": true, "published": null, "invites": []}'::jsonb,
  '4 made by an editor: a draft, and no badge from somebody who may not give it');
select pg_temp.begin('mila-k3x9');
select is(pg_temp.v('mila-k3x9'), extract(epoch from now() - timestamptz '2026-01-01 00:00:00+00')::integer,
  '4 its version starts at the second it was made: a link used again never comes back to an old version');
select is(pg_temp.said('public.admin_prepared_create(pg_temp.draft())'), 'P0001 linkyo:slugTaken', '4 the address is taken');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "other-page", "invites": ["x"]}')) $$), '42501 linkyo:forbidden', '4 an editor may not invite');
select pg_temp.act('admin');
select is(pg_temp.said(format('public.admin_prepared_create(pg_temp.draft(%L))', '{"slug": "other-page"}'::jsonb || c)), 'P0001 linkyo:invalid', '4 refused: ' || c::text)
  from unnest(array['{"slug": "No"}', '{"slug": "-a-"}', '{"slug": null}', '{"username": "Mila"}', '{"username": "a"}', '{"username": null}', '{"theme": null}', '{"theme": []}', '{"pages": {}}', '{"pages": []}',
    '{"pages": {"fr": {"profile": {}, "blocks": []}}}', '{"pages": {"de": {"profile": {}}}}', '{"pages": {"de": 1}}', '{"name": "Mila"}', '{"name": {"fr": "Mila"}}', '{"invites": "x"}', '{"invites": ["mila@example.com"]}']::jsonb[]) c;
select is(pg_temp.said('public.admin_prepared_create(null)'), 'P0001 linkyo:invalid', '4 refused: null');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "other-page"}'), 'elsewhere') $$), 'P0001 linkyo:invalid', '4 refused: an origin nobody knows');
select is(pg_temp.said(format('public.admin_prepared_create(pg_temp.draft(%L))', jsonb_build_object('slug', 'big-page', 'theme', jsonb_build_object('x', repeat('a', 1000001))))), 'P0001 linkyo:invalid', '4 refused: over a megabyte');
select is(jsonb_array_length(public.admin_prepared_create(pg_temp.draft(jsonb_build_object('slug', 'nora-import', 'username', 'nora-lind', 'verified', true,
  'invites', jsonb_build_array(pg_temp.hash('nora@example.com'), pg_temp.hash('nora@example.com')))), 'import') -> 'invites'), 1, '4 an import with an invite, counted once');
select is((select verified from public.prepared_pages where slug = 'nora-import'), true, '4 an admin may give the badge');
select pg_temp.begin('nora-import');
select results_eq($$ select action, target, actor from public.audit_log where action like 'page.%' order by id $$,
  $$ values ('page.create', 'mila-k3x9', 'pp-editor@example.com'), ('page.import', 'nora-import', 'pp-admin@example.com') $$, '4 the log');

-- ── 5 Reading ───────────────────────────────────────────────────────────────────────────────
select pg_temp.act('viewer');
select is(jsonb_array_length(public.admin_prepared_pages()), 2, '5 the whole list');
select is((select r -> 'pages' from jsonb_array_elements(public.admin_prepared_pages()) r where r ->> 'slug' = 'mila-k3x9'),
  '{"de": {"profile": {"displayName": "eins"}, "blocks": []}}'::jsonb, '5 the list has no blocks');
select is(public.admin_prepared_page('mila-k3x9') -> 'pages', jsonb_build_object('de', pg_temp.page('eins')), '5 one page has everything');
select is(public.admin_prepared_page('nobody'), null, '5 none');
select ok(position('nora@' in public.admin_prepared_pages()::text) = 0 and position(pg_temp.hash('nora@example.com') in public.admin_prepared_pages()::text) = 0, '5 neither address nor hash leaves the database');

-- ── 6 Saving ────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('editor');
select is(public.admin_prepared_save('mila-k3x9', pg_temp.v('mila-k3x9'), jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page('zwei')))) -> 'version', pg_temp.version(1, 'mila-k3x9'), '6 saved');
select is(pg_temp.said($$ public.admin_prepared_save('mila-k3x9', pg_temp.v('mila-k3x9'), '{"theme": {"template": "pulse"}}') $$), 'P0001 linkyo:conflict', '6 an older version is refused');
select is((select theme ->> 'template' from public.prepared_pages where slug = 'mila-k3x9'), 'nocturne', '6 and nothing changed');
select is(pg_temp.said('public.admin_prepared_save(''mila-k3x9'', pg_temp.v(''mila-k3x9'', 1), ' || quote_nullable(c) || ')'), 'P0001 linkyo:invalid', '6 refused: ' || coalesce(c, 'null'))
  from unnest(array['{"slug": "x"}', '{"verified": true}', '{"status": "ready"}', '[]', '1', null, '{"pages": {}}', '{"username": "A"}', '{"theme": null}', '{"pages": {"de": {"profile": {}}}}']) c;
select is(pg_temp.said($$ public.admin_prepared_save('nobody', 1, '{}') $$), 'P0001 linkyo:notFound', '6 no such page');
select is((select count(*)::int from public.audit_log where action = 'page.edit'), 1, '6 one entry');
select is(public.admin_prepared_save('mila-k3x9', pg_temp.v('mila-k3x9', 1), '{"theme": {"template": "pulse"}}') -> 'version', pg_temp.version(2, 'mila-k3x9'), '6 saved again');
select is((select count(*)::int from public.audit_log where action = 'page.edit'), 1, '6 still one within 15 minutes');
-- A save whose answer got lost is sent again: the same member, the same change, from the same version.
create function pg_temp.pulse(who text, more integer, theme text) returns text language sql as $$
  select pg_temp.act(who);
  select pg_temp.said(format('public.admin_prepared_save(''mila-k3x9'', %s, %L)', pg_temp.v('mila-k3x9', more), jsonb_build_object('theme', jsonb_build_object('template', theme))));
$$;
select is(public.admin_prepared_save('mila-k3x9', pg_temp.v('mila-k3x9', 1), '{"theme": {"template": "pulse"}}'),
  (select jsonb_build_object('version', p.version, 'status', p.status, 'updatedAt', p.updated_at) from public.prepared_pages p where p.slug = 'mila-k3x9'), '6 the same save once more is answered as the first one');
select is((select version from public.prepared_pages where slug = 'mila-k3x9'), pg_temp.v('mila-k3x9', 2), '6 and writes nothing');
select is(pg_temp.pulse(who, more, theme), 'P0001 linkyo:conflict', '6 but not ' || what)
  from (values ('editor', 1, 'daylight', 'another change'), ('admin', 1, 'pulse', 'the same one by somebody else'), ('editor', 0, 'pulse', 'from an older version')) x(who, more, theme, what);
select pg_temp.act('editor');
select is(public.admin_prepared_save('mila-k3x9', pg_temp.v('mila-k3x9', 2), jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page('zwei'), 'en', pg_temp.page('two')))) -> 'version', pg_temp.version(3, 'mila-k3x9'), '6 a language more');
select is((select count(*)::int from public.audit_log where action = 'page.language'), 1, '6 which the log names');
select is(pg_temp.pulse('editor', 1, 'pulse'), 'P0001 linkyo:conflict', '6 nor with another save in between');

-- What a save does not touch counts in full too, however small the database packs it.
select is(pg_temp.said(format('public.admin_prepared_create(pg_temp.draft(%L))', jsonb_build_object('slug', 'big-page', 'username', 'big-page', 'theme', jsonb_build_object('x', repeat('a', 900000))))), 'ok', '6 under a megabyte');
select is(pg_temp.said(format('public.admin_prepared_save(''big-page'', (select version from public.prepared_pages where slug = ''big-page''), %L)',
  jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page(repeat('b', 100000)))))), 'P0001 linkyo:invalid', '6 over it, half in one save and half in the next');
delete from public.prepared_pages where slug = 'big-page';

-- ── 7 Approving, inviting, publishing ───────────────────────────────────────────────────────
select pg_temp.act('admin');
create function pg_temp.online() returns text language sql as $$
  select pg_temp.said(format('public.admin_prepared_publish(%L, %s, %L)', p.slug, p.version, p.pages)) from public.prepared_pages p where p.slug = 'mila-k3x9';
$$;
select is(pg_temp.online(), 'P0001 linkyo:notReady', '7 not approved');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', pg_temp.v('mila-k3x9', 2), 'ready') $$), 'P0001 linkyo:conflict', '7 nobody approves a version they have not seen');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', null, 'ready') $$), 'P0001 linkyo:conflict', '7 nor without saying which');
select is((select status from public.prepared_pages where slug = 'mila-k3x9'), 'draft', '7 and it stays a draft');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', pg_temp.v('mila-k3x9', 3), 'ready') $$), 'ok', '7 approved');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', pg_temp.v('mila-k3x9', 3), 'ready') $$), 'ok', '7 twice is no error');
select is((select count(*)::int from public.audit_log where action = 'page.ready'), 1, '7 and one entry');
select is(pg_temp.said($$ public.admin_prepared_status('nobody', 1, 'ready') $$), 'P0001 linkyo:notFound', '7 no such page');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', pg_temp.v('mila-k3x9', 3), 'published') $$), 'P0001 linkyo:invalid', '7 no such status');
select is(pg_temp.said(format('public.admin_prepared_invite(''mila-k3x9'', %L)', pg_temp.hash('mila@example.com'))), 'ok', '7 invited');
select is(pg_temp.said(format('public.admin_prepared_invite(''mila-k3x9'', %L)', pg_temp.hash('mila@example.com'))), 'P0001 linkyo:alreadyDone', '7 once');
select is(pg_temp.said($$ public.admin_prepared_invite('mila-k3x9', 'mila@example.com') $$), 'P0001 linkyo:invalid', '7 never an address');
select is(public.prepared_page('mila-k3x9'), null, '7 not online yet');
select is(public.prepared_claim('mila-k3x9', pg_temp.hash('mila@example.com'), 'mila-koch') ->> 'kind', 'none', '7 nor to be taken over');
insert into auth.users (id, aud, role, email, raw_user_meta_data) values ('00000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'pp-first@example.com', '{"username":"mila-koch"}');
select is(pg_temp.online(), 'P0001 linkyo:usernameTaken', '7 somebody has the name');
delete from auth.users where email = 'pp-first@example.com';
update public.profiles set username = 'mila-koch' where id = '00000000-0000-4000-8000-0000000000a1';
select is(pg_temp.online(), 'P0001 linkyo:usernameTaken', '7 also when it is the member''s own account');
update public.profiles set username = 'pp-admin' where id = '00000000-0000-4000-8000-0000000000a1';
select is(pg_temp.said(format('public.admin_prepared_publish(''mila-k3x9'', pg_temp.v(''mila-k3x9'', 3), %L)', c)), 'P0001 linkyo:invalid', '7 other languages than the page: ' || c)
  from unnest(array['{}', '{"de": {"profile": {}, "blocks": []}}']) c;
select is(pg_temp.said($$ public.admin_prepared_publish('mila-k3x9', pg_temp.v('mila-k3x9', 2), '{}') $$), 'P0001 linkyo:conflict', '7 an older version');
select is(pg_temp.online(), 'ok', '7 online');
select results_eq($$ select status, changed, version, published ->> 'username', published_by is not null from public.prepared_pages where slug = 'mila-k3x9' $$,
  $$ values ('draft', false, pg_temp.v('mila-k3x9', 3), 'mila-koch', true) $$, '7 the next version wants a new approval');
select is(public.prepared_page('mila-k3x9') - 'pages', '{"slug": "mila-k3x9", "username": "mila-koch", "name": {"de": "Mila Koch"}, "theme": {"template": "pulse"}, "verified": false, "invited": true}'::jsonb, '7 what the page shows');
select is(public.admin_prepared_page('mila-k3x9') -> 'published' -> 'locales', '["de", "en"]'::jsonb, '7 the console knows its languages');
select is(public.admin_prepared_save('mila-k3x9', pg_temp.v('mila-k3x9', 3), jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page('drei')))) -> 'version', pg_temp.version(4, 'mila-k3x9'), '7 the working copy goes on');
select is(public.prepared_page('mila-k3x9') -> 'pages' -> 'de', pg_temp.page('zwei'), '7 and what is online stays');
select is(public.admin_prepared_page('mila-k3x9') -> 'changed', 'true'::jsonb, '7 which the console says');
select public.admin_prepared_status('nora-import', pg_temp.v('nora-import'), 'ready');
update public.prepared_pages set username = 'mila-koch' where slug = 'nora-import';
select is(pg_temp.said(format('public.admin_prepared_publish(''nora-import'', pg_temp.v(''nora-import''), %L)', (select pages from public.prepared_pages where slug = 'nora-import'))), 'P0001 linkyo:usernameTaken', '7 two pages online never promise one address');
update public.prepared_pages set username = 'nora-lind' where slug = 'nora-import';
select is(public.admin_prepared_publish('nora-import', pg_temp.v('nora-import'), jsonb_build_object('de', pg_temp.page('lasting'))) -> 'version', pg_temp.version(1, 'nora-import'), '7 lasting addresses become the working copy');

-- ── 8 Taking over ───────────────────────────────────────────────────────────────────────────
create function pg_temp.claim(invite text, address text, wanted text default '') returns text language sql as $$
  select concat_ws(' ', c ->> 'kind', c ->> 'slug') from public.prepared_claim(invite, pg_temp.hash(address), wanted) c;
$$;
select is(pg_temp.claim('mila-k3x9', 'mila@example.com'), 'match mila-k3x9', '8 the invited address with its link');
select is(pg_temp.claim(null, 'mila@example.com'), 'match mila-k3x9', '8 and without it');
select is(pg_temp.claim('mila-k3x9', 'other@example.com'), 'mismatch', '8 the link with another address');
select is(pg_temp.claim('nobody', 'other@example.com'), 'none', '8 a link nobody knows');
select is(pg_temp.claim(null, 'other@example.com', ' Mila-Koch '), 'reserved', '8 the name of a page made for somebody');
select is(pg_temp.claim(null, 'other@example.com', 'someone'), 'none', '8 anybody else');
select public.admin_prepared_invite('nora-import', pg_temp.hash('mila@example.com'));
select is(pg_temp.claim('nora-import', 'mila@example.com'), 'match nora-import', '8 invited twice: the link decides');
update public.prepared_pages set created_at = now() - interval '1 day' where slug = 'nora-import';
select is(pg_temp.claim(null, 'mila@example.com'), 'match nora-import', '8 and without a link the page made first');
update public.prepared_pages set published_at = now() + interval '1 hour' where slug = 'nora-import';
select is(pg_temp.claim(null, 'mila@example.com'), 'match nora-import', '8 also when it goes online once more');
select is(pg_temp.said(format('public.admin_prepared_uninvite(''mila-k3x9'', %L)', (select id from public.prepared_invites where slug = 'mila-k3x9'))), 'ok', '8 an invite taken back');
select is(pg_temp.claim('mila-k3x9', 'mila@example.com'), 'mismatch', '8 counts at once');
select is(pg_temp.claim(null, 'other@example.com', 'mila-koch'), 'none', '8 without invites the name is free');
select is(pg_temp.said($$ public.admin_prepared_uninvite('mila-k3x9', gen_random_uuid()) $$), 'P0001 linkyo:notFound', '8 no such invite');

-- ── 9 The approval and the badge ────────────────────────────────────────────────────────────
select is(public.admin_prepared_create(pg_temp.draft('{"slug": "lena-q7w2", "username": "lena-marsch"}')) -> 'verified', 'false'::jsonb, '9 an admin who says nothing about the badge gives none');
select is(public.admin_prepared_create(pg_temp.draft(c)) -> 'verified', 'false'::jsonb, '9 nor with ' || c::text)
  from unnest(array['{"slug": "lena-null", "verified": null}', '{"slug": "lena-text", "verified": "true"}']::jsonb[]) c;
select pg_temp.begin('lena-q7w2');
create function pg_temp.stands(more integer, status text) returns jsonb language sql as $$ select jsonb_build_object('version', pg_temp.v('lena-q7w2', more), 'status', status); $$;
select public.admin_prepared_status('lena-q7w2', pg_temp.v('lena-q7w2'), 'ready');
select is(public.admin_prepared_save('lena-q7w2', pg_temp.v('lena-q7w2'), '{"theme": {"template": "pulse"}}') - 'updatedAt', pg_temp.stands(1, 'ready'), '9 changed by somebody who may publish, it stays approved');
select pg_temp.act('editor');
select is(public.admin_prepared_save('lena-q7w2', pg_temp.v('lena-q7w2', 1), '{"theme": {"template": "nocturne"}}') - 'updatedAt', pg_temp.stands(2, 'draft'), '9 changed by an editor, it wants a new approval');
select is(public.admin_prepared_save('lena-q7w2', pg_temp.v('lena-q7w2', 2), '{"theme": {"template": "pulse"}}') - 'updatedAt', pg_temp.stands(3, 'draft'), '9 a draft stays one');
select is((select count(*)::int from public.audit_log where action = 'page.draft' and target = 'lena-q7w2'), 1, '9 and the log says so once');
select pg_temp.act('admin');
select is(pg_temp.said($$ public.admin_prepared_verify('lena-q7w2', pg_temp.v('lena-q7w2', 2), true) $$), 'P0001 linkyo:conflict', '9 nobody gives the badge to a version they have not seen');
select is(public.admin_prepared_page('lena-q7w2') -> 'verified', 'false'::jsonb, '9 and none was given');
select is(public.admin_prepared_verify('lena-q7w2', pg_temp.v('lena-q7w2', 3), true), jsonb_build_object('version', pg_temp.v('lena-q7w2', 4)), '9 the badge is a new version');
select is(public.admin_prepared_verify('lena-q7w2', pg_temp.v('lena-q7w2', 4), true), jsonb_build_object('version', pg_temp.v('lena-q7w2', 4)), '9 twice is one');
select is(pg_temp.said($$ public.admin_prepared_verify('lena-q7w2', pg_temp.v('lena-q7w2', 3), true) $$), 'P0001 linkyo:conflict', '9 also when it stands as wanted: the page is another one than they saw');
select is(pg_temp.said($$ public.admin_prepared_verify('lena-q7w2', null, false) $$), 'P0001 linkyo:conflict', '9 nor without saying which');
select pg_temp.act('editor');
select is(pg_temp.said($$ public.admin_prepared_save('lena-q7w2', pg_temp.v('lena-q7w2', 3), '{"theme": {"template": "pulse"}}') $$), 'P0001 linkyo:conflict', '9 the save before it is not the badge''s version');
select pg_temp.act('admin');
select is(pg_temp.said($$ public.admin_prepared_verify('nobody', 1, true) $$), 'P0001 linkyo:notFound', '9 no such page');
select is(pg_temp.said($$ public.admin_prepared_verify('lena-q7w2', pg_temp.v('lena-q7w2', 4), null) $$), 'P0001 linkyo:invalid', '9 yes or no');
select public.admin_prepared_status('lena-q7w2', pg_temp.v('lena-q7w2', 4), 'ready');
select is(pg_temp.said($$ public.admin_prepared_publish('lena-q7w2', pg_temp.v('lena-q7w2', 3), (select pages from public.prepared_pages where slug = 'lena-q7w2')) $$), 'P0001 linkyo:conflict', '9 who has not seen the badge does not publish it');
select is(pg_temp.said($$ public.admin_prepared_publish('lena-q7w2', pg_temp.v('lena-q7w2', 4), (select pages from public.prepared_pages where slug = 'lena-q7w2')) $$), 'ok', '9 who has seen it does');
select is(public.prepared_page('lena-q7w2') -> 'verified', 'true'::jsonb, '9 and it is online');
select public.admin_prepared_delete(s) from unnest(array['lena-q7w2', 'lena-null', 'lena-text']) s;

-- ── 10 Pictures ─────────────────────────────────────────────────────────────────────────────
create function pg_temp.puts(who text, bucket text, path text) returns text language plpgsql as $$
begin
  perform pg_temp.act(who);
  set local role authenticated;
  insert into storage.objects (bucket_id, name) values (bucket, path);
  reset role;
  return 'ok';
exception when insufficient_privilege then
  reset role;
  return 'refused';
end;
$$;
select is(pg_temp.puts(w, 'media', 'prepared/mila-k3x9/2026/' || w || '.webp'), case when w in ('owner', 'admin', 'editor') then 'ok' else 'refused' end, '10 a picture of the page: ' || w)
  from unnest(array['owner', 'admin', 'editor', 'viewer', 'creator']) w;
select is(pg_temp.puts('editor', b, n), 'refused', '10 nowhere else: ' || b || '/' || n)
  from (values ('media', 'prepared.webp'), ('media', 'prepared/a.webp'), ('media', 'prepared//a.webp'), ('media', 'prepared/MILA/2026/a.webp'), ('media', 'prepared/-mila/a.webp'), ('media', 'mila-k3x9/2026/a.webp'), ('media', '00000000-0000-4000-8000-0000000000b1/2026/a.webp'), ('briefing', 'prepared/mila-k3x9/2026/a.webp')) x(b, n);
select ok(not exists (select 1 from pg_policy p where p.polrelid = 'storage.objects'::regclass and p.polcmd <> 'a'
  and concat(pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) ~ '''prepared'''), '10 nobody changes, reads through the table or deletes there with a browser''s rights');

-- ── 11 Pictures without a page ──────────────────────────────────────────────────────────────
delete from public.storage_purge;
create function pg_temp.file(path text, age interval, moved interval default null) returns void language sql as $$
  insert into storage.objects (bucket_id, name, created_at, updated_at) values ('media', path, now() - age, now() - coalesce(moved, age));
$$;
select pg_temp.file(path, age::interval, moved::interval) from (values
  ('prepared/gone-a1b2/2026/a.webp', '3 days', null), ('prepared/gone-a1b2/2026/b.webp', '2 days', null), ('prepared/half-c3d4/2026/a.webp', '25 hours', null),
  ('prepared/fresh-e5f6/2026/a.webp', '9 days', null), ('prepared/fresh-e5f6/2026/b.webp', '1 hour', null), ('prepared/touched-g7h8/2026/a.webp', '9 days', '1 hour'),
  ('prepared/nora-import/2026/a.webp', '9 days', null), ('prepared/waits-i9j0/2026/a.webp', '9 days', null),
  ('prepared//2026/a.webp', '9 days', null), ('prepared/UPPER/2026/a.webp', '9 days', null), ('prepared/loose.webp', '9 days', null), ('gone-a1b2/2026/a.webp', '9 days', null)) x(path, age, moved);
insert into storage.objects (bucket_id, name, created_at, updated_at) values ('briefing', 'prepared/other-bucket/2026/a.webp', now() - interval '9 days', now() - interval '9 days');
insert into public.storage_purge (bucket, prefix) values ('media', 'prepared/waits-i9j0/');
select is(public.queue_prepared_orphans(n), 0, '11 none when none are asked for: ' || coalesce(n::text, 'null')) from unnest(array[0, -1, null]) n;
select is(public.queue_prepared_orphans(1), 1, '11 as many as asked for');
select results_eq($$ select bucket, prefix from public.storage_purge order by id $$, $$ values ('media', 'prepared/waits-i9j0/'), ('media', 'prepared/gone-a1b2/') $$, '11 the oldest first');
select is(public.queue_prepared_orphans(100), 1, '11 then the rest');
select results_eq($$ select prefix from public.storage_purge order by id offset 2 $$, $$ values ('prepared/half-c3d4/') $$,
  '11 never the folder of a page, one with a picture of today, one that waits already, nor a path that is no link');
select is(public.queue_prepared_orphans(100), 0, '11 and once');
select pg_temp.act('editor');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "gone-a1b2", "username": "somebody-new"}')) $$), 'P0001 linkyo:slugTaken', '11 no page gets a link whose pictures still wait for their removal');
delete from public.storage_purge;
insert into public.storage_purge (bucket, prefix) values ('media', 'prepared/gone-a1b2-more/'), ('briefing', 'prepared/gone-a1b2/');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "gone-a1b2", "username": "somebody-new"}')) $$), 'ok', '11 it does once they are gone');
select pg_temp.act('admin');
delete from public.storage_purge;
select public.admin_prepared_delete('gone-a1b2');
select results_eq($$ select bucket, prefix, due_at = now() + interval '15 minutes' from public.storage_purge $$, $$ values ('media', 'prepared/gone-a1b2/', true) $$,
  '11 a deleted page puts its folder into the queue itself, for later: the server removes it now');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "gone-a1b2", "username": "somebody-new"}')) $$), 'P0001 linkyo:slugTaken', '11 and until then nobody gets its link');
delete from public.storage_purge;
/** A draft with these pictures, one a block. */
create function pg_temp.pictured(slug text, pictures text[]) returns jsonb language sql as $$
  select pg_temp.draft(jsonb_build_object('slug', slug, 'username', 'pictured-one', 'pages', jsonb_build_object('de', pg_temp.page('x'), 'ar', jsonb_build_object('profile', '{}'::jsonb,
    'blocks', (select jsonb_agg(jsonb_build_object('id', p, 'src', 'https://abcd.supabase.co/storage/v1/object/public/media/' || p)) from unnest(pictures) p)))));
$$;
select pg_temp.file('prepared/half-k1l2/2026/' || f, '2 days') from unnest(array['a.webp', 'b.webp']) f;
select is(pg_temp.said(format('public.admin_prepared_create(pg_temp.pictured(%L, %L))', slug, pictures)), said, '11 ' || what) from (values
  ('half-k1l2', '{prepared/half-k1l2/2026/a.webp,prepared/half-k1l2/2026/gone.webp}', 'P0001 linkyo:slugTaken', 'a page whose pictures were removed before it came needs another link'),
  ('half-k1l2', '{prepared/half-k1l2/2026/gone.webp?width=400}', 'P0001 linkyo:slugTaken', 'also when the address says more than the file'),
  ('half-.*k1', '{prepared/half-k1l2/2026/gone.webp}', 'P0001 linkyo:invalid', 'a link that is none stays one'),
  ('half-k1l2', '{prepared/half-k1l2/2026/a.webp,prepared/half-k1l2/2026/b.webp?v=2,prepared/half-k1l2-more/2026/gone.webp,00000000-0000-4000-8000-0000000000b1/2026/gone.webp}', 'ok',
    'it comes with its own there; what lies elsewhere is not its business')) x(slug, pictures, said, what);
select public.admin_prepared_delete('half-k1l2');

-- ── 12 Five hundred pages ───────────────────────────────────────────────────────────────────
insert into public.prepared_pages (slug, username, theme, pages) select 'many-' || n, 'many-' || n, '{}', jsonb_build_object('de', pg_temp.page('x')) from generate_series(1, 498) n;
select is((select count(*)::int from public.prepared_pages), 500, '12 five hundred');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "one-more", "username": "one-more"}')) $$), 'P0001 linkyo:limit', '12 and no more');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft()) $$), 'P0001 linkyo:slugTaken', '12 a link that is taken still says so');
select public.admin_prepared_delete('many-1');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "one-more", "username": "one-more"}')) $$), 'ok', '12 one gone, one made');
delete from public.prepared_pages where slug like 'many-%' or slug = 'one-more';

-- ── 13 Offline, gone ────────────────────────────────────────────────────────────────────────
select pg_temp.act('admin');
select is(pg_temp.said($$ public.admin_prepared_unpublish('nora-import') $$), 'ok', '13 offline');
select is(public.prepared_page('nora-import'), null, '13 the link leads nowhere');
select is(pg_temp.claim(null, 'nora@example.com'), 'none', '13 nobody takes it over');
select is(pg_temp.said($$ public.admin_prepared_unpublish('nora-import') $$), 'ok', '13 twice is no error');
select is((select count(*)::int from public.audit_log where action = 'page.unpublish'), 1, '13 and one entry');
select is(pg_temp.said($$ public.admin_prepared_delete('nora-import') $$), 'ok', '13 deleted');
select is((select count(*)::int from public.prepared_invites where slug = 'nora-import'), 0, '13 with its invites');
select is(pg_temp.said($$ public.admin_prepared_delete('nora-import') $$), 'P0001 linkyo:notFound', '13 once');
insert into public.prepared_invites (slug, email_sha256) select 'mila-k3x9', pg_temp.hash('n' || n) from generate_series(1, 20) n;
select is(pg_temp.said(format('public.admin_prepared_invite(''mila-k3x9'', %L)', pg_temp.hash('n21'))), 'P0001 linkyo:limit', '13 twenty invites at most');
delete from auth.users where email in ('pp-admin@example.com', 'pp-editor@example.com');
select results_eq($$ select slug, created_by is null, published_by is null from public.prepared_pages $$, $$ values ('mila-k3x9', true, true) $$, '13 a page stays when a member goes');

select * from finish();
rollback;
