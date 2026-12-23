-- The activity log, page by page (20261228100000_activity_pages.sql). Eight entries of its own; all of it in one
-- rolled-back transaction.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'ap-owner@example.com', '{"username":"ap-owner"}'),
  ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ap-admin@example.com', '{"username":"ap-admin"}'),
  ('00000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'ap-editor@example.com', '{"username":"ap-editor"}'),
  ('00000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'ap-viewer@example.com', '{"username":"ap-viewer"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ap-kalle@example.com', '{"username":"ap-kalle"}');
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u
  where u.email ~ '^ap-(owner|admin|editor|viewer)@';
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'ap-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
/** What a page names, in the order it gives them. */
create function pg_temp.targets(page jsonb) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'target' order by n), '{}') from jsonb_array_elements(page -> 'rows') with ordinality r(e, n);
$$;

delete from public.audit_log;
create function pg_temp.entry(wanted text, action text, who text default 'owner', about text default null) returns void language sql as $$
  insert into public.audit_log (actor_id, actor, action, target_id, target, details)
    select u.id, u.email, action, (select a.id from auth.users a where a.email = 'ap-' || about || '@example.com'), wanted, '{"n": 1}'
    from auth.users u where u.email = 'ap-' || who || '@example.com';
$$;
select pg_temp.entry('cust-1', 'customer.note');
select pg_temp.entry('cust-2', 'customer.note', 'owner', 'kalle');
select pg_temp.entry('cust-3', 'customer.note');
select pg_temp.entry('cust-4', 'customer.note', 'owner', 'kalle');
select pg_temp.entry('cust-5', 'customer.note');
select pg_temp.entry('LY-1', 'booking.cancel');
select pg_temp.entry('100%-rabatt', 'order.refund', 'admin');
select pg_temp.entry('Mila_Page', 'moderation.hide');

-- ── 1–2 Rights and shape ────────────────────────────────────────────────────────────────────
select ok(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('service_role', f, 'execute'), '1 for signed-in accounts only')
  from (select 'public.admin_activity_page(bigint, text[], text, text[], uuid, integer)'::regprocedure as f) x;
select ok(p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig), '1 stable, security definer, empty search_path')
  from pg_proc p where p.oid = 'public.admin_activity_page(bigint, text[], text, text[], uuid, integer)'::regprocedure;
select pg_temp.act('kalle');
select is(pg_temp.error_of('select public.admin_activity_page()'), '42501 linkyo:forbidden', '2 a customer is refused');
create function pg_temp.answered(who text) returns text language plpgsql as $$
begin
  perform pg_temp.act(who);
  return extensions.is(pg_temp.error_of('select public.admin_activity_page()'), 'none', '2 answered: ' || who);
end;
$$;
select pg_temp.answered(w) from unnest(array['owner', 'admin', 'editor', 'viewer']) w;

-- ── 3–5 Pages ───────────────────────────────────────────────────────────────────────────────
select pg_temp.act('owner');
create temporary table pages (n integer primary key, page jsonb);
insert into pages select 1, public.admin_activity_page(max_rows => 3);
insert into pages select 2, public.admin_activity_page(before_id => (page ->> 'next')::bigint, max_rows => 3) from pages where n = 1;
insert into pages select 3, public.admin_activity_page(before_id => (page ->> 'next')::bigint, max_rows => 3) from pages where n = 2;
select is(pg_temp.targets(page), '{Mila_Page,100%-rabatt,LY-1}'::text[], '3 the newest three, newest first') from pages where n = 1;
select is(jsonb_typeof(page -> 'next'), 'string', '3 and where the next page starts, as text') from pages where n = 1;
select is(pg_temp.targets(page), '{cust-5,cust-4,cust-3}'::text[], '4 the three before them') from pages where n = 2;
select is(pg_temp.targets(page), '{cust-2,cust-1}'::text[], '4 the last two') from pages where n = 3;
select is(page -> 'next', 'null'::jsonb, '4 and nothing after them') from pages where n = 3;
select is((select array_agg(e ->> 'id' order by p.n, r.n) from pages p, jsonb_array_elements(p.page -> 'rows') with ordinality r(e, n)),
  (select array_agg(l.id::text order by l.id desc) from public.audit_log l), '4 together every entry, each once');
select is(public.admin_activity_page(max_rows => 8) -> 'next', 'null'::jsonb, '4 a full page that is the whole log has none after it');
savepoint added;
select pg_temp.entry('cust-new', 'customer.note');
select is(public.admin_activity_page(before_id => (first.page ->> 'next')::bigint, max_rows => 3), second.page, '5 a new entry does not move the second page')
  from pages first, pages second where first.n = 1 and second.n = 2;
rollback to added;

-- ── 6 How many ──────────────────────────────────────────────────────────────────────────────
savepoint many;
select pg_temp.entry('more-' || n, 'customer.note') from generate_series(1, 120) n;
select is(jsonb_array_length(public.admin_activity_page(max_rows => asked) -> 'rows'), given, '6 asked for ' || coalesce(asked::text, 'null'))
  from (values (0, 1), (-5, 1), (null, 50), (100, 100), (1000, 100)) x(asked, given);
