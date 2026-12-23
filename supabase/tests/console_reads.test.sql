-- The console's reads, page by page (20261230100000_console_reads.sql). Thirty accounts of its own; all of it in one
-- rolled-back transaction. What the figures mean is compared with admin_customers(), which the console counted from before.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
  select ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid, 'authenticated', 'authenticated', 'cr-' || n || '@example.com', jsonb_build_object('username', 'cr-' || n)
  from generate_series(1, 30) n;
insert into public.team_members (user_id, role) values
  ('00000000-0000-4000-9000-000000000001', 'owner'), ('00000000-0000-4000-9000-000000000002', 'admin'),
  ('00000000-0000-4000-9000-000000000003', 'viewer'), ('00000000-0000-4000-9000-000000000004', 'editor');
create function pg_temp.id(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid; $$;
create function pg_temp.act(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
/** The ids of an answer's rows as the numbers above, in the order it gives them; other accounts of the database left out. */
create function pg_temp.ns(rows jsonb) returns integer[] language sql stable as $$
  select coalesce(array_agg(right(r ->> 'id', 12)::integer order by n), '{}')
  from jsonb_array_elements(rows) with ordinality x(r, n) where r ->> 'id' like '00000000-0000-4000-9000-%';
$$;

-- Account n signed up n days ago. 10 pays, 11 is on trial, 12 is past due, 13 has cancelled and is over, 14 has the team's
-- Pro; 15 is suspended. 20 signs in from a second device and country; 21 fails three times and then gets in.
update public.profiles set created_at = now() - right(id::text, 12)::integer * interval '1 day', last_seen_at = null where id between pg_temp.id(1) and pg_temp.id(30);
update public.profiles set status = 'suspended' where id = pg_temp.id(15);
insert into public.sites (profile_id, kind, onboarded, theme, page)
  select pg_temp.id(n), 'music', true, '{"template": "nocturne"}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Ärla ' || n), 'blocks', '[{"id": "a"}, {"id": "b"}, {"id": "c"}]'::jsonb)
  from generate_series(10, 21) n on conflict do nothing;
insert into public.subscriptions (profile_id, plan, status, started_at, trial_ends_at, canceled_at) values
  (pg_temp.id(10), 'pro', 'active', now() - interval '9 days', null, null),
  (pg_temp.id(11), 'pro', 'trialing', now() - interval '8 days', now() + interval '2 days', null),
  (pg_temp.id(12), 'pro', 'past_due', now() - interval '7 days', null, null),
  (pg_temp.id(13), 'pro', 'canceled', now() - interval '12 days', null, now() - interval '1 day'),
  (pg_temp.id(14), 'pro', 'active', now() - interval '5 days', null, null)
  on conflict (profile_id) do update set plan = excluded.plan, status = excluded.status, started_at = excluded.started_at, trial_ends_at = excluded.trial_ends_at, canceled_at = excluded.canceled_at;
insert into public.entitlements (profile_id, product, source, status, stripe_subscription_id)
  select pg_temp.id(n), 'pro', 'stripe', case n when 12 then 'past_due' else 'active' end::public.entitlement_status, 'sub_cr_' || n from unnest(array[10, 11, 12]) n;
delete from public.invoices;
insert into public.invoices (id, profile_id, at, amount_cents, status) values
  ('in_cr_1', pg_temp.id(10), now() - interval '1 second', 900, 'paid'), ('in_cr_2', pg_temp.id(12), now() - interval '1 second', 900, 'failed');
-- Last month: its first moment, and the moment that is as far into it as now is into this month.
insert into public.invoices (id, profile_id, at, amount_cents, status)
  select 'in_cr_' || x.n, pg_temp.id(13), x.at at time zone 'UTC', x.cents, 'paid'
  from (select date_trunc('month', now() at time zone 'UTC') as this_month, now() at time zone 'UTC' as today) d,
    lateral (values (3, d.this_month - interval '1 month', 300), (4, d.this_month - interval '1 month' + (d.today - d.this_month), 500)) x(n, at, cents);
delete from public.blocked_ips where ip in ('198.51.100.21', '203.0.113.10');
insert into public.sign_ins (profile_id, at, result, ip, country, city, device, device_id) values
  (pg_temp.id(20), now() - interval '9 days', 'success', '198.51.100.20', 'DE', 'Kiel', '{"type": "desktop", "os": "macOS", "browser": "Safari"}', 'dev_a'),
  (pg_temp.id(20), now() - interval '2 hours', 'success', '203.0.113.20', 'AT', 'Wien', '{"type": "mobile", "os": "iOS", "browser": "Safari"}', 'dev_b'),
  (pg_temp.id(21), now() - interval '50 minutes', 'failed', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c'),
  (pg_temp.id(21), now() - interval '40 minutes', 'failed', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c'),
  (pg_temp.id(21), now() - interval '30 minutes', 'failed', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c'),
  (pg_temp.id(21), now() - interval '20 minutes', 'success', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c');

-- ── 1–2 Rights and shape ────────────────────────────────────────────────────────────────────
create temporary table f as select unnest(array['public.admin_customers_page(text, text[], text[], text, text, integer, integer, uuid)', 'public.admin_customer(uuid)',
  'public.admin_customer_lookup(uuid, text)', 'public.admin_overview(integer, integer)', 'public.admin_analytics()', 'public.admin_sign_ins_page(text, integer, integer)']) as name;
select ok(has_function_privilege('authenticated', f.name, 'execute') and not has_function_privilege('anon', f.name, 'execute')
  and not has_function_privilege('service_role', f.name, 'execute'), '1 for signed-in accounts only: ' || f.name) from f;
select ok(p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig), '1 stable, security definer, empty search_path: ' || p.proname)
  from f join pg_proc p on p.oid = f.name::regprocedure;
select ok(not has_function_privilege(r, i, 'execute'), '1 nobody calls ' || i || ': ' || r)
  from unnest(array['public.customer_name(jsonb, text)', 'public.page_views30()', 'public.customer_base(uuid[])',
    'public.customers_found(text, text[], text[], text, boolean, boolean)', 'public.sign_in_flags(timestamptz)',
    'public.customer_rows(uuid[], boolean, boolean)']) i, unnest(array['anon', 'authenticated', 'service_role']) r;

-- ── 2 Who gets an answer ────────────────────────────────────────────────────────────────────
create temporary table c as select * from (values
  ('page', 'select public.admin_customers_page()', array[1, 2, 3]), ('customer', 'select public.admin_customer(null)', array[1, 2, 3]),
  ('lookup', 'select public.admin_customer_lookup()', array[1, 2, 3]), ('overview', 'select public.admin_overview()', array[1, 2, 3, 4]),
  ('analytics', 'select public.admin_analytics()', array[1, 2, 3, 4]), ('sign-ins', 'select public.admin_sign_ins_page()', array[1, 2, 3])) x(name, call, may);
create function pg_temp.asked(n integer, call text) returns text language plpgsql as $$
begin
  perform pg_temp.act(n);
  return pg_temp.error_of(call);
end;
$$;
select is(pg_temp.asked(n, c.call), case when n = any (c.may) then 'none' else '42501 linkyo:forbidden' end, '2 ' || c.name || ', account ' || n)
  from c, unnest(array[1, 2, 3, 4, 9]) n;

-- An editor sees figures, no people and no money.
select pg_temp.act(4);
select ok(o -> 'newest' = 'null' and o -> 'months' = 'null' and o -> 'churn' = 'null' and o -> 'states' = 'null' and o -> 'risky' = 'null' and o -> 'devices' = 'null'
  and o #> '{moments,0,paying}' = 'null' and (o ->> 'customers')::integer >= 30, '2 an editor''s overview') from (select public.admin_overview() as o) x;
select ok(a -> 'systems' = '[]' and a -> 'browsers' = '[]' and a::text !~ 'example\.com|Ärla', '2 an editor''s analytics') from (select public.admin_analytics() as a) x;

-- ── 3 One page of the customers ─────────────────────────────────────────────────────────────
select pg_temp.act(1);
create temporary table full_list as select e as customer from jsonb_array_elements(public.admin_customers()) e;
select is(pg_temp.ns(public.admin_customers_page(search_text => 'cr-', size => 5) -> 'rows'), array[1, 2, 3, 4, 5], '3 newest first, five');
select is(public.admin_customers_page(search_text => 'cr-', size => 5) ->> 'total', '30', '3 the total of the search');
select is(pg_temp.ns(p -> 'rows') || (p ->> 'page')::integer, array[26, 27, 28, 29, 30, 5], '3 a page past the end is the last one, and says so')
  from (select public.admin_customers_page(search_text => 'cr-', size => 5, page => 99) as p) x;
select is(jsonb_array_length(public.admin_customers_page(size => 1000) -> 'rows') <= 100, true, '3 never more than a hundred');
select is(pg_temp.ns(public.admin_customers_page(search_text => ' äRLA 1') -> 'rows'), array[10, 11, 12, 13, 14, 15, 16, 17, 18, 19], '3 a name in any case');
select is(pg_temp.ns(public.admin_customers_page(search_text => 'cr-7@example') -> 'rows'), array[7], '3 an e-mail address');
select is(pg_temp.ns(public.admin_customers_page(search_text => '%') -> 'rows'), '{}'::integer[], '3 a percent sign is a percent sign');
select is(pg_temp.ns(public.admin_customers_page(search_text => '203.0.113.20') -> 'rows'), array[20], '3 a sign-in''s address');
select is(pg_temp.ns(public.admin_customers_page(plans => '{pro}', statuses => '{past_due,trialing}') -> 'rows'), array[11, 12], '3 plans and states');
select is(pg_temp.ns(public.admin_customers_page(statuses => '{suspended}') -> 'rows') @> array[15], true, '3 suspended');
select is(pg_temp.ns(public.admin_customers_page(place => 'AT') -> 'rows') @> array[20], true, '3 the country of the last sign-in');
select is(pg_temp.ns(public.admin_customers_page(plans => '{pro}', search_text => 'cr-', sort => 'started') -> 'rows'), array[14, 12, 11, 10, 13], '3 the newest plans first');
select is((pg_temp.ns(public.admin_customers_page(sort => 'revenue', search_text => 'cr-') -> 'rows'))[1:2], array[10, 12], '3 who pays first');
select ok(r -> 'logins' = '[]' and r -> 'notes' = '[]' and r #> '{subscription,invoices}' = '[]' and r #>> '{subscription,invoiceCount}' = '1', '3 a row holds no log, note or invoice')
  from (select public.admin_customers_page(search_text => 'cr-10@') #> '{rows,0}' as r) x;
select is((r - 'subscription' - 'logins' - 'notes' - 'city' - 'usage'), (l.customer - 'subscription' - 'logins' - 'notes' - 'city' - 'usage'), '3 a row says what the list says: ' || (r ->> 'username'))
  from jsonb_array_elements(public.admin_customers_page(search_text => 'cr-', size => 30) -> 'rows') r join full_list l on l.customer ->> 'id' = r ->> 'id';

-- ── 4 One customer ──────────────────────────────────────────────────────────────────────────
select is(public.admin_customer(pg_temp.id(n)) #> '{customer}' #- '{usage,views30}' #- '{usage,clicks30}', l.customer #- '{usage,views30}' #- '{usage,clicks30}', '4 the same as in the list: ' || n)
  from unnest(array[10, 13, 20, 21]) n join full_list l on l.customer ->> 'id' = pg_temp.id(n)::text;
select is(public.admin_customer('00000000-0000-4000-9000-999999999999') -> 'customer', 'null'::jsonb, '4 nobody');
select is(public.admin_customer_lookup(page_name => ' CR-15 '), jsonb_build_object('id', pg_temp.id(15), 'name', 'Ärla 15', 'username', 'cr-15', 'status', 'suspended'), '4 looked up by the page');
select is(public.admin_customer_lookup(target => pg_temp.id(15)) ->> 'username', 'cr-15', '4 and by the id');
select is(public.admin_customer_lookup(page_name => 'cr-nobody'), null, '4 no such page');

-- ── 5 The figures ───────────────────────────────────────────────────────────────────────────
select is(pg_temp.error_of(format('select public.admin_overview(%s, %s)', x.days, x.months)), '22023 linkyo:invalid', '5 refused: ' || x.days || ', ' || x.months)
  from (values ('null', '6'), ('0', '6'), ('367', '6'), ('30', 'null'), ('30', '0'), ('30', '25')) x(days, months);
create temporary table o as select public.admin_overview(30, 6) as v;
select is((select (v ->> 'customers')::integer from o), (select count(*)::integer from full_list), '5 all customers');
select is((select v #>> '{states,trialsEnding}' from o), (select count(*)::text from full_list where customer #>> '{subscription,status}' = 'trialing'
  and (customer #>> '{subscription,trialEndsAt}')::timestamptz <= now() + interval '72 hours'), '5 trials that end soon');
select is((select jsonb_array_length(v -> 'moments') || ',' || jsonb_array_length(v -> 'days') || ',' || jsonb_array_length(v -> 'months') || ',' || jsonb_array_length(v -> 'newest') from o), '12,30,6,5', '5 the length of every row of numbers');
select is((select (v #>> '{moments,11,paying}')::integer from o), (select count(*)::integer from full_list where customer #>> '{subscription,plan}' = 'pro' and customer #>> '{subscription,source}' = 'stripe'
  and customer #>> '{subscription,status}' in ('active', 'past_due')), '5 who pays now: not a trial, not the team''s Pro, not who has left');
select is((select v #>> '{months,5,paying}' from o), (select v #>> '{moments,11,paying}' from o), '5 this month''s last bar is now');
select is((select (v #>> '{months,5,cents}')::integer from o), (select coalesce(sum((i ->> 'amount')::integer), 0)::integer from full_list, jsonb_array_elements(customer #> '{subscription,invoices}') i
  where i ->> 'status' = 'paid' and (i ->> 'at')::timestamptz >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'), '5 this month''s paid invoices');
select is((select v ->> 'centsBefore' from o), '300', '5 the same stretch of last month, its end left out');

create temporary table a as select public.admin_analytics() as v;
select is((select jsonb_array_length(v -> 'weeks') || ',' || jsonb_array_length(v -> 'cohorts') || ',' || jsonb_array_length(v #> '{cohorts,0,kept}') from a), '12,8,8', '5 weeks and cohorts');
select is((select (v #>> '{funnel,paid}')::integer from a), (select count(*)::integer from full_list where (customer #>> '{usage,onboarded}')::boolean and (customer #>> '{usage,blocks}')::integer >= 3
  and customer #>> '{subscription,plan}' = 'pro' and customer #>> '{subscription,status}' is distinct from 'canceled'), '5 the last step of the funnel');
select is((select sum((s ->> 'value')::integer)::integer from a, jsonb_array_elements(v -> 'countries') s), (select count(*)::integer from full_list), '5 every customer has one country, or none');

-- ── 6 The sign-in log ───────────────────────────────────────────────────────────────────────
create function pg_temp.flags(n integer) returns text[] language sql as $$
  select array_agg((r #>> '{login,result}') || ':' || (select coalesce(string_agg(g, '+' order by g), '') from jsonb_array_elements_text(r -> 'flags') g) order by (r #>> '{login,at}')::timestamptz)
  from jsonb_array_elements(public.admin_sign_ins_page('all', 0, 100) -> 'rows') r where r #>> '{customer,id}' = pg_temp.id(n)::text;
$$;
select is(pg_temp.flags(20), array['success:', 'success:new-country+new-device'], '6 the first sign-in is never odd; a new device and country are');
select is(pg_temp.flags(21), array['failed:', 'failed:', 'failed:failed-burst', 'success:failed-burst'], '6 a burst of failures, and who gets in after it');
insert into public.blocked_ips (ip) values ('203.0.113.20');
select is(pg_temp.flags(20), array['success:', 'success:blocked-ip+new-country+new-device'], '6 a blocked address');
select ok((s #>> '{counts,failed}')::integer >= 3 and (s #>> '{counts,risky}')::integer >= 3 and (s #>> '{figures,burst}')::boolean and s ->> 'total' = s #>> '{counts,failed}'
  and not jsonb_path_exists(s, '$.rows[*] ? (@.login.result != "failed")'), '6 the pane''s own rows and total') from (select public.admin_sign_ins_page('failed') as s) x;
select ok((s ->> 'page')::integer = greatest(ceil((s ->> 'total')::numeric / 2)::integer - 1, 0) and jsonb_array_length(s -> 'rows') between 1 and 2, '6 a page past the end is the last one')
  from (select public.admin_sign_ins_page('all', 9999, 2) as s) x;

-- The rule in plain words, every sign-in beside all earlier ones of its account, on 1500 made-up ones: at the same minute,
-- with and without a signature or a country, from a blocked address, over a day.
create function pg_temp.plain_flags() returns table (id uuid, at timestamptz, flags text[]) language sql as $$
  select l.id, l.at, array_remove(array[
    case when exists (select 1 from public.blocked_ips b where b.ip = l.ip) then 'blocked-ip' end,
    case when l.result = 'success' and e.any_success and not e.same_device then 'new-device' end,
    case when l.result = 'success' and e.any_success and l.country is not null and not e.same_country then 'new-country' end,
    case when e.failed_hour >= 3 or (l.result = 'failed' and e.failed_hour >= 2) then 'failed-burst' end], null)
  from public.sign_ins l cross join lateral (
    select coalesce(bool_or(o.result = 'success'), false) as any_success,
      coalesce(bool_or(o.result = 'success' and (o.device_id = l.device_id or (l.signature is not null and o.signature = l.signature))), false) as same_device,
      coalesce(bool_or(o.result = 'success' and o.country = l.country), false) as same_country,
      count(*) filter (where o.result = 'failed' and o.at >= l.at - interval '1 hour') as failed_hour
    from public.sign_ins o where o.profile_id = l.profile_id and o.at < l.at) e;
$$;
savepoint made_up;
select setseed(0.5);
insert into public.sign_ins (profile_id, at, result, ip, country, device_id, signature)
  select pg_temp.id(22 + n % 5), date_trunc('minute', now() - random() * interval '1500 minutes'), case when random() < 0.4 then 'failed' else 'success' end,
    ('203.0.113.' || (20 + floor(random() * 9)::integer))::inet, (array['DE', 'AT', 'FR', 'CH', 'EG', null])[1 + floor(random() * 6)::integer],
    'dev_' || floor(random() * 12)::integer, case when random() < 0.6 then 'sig_' || floor(random() * 12)::integer end
  from generate_series(1, 1500) n;
select is((select count(*)::integer from pg_temp.plain_flags() a full join public.sign_in_flags() b using (id) where a.flags is distinct from b.flags or a.at is distinct from b.at), 0, '6 every flag as the rule says');
select is((select count(*)::integer from (select * from pg_temp.plain_flags() where at >= now() - interval '24 hours') a full join public.sign_in_flags(now() - interval '24 hours') b using (id) where a.flags is distinct from b.flags), 0,
  '6 and the same for the last day alone, seen from all before it');
select is((select array_agg(distinct f order by f) from public.sign_in_flags(), unnest(flags) f), array['blocked-ip', 'failed-burst', 'new-country', 'new-device'], '6 all four of them occur');
rollback to made_up;

-- ── 7 Views ─────────────────────────────────────────────────────────────────────────────────
-- Nothing counted anywhere: not measured, and an order by views is the newest first.
delete from public.page_stats;
create function pg_temp.views() returns jsonb language sql as $$
  select jsonb_build_array(p -> 'viewsMeasured', to_jsonb((pg_temp.ns(p -> 'rows'))[1:2]), public.admin_customer(pg_temp.id(12)) -> 'viewsMeasured',
    public.admin_overview() -> 'views', public.admin_analytics() -> 'views')
  from (select public.admin_customers_page(search_text => 'cr-', sort => 'views') as p) x;
$$;
select is(pg_temp.views(), '[false, [1, 2], false, {"measured": false, "views": 0}, {"measured": false, "views": 0, "clicks": 0, "visited": 0}]', '7 not measured');
insert into public.page_stats (profile_id, day, dimension, key, views, visitors, clicks) values
  (pg_temp.id(12), public.berlin_today(), 'page', '', 7, 5, 2), (pg_temp.id(12), public.berlin_today() - 29, 'page', '', 1, 1, 1),
  (pg_temp.id(12), public.berlin_today(), 'country', 'DE', 7, 0, 0), (pg_temp.id(10), public.berlin_today() - 30, 'page', '', 90, 80, 70);
select is(pg_temp.views(), '[true, [12, 1], true, {"measured": true, "views": 8}, {"measured": true, "views": 8, "clicks": 3, "visited": 1}]', '7 the pages'' own rows of 30 days');
select is(c -> 'usage', '{"kind": "music", "template": "nocturne", "blocks": 3, "onboarded": true, "views30": 8, "clicks30": 3}', '7 on the customer, as ' || x.how)
  from (values ('a row', public.admin_customers_page(search_text => 'cr-12@') #> '{rows,0}'), ('one', public.admin_customer(pg_temp.id(12)) -> 'customer')) x(how, c);
select is((select sum((p ->> 'views')::integer)::integer from jsonb_array_elements(public.admin_page_stats(30) -> 'pages') p), 8, '7 as many as the console counted before');

-- ── 8 The same numbers in a session of another time zone ────────────────────────────────────
create temporary table u as select public.admin_overview(90, 12) - 'now' - 'newest' as overview, public.admin_analytics() - 'now' as analytics;
select set_config('timezone', 'America/Los_Angeles', true);
select is(public.admin_overview(90, 12) - 'now' - 'newest', u.overview, '8 the overview') from u;
select is(public.admin_analytics() - 'now', u.analytics, '8 the analytics') from u;

-- ── 9 What a creator writes past the app ────────────────────────────────────────────────────
-- The ordinary API takes any object as `sites.page` and `sites.theme`. One odd page must not stop the console for everybody.
create function pg_temp.writes(n integer, change text) returns void language plpgsql as $$
begin
  perform pg_temp.act(n);
  set local role authenticated;
  execute 'update public.sites set ' || change || ' where profile_id = auth.uid()';
  reset role;
  perform pg_temp.act(1);
end;
$$;
create temporary table whole as select * from (values ('select public.admin_customers_page(search_text => ''cr-7@'')'), ('select public.admin_customer(pg_temp.id(12))'), ('select public.admin_overview()'),
  ('select public.admin_analytics()'), ('select public.admin_customers()')) x(call);
create function pg_temp.with_blocks(blocks text) returns text[] language plpgsql as $$
begin
  perform pg_temp.writes(12, format('page = %L', jsonb_build_object('profile', '{}'::jsonb, 'blocks', blocks::jsonb)));
  return (select array_agg(pg_temp.error_of(w.call)) from whole w);
end;
$$;
select is(pg_temp.with_blocks(b), array['none', 'none', 'none', 'none', 'none'], '9 every read answers with blocks that are ' || b) from unnest(array['{"a": 1}', '"x"', 'null', '7']) b;
select is(array[public.admin_customers_page(search_text => 'cr-12@') #> '{rows,0,usage,blocks}', public.admin_customer(pg_temp.id(12)) #> '{customer,usage,blocks}'], array['0', '0']::jsonb[], '9 and such a page has no blocks');

select pg_temp.writes(12, $$kind = 'Mira Okafor, 0170 1234567', theme = jsonb_build_object('template', repeat('mira@example.com ', 5000)), page = jsonb_build_object('profile', jsonb_build_object('displayName', repeat('Mira', 25000)), 'blocks', '[]'::jsonb)$$);
insert into public.sign_ins (profile_id, at, result, ip, device_id) values (pg_temp.id(12), now(), 'success', '198.51.100.12', 'dev_m');
select ok(a::text !~* 'mira' and jsonb_path_exists(a, '$.kinds[*] ? (@.key == "other")') and jsonb_path_exists(a, '$.templates[*] ? (@.key == "other")'), '9 no free text of a creator among the figures') from (select public.admin_analytics() as a) x;
select is(x.name, repeat('Mira', 30), '9 a name is cut: ' || x.what) from (values
  ('the list', public.admin_customers_page(search_text => 'cr-12@') #>> '{rows,0,name}'), ('one customer', public.admin_customer(pg_temp.id(12)) #>> '{customer,name}'),
  ('the look-up', public.admin_customer_lookup(target => pg_temp.id(12)) ->> 'name'), ('the log', public.admin_sign_ins_page(size => 1) #>> '{rows,0,customer,name}')) x(what, name);
select ok(length(x.answer::text) < 5000, '9 no answer grows with it: ' || x.what) from (values
  ('the list', public.admin_customers_page(search_text => 'cr-12@')), ('one customer', public.admin_customer(pg_temp.id(12)))) x(what, answer);

-- ── 10 All of them, by id (the CSV file) ────────────────────────────────────────────────────
-- Reads seven at a time until a page is short; `change` happens after the first of them.
create function pg_temp.read_all(change text default null, search text default 'cr-', states text[] default null) returns integer[] language plpgsql as $$
declare
  last uuid := '00000000-0000-0000-0000-000000000000';
  rows jsonb;
  got integer[] := '{}';
begin
  loop
    rows := public.admin_customers_page(search_text => search, statuses => states, sort => 'lastSeen', size => 7, after => last) -> 'rows';
    got := got || pg_temp.ns(rows);
    exit when jsonb_array_length(rows) < 7;
    last := (rows #>> '{6,id}')::uuid;
    if change is not null then
      execute change;
      change := null;
    end if;
  end loop;
  return got;
end;
$$;
select is(pg_temp.read_all(), array(select generate_series(1, 30)), '10 everybody once, in the order of the ids');
select is(pg_temp.read_all(search => 'nobody at all'), '{}'::integer[], '10 nobody');
select is(pg_temp.read_all(states => '{suspended,past_due}'), array[12, 15], '10 the filters count');
select is(pg_temp.read_all($$update public.profiles set last_seen_at = now() where id = pg_temp.id(28)$$), array(select generate_series(1, 30)), '10 somebody signs in meanwhile, and nobody is missing');
savepoint deleted;
select is(pg_temp.read_all($$delete from auth.users where id = pg_temp.id(5)$$) @> array(select n from generate_series(1, 30) n where n <> 5), true, '10 an account goes meanwhile, and nobody else is missing');
rollback to deleted;
select is((select array_agg(k order by k) from jsonb_object_keys(public.admin_customers_page(after => pg_temp.id(1), size => 1)) k), array['now', 'rows', 'viewsMeasured'], '10 the answer has the rows and no page');
select is(public.admin_customers_page(search_text => 'cr-12@', after => pg_temp.id(1)) -> 'rows', public.admin_customers_page(search_text => 'cr-12@') -> 'rows', '10 a row is the row of the list');

-- ── 11 What an answer reads ─────────────────────────────────────────────────────────────────
/** How many rows of a table a statement reads. */
create function pg_temp.rows_read(statement text, name text) returns bigint language plpgsql as $$
declare
  before bigint := (select t.seq_tup_read + coalesce(t.idx_tup_fetch, 0) from pg_stat_xact_user_tables t where t.relid = name::regclass);
begin
  execute statement;
  return (select t.seq_tup_read + coalesce(t.idx_tup_fetch, 0) from pg_stat_xact_user_tables t where t.relid = name::regclass) - before;
end;
$$;
-- Somebody types wrong codes for one account all month. Each answer reads the log a few times, never once per sign-in.
insert into public.sign_ins (profile_id, at, result, ip, device_id) select pg_temp.id(23), now() - n * interval '10 minutes', 'failed', '198.51.100.23', 'dev_x' from generate_series(1, 3000) n;
analyze public.sign_ins;
select ok(pg_temp.rows_read(q, 'public.sign_ins') < 5 * (select count(*) from public.sign_ins), '11 the log is read a few times at most: ' || q)
  from unnest(array['select public.admin_sign_ins_page()', 'select public.admin_overview()']) q;
insert into public.page_stats (profile_id, day, dimension, key, views, visitors, clicks)
  select pg_temp.id(n), public.berlin_today() - d, 'page', '', 1, 1, 1 from generate_series(20, 30) n, generate_series(0, 89) d;
analyze public.page_stats;
select ok(pg_temp.rows_read('select public.admin_customer(pg_temp.id(20))', 'public.page_stats') <= 60 + 1, '11 one customer reads their own days');
-- What nobody asks for is not worked out: a status needs no page, no sign-in of all, one row.
create function pg_temp.plan(question text) returns text language plpgsql as $$
declare
  line text;
  lines text := '';
begin
  for line in execute 'explain ' || question loop
    lines := lines || line || chr(10);
  end loop;
  return lines;
end;
$$;
select unalike(pg_temp.plan(q), '%Function Scan%', '11 written into the question, as a view is: ' || q) from unnest(array['select b.status from public.customer_base() b', 'select v.views from public.page_views30() v',
  'select f.id from public.customers_found('''', null, null, null, true, true) f where f.fits', 'select f.flags from public.sign_in_flags() f']) q;
select unalike(pg_temp.plan('select b.status from public.customer_base() b'), '% sites %', '11 a status opens no page');
-- An earlier file may leave numbers of an empty table behind; then every way looks alike to the planner.
analyze public.profiles;
set local enable_seqscan = off;
select is(pg_temp.rows_read('select public.admin_customer_lookup(page_name => ''cr-15'')', 'public.profiles'), 1::bigint, '11 a page is looked up by its index');

select * from finish();
rollback;