select is(jsonb_array_length(public.admin_activity_page() -> 'rows'), 50, '6 asked for nothing');
rollback to many;

-- ── 7–10 Kinds, the search, one account ─────────────────────────────────────────────────────
select is(pg_temp.targets(public.admin_activity_page(kinds => array['order.%', 'moderation.%'])), '{Mila_Page,100%-rabatt}'::text[], '7 two kinds');
select is(pg_temp.targets(public.admin_activity_page(kinds => array['customer.note'], max_rows => 2)), '{cust-5,cust-4}'::text[], '7 one action by its name');
select is(pg_temp.targets(public.admin_activity_page(kinds => array[]::text[])), '{}'::text[], '7 no kind, no entry');
select is(pg_temp.targets(public.admin_activity_page(search_text => wanted)), found, '8 looked for: "' || wanted || '"')
  from (values (' MILA ', '{Mila_Page}'::text[]), ('%', '{100%-rabatt}'), ('_', '{Mila_Page}'), ('ap-admin', '{100%-rabatt}'), ('\', '{}'),
    ('   ', '{Mila_Page,100%-rabatt,LY-1,cust-5,cust-4,cust-3,cust-2,cust-1}')) x(wanted, found);
select is(pg_temp.targets(public.admin_activity_page(search_text => 'omar', actors => array['ap-admin@example.com'])), '{100%-rabatt}'::text[], '9 a member found by name');
select is(pg_temp.targets(public.admin_activity_page(actors => array['ap-admin@example.com'], max_rows => 2)), '{Mila_Page,100%-rabatt}'::text[], '9 addresses without a search say nothing');
select is(pg_temp.targets(public.admin_activity_page(about_id => (select id from auth.users where email = 'ap-kalle@example.com'))), '{cust-4,cust-2}'::text[], '10 one account');
select is(pg_temp.targets(public.admin_activity_page(about_id => (select id from auth.users where email = 'ap-kalle@example.com'), search_text => 'CUST-2', kinds => array['customer.%'])),
  '{cust-2}'::text[], '10 every condition at once');

select is(pg_temp.targets(public.admin_activity_page(kinds => array_fill('nothing.%'::text, array[before]) || 'moderation.%'::text)), found, '10 a kind after ' || before || ' others')
  from (values (39, '{Mila_Page}'::text[]), (40, '{}')) x(before, found);
select is(pg_temp.targets(public.admin_activity_page(search_text => 'omar', actors => array_fill('nobody@example.com'::text, array[before]) || 'ap-admin@example.com'::text)), found,
  '10 a member after ' || before || ' others') from (values (39, '{100%-rabatt}'::text[]), (40, '{}')) x(before, found);
savepoint long;
select pg_temp.entry(repeat('x', 80), 'page.edit');
select is(pg_temp.targets(public.admin_activity_page(search_text => repeat('x', 80) || 'y')), array[repeat('x', 80)], '10 a search is its first 80 letters');
rollback to long;

-- ── 11 A role that sees no bookings ─────────────────────────────────────────────────────────
select pg_temp.act('editor');
select is(pg_temp.targets(public.admin_activity_page(max_rows => 3)), '{Mila_Page,100%-rabatt,cust-5}'::text[], '11 no booking, and still three');
-- A page that left the bookings out only after counting would be short, or say that nothing comes after it.
create temporary table editors (n integer primary key, page jsonb);
insert into editors select 1, public.admin_activity_page(max_rows => 2);
insert into editors select 2, public.admin_activity_page(before_id => (page ->> 'next')::bigint, max_rows => 2) from editors where n = 1;
select isnt(page -> 'next', 'null'::jsonb, '11 a page that ends before a booking has one after it') from editors where n = 1;
select is(pg_temp.targets(page), '{cust-5,cust-4}'::text[], '11 and that one is full') from editors where n = 2;
select is(pg_temp.targets(public.admin_activity_page(kinds => array['booking.%'])), '{}'::text[], '11 not by its kind');
select is(pg_temp.targets(public.admin_activity_page(search_text => 'LY-1')), '{}'::text[], '11 and not by a search');
select pg_temp.act('viewer');
select is(pg_temp.targets(public.admin_activity_page(kinds => array['booking.%'])), '{LY-1}'::text[], '11 a viewer sees it');

-- ── 12–14 Shape, and the function of before ─────────────────────────────────────────────────
select pg_temp.act('owner');
select is(public.admin_activity_page(search_text => 'nobody-wrote-this'), '{"rows": [], "next": null}'::jsonb, '12 nothing found: an empty page, not null');
select is(public.admin_activity_page(max_rows => 1) -> 'rows' -> 0, public.admin_activity(1) -> 0, '13 an entry is the one of admin_activity()');
select is(jsonb_array_length(public.admin_activity(1000)), 8, '14 admin_activity() is as it was');

select * from finish();
rollback;
