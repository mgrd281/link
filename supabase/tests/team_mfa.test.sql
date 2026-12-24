-- The second factor of the team area (20261224100000_team_mfa.sql). One rolled-back transaction, so now() stands still.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ── People, factors, sessions ───────────────────────────────────────────────────────────────
delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'cara@example.com', '{"username":"mfa-cara"}'),
  ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'alma@example.com', '{"username":"mfa-alma"}'),
  ('00000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'dan@example.com', '{"username":"mfa-dan"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'ben@example.com', '{"username":"mfa-ben"}'),
  ('00000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'omar@example.com', '{"username":"mfa-omar"}');
insert into public.team_members (user_id, role) values
  ('00000000-0000-4000-8000-0000000000c1', 'owner'), ('00000000-0000-4000-8000-0000000000a1', 'admin'),
  ('00000000-0000-4000-8000-0000000000d1', 'viewer');

create function pg_temp.who(name text) returns uuid language sql as $$
  select id from auth.users where email = name || '@example.com';
$$;
/** A session of a member; `factor` is the one that raised it. */
create function pg_temp.session(name text, factor uuid default null) returns uuid language plpgsql as $$
declare made uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, factor_id)
    values (made, pg_temp.who(name), now(), now(), case when factor is null then 'aal1' else 'aal2' end::auth.aal_level, factor);
  return made;
end;
$$;
create function pg_temp.factor(name text, state text default 'verified') returns uuid language plpgsql as $$
declare made uuid := gen_random_uuid();
begin
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (made, pg_temp.who(name), made::text, 'totp', state::auth.factor_status, now(), now(), 'x');
  return made;
end;
$$;
/** Acts as somebody: the token's claims. `code_age` = minutes since the last authenticator code, null = none. */
create function pg_temp.act(name text, session_ref uuid default null, level text default 'aal1', code_age numeric default null)
returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', pg_temp.who(name), 'role', 'authenticated',
    'session_id', session_ref, 'aal', level, 'amr', jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', floor(extract(epoch from now())))) ||
      case when code_age is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('method', 'totp',
        'timestamp', floor(extract(epoch from now() - make_interval(secs => (code_age * 60)::float8))))) end))::text, true);
$$;
/** Registers a live factor for a member and answers a session raised by it. */
create function pg_temp.enrolled(name text) returns uuid language plpgsql as $$
declare f uuid := pg_temp.factor(name);
begin
  update public.team_members set mfa_factor_id = f, mfa_since = now() where user_id = pg_temp.who(name);
  return pg_temp.session(name, f);
end;
$$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
create function pg_temp.switch(wanted boolean) returns void language sql as $$ update public.team_settings set mfa_required = wanted; $$;
create temporary table s (key text primary key, id uuid);
grant all on s to authenticated;
create function pg_temp.at(wanted text) returns uuid language sql as $$ select id from s where key = wanted; $$;

-- Every team function a signed-in account may call, called with nulls.
create temporary table team_calls as
  select p.proname::text as name, format('select public.%I(%s)', p.proname, coalesce((
    select string_agg('null::' || format_type(a.t, null), ', ' order by a.n)
    from unnest(p.proargtypes) with ordinality a(t, n)), '')) as call
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%' and p.proname <> 'admin_me'
    and has_function_privilege('authenticated', p.oid, 'execute');

-- ── 1–3 The table, the rights ───────────────────────────────────────────────────────────────
select results_eq('select id, mfa_required from public.team_settings', $$ values (true, false) $$, '1 one row, the switch is off');
select ok(not has_table_privilege(r, 'public.team_settings', 'select, insert, update, delete'), '1 ' || r || ' has no right on team_settings')
  from unnest(array['anon', 'authenticated']) r;
select ok(has_table_privilege('service_role', 'public.team_settings', 'select')
  and not has_table_privilege('service_role', 'public.team_settings', 'insert, update, delete'), '1 the server only reads the switch');
select ok(not has_table_privilege(r, 'public.team_mail_proofs', 'select, insert, update, delete'), '1 ' || r || ' has no right on team_mail_proofs')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid), '1 ' || c.relname || ': RLS on, no policy')
  from pg_class c where c.oid in ('public.team_settings'::regclass, 'public.team_mail_proofs'::regclass);
select ok(not has_function_privilege(r, f, 'execute'), '2 ' || r || ' may not call ' || f)
  from unnest(array['anon', 'authenticated', 'service_role']) r
  cross join unnest(array['public.team_mfa_require(boolean)', 'public.team_mfa_reset(text)', 'public.team_mfa_clear(uuid)',
    'public.require_step_up(boolean)', 'public.team_mfa_session()', 'public.team_mfa_required()', 'public.team_mfa_state(uuid)',
    'public.session_code_at()', 'public.team_mail_fresh()']) f;
select ok(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('service_role', f, 'execute'), '2 only signed-in accounts may call ' || f)
  from unnest(array['public.team_mfa_register(uuid)', 'public.admin_reset_member_mfa(uuid)', 'public.team_mfa_ok()']) f;
select ok(has_function_privilege('service_role', 'public.team_mail_proof(uuid,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.team_mail_proof(uuid,uuid)', 'execute')
  and not has_function_privilege('anon', 'public.team_mail_proof(uuid,uuid)', 'execute'), '2 only the server proves a mailbox');
select ok(bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)), '2 every new function is security definer with an empty search_path')
  from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('team_mfa_require', 'team_mfa_reset', 'team_mfa_clear', 'require_step_up', 'team_mfa_session', 'team_mfa_required',
      'team_mfa_state', 'session_code_at', 'team_mail_fresh', 'team_mfa_register', 'admin_reset_member_mfa', 'team_mfa_ok', 'team_mail_proof');
select throws_ok('insert into public.team_settings (id) values (false)', '23514', null, '3 a second row is refused');

-- ── 4–5 The switch off: as today ────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.who('cara'), 'role', 'authenticated')::text, true);
set local role authenticated;
select is(jsonb_array_length(public.admin_me() -> 'permissions'), 21, '4 off: an owner has 21 permissions');
select is(public.admin_me() -> 'mfa', '{"required": false, "ok": true, "here": false, "state": "none", "factor": null, "mailFresh": false}'::jsonb, '4 off: the mfa object');
select isnt(public.admin_team(), null, '4 off: admin_team answers');
select isnt(public.admin_customers(), null, '4 off: admin_customers answers');
select isnt(public.admin_activity(), null, '4 off: admin_activity answers');
reset role;
select cmp_ok((select count(*)::int from team_calls), '>=', 54, '5 every team function is checked');
select is((select coalesce(array_agg(name order by name), '{}') from team_calls where pg_temp.error_of(call) ~ 'mfaRequired|stepUpRequired'),
  array['admin_booking_cancel', 'admin_booking_contact', 'admin_booking_find', 'admin_bookings_cancel_future'],
  '5 off: only the four that touch a visitor''s data or bookings ask for the second factor (always: ADR 0110 §15)');

-- ── 6–9 The switch on, a session without the second factor ──────────────────────────────────
select pg_temp.switch(true);
insert into s select 'cara1', pg_temp.session('cara');
select pg_temp.act('cara', pg_temp.at('cara1'));
select is(pg_temp.error_of(call), '42501 linkyo:mfaRequired', '6 ' || name || ' refuses aal1') from team_calls;
-- What the names above cannot find: a policy or a function that asks for the team without has_permission().
select is_empty($$ select p.polname from pg_policy p, lateral (select concat(pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) as rule) r
  where r.rule ~ 'my_team_role|team_members|role_permissions' and r.rule !~ 'team_mfa_ok|has_permission' $$, '6 no policy asks for the role alone');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      and p.prosrc ~ 'my_team_role|team_members|role_permissions' and p.prosrc !~ 'require_permission|has_permission|team_mfa_ok'),
  array['my_team_role', 'team_mfa_register'], '6 and no other function reads the team past the second factor');
select pg_temp.act('dan');
select is(pg_temp.error_of('select public.admin_set_role(null, null)'), '42501 linkyo:forbidden', '7 a role without the right hears "forbidden"');
select pg_temp.act('ben');
select is(pg_temp.error_of('select public.admin_team()'), '42501 linkyo:forbidden', '7 a customer hears "forbidden"');
select is(public.admin_me(), null, '7 a customer has no team answer');
select pg_temp.act('cara', pg_temp.at('cara1'));
select is(public.admin_me() - 'mfa', '{"role": "owner", "email": "cara@example.com", "permissions": []}'::jsonb, '8 admin_me answers role and e-mail, no permission');
select is(public.admin_me() -> 'mfa' ->> 'ok', 'false', '8 and says that the step is missing');
insert into public.sign_ins (profile_id, result, ip, device_id) values (pg_temp.who('ben'), 'success', '192.0.2.1', 'dev_0123456789ab');
set local role authenticated;
select is_empty('select 1 from public.' || t, '9 on, aal1: no row of ' || t) from unnest(array['audit_log', 'team_members', 'reports']) t;
select is_empty('select 1 from public.sign_ins where profile_id <> auth.uid()', '9 on, aal1: no sign-in of others');
select is_empty('select 1 from public.orders where profile_id is distinct from auth.uid()', '9 on, aal1: no order of others');
select is_empty($$ select 1 from storage.objects where bucket_id = 'briefing' $$, '9 on, aal1: no briefing file');
select isnt_empty('select 1 from public.profiles where id = auth.uid()', '9 the own profile still reads');
select lives_ok($$ update public.sites set updated_at = now() where profile_id = auth.uid() $$, '9 the own page still saves');
reset role;

-- ── 10–11 A session raised by the registered factor, and everything that is not one ─────────
insert into s select 'cara2', pg_temp.enrolled('cara');
insert into s select 'cara-factor', mfa_factor_id from public.team_members where user_id = pg_temp.who('cara');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 1);
select lives_ok('select public.' || c, '10 ' || c || ' answers')
  from unnest(array['admin_team()', 'admin_customers()', 'admin_activity()', 'admin_blocked_ips()', 'admin_reports()', 'admin_orders()']) c;
select ok((public.admin_me() -> 'mfa') @> jsonb_build_object('ok', true, 'here', true, 'state', 'registered', 'factor', pg_temp.at('cara-factor')), '10 admin_me: registered, here');

create function pg_temp.refused(why text) returns text language sql as $$
  select is(pg_temp.error_of('select public.admin_activity()'), '42501 linkyo:mfaRequired', '11 refused: ' || why);
$$;
insert into s select 'other-factor', pg_temp.factor('cara');
insert into s select 'cara3', pg_temp.session('cara', pg_temp.at('other-factor'));
select pg_temp.act('cara', pg_temp.at('cara3'), 'aal2', 1);
select pg_temp.refused('a session raised by another factor of the same person');
select pg_temp.act('cara', null, 'aal2', 1);
select pg_temp.refused('no session_id');
select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{session_id}', '"not-a-uuid"')::text, true);
select pg_temp.refused('a session_id that is no uuid');
insert into s select 'alma2', pg_temp.enrolled('alma');
select pg_temp.act('cara', pg_temp.at('alma2'), 'aal2', 1);
select pg_temp.refused('the session of another member');
select pg_temp.act('cara', gen_random_uuid(), 'aal2', 1);
select pg_temp.refused('a session that has ended');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 1);
update auth.mfa_factors set status = 'unverified' where id = pg_temp.at('cara-factor');
select pg_temp.refused('the factor is no longer verified');
update auth.mfa_factors set status = 'verified' where id = pg_temp.at('cara-factor');
savepoint gone;
delete from auth.mfa_factors where id = pg_temp.at('cara-factor');
select pg_temp.refused('the factor is gone');
select is(public.admin_me() -> 'mfa' ->> 'state', 'lost', '11 and the state is "lost", also with another verified factor there');
rollback to gone;

-- ── 12–17 The step-up ───────────────────────────────────────────────────────────────────────
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%' and p.prosrc like '%require_step_up(%'),
  array['admin_add_member', 'admin_booking_cancel', 'admin_booking_contact', 'admin_booking_find', 'admin_bookings_cancel_future', 'admin_delete_customer', 'admin_prepared_delete', 'admin_pro_refund_target', 'admin_pro_subscription_target', 'admin_refund_order',
    'admin_remove_member', 'admin_reset_member_mfa', 'admin_resolve_cancellation', 'admin_resolve_withdrawal', 'admin_set_reward',
    'admin_set_role', 'admin_set_subscription'], '12 the seventeen functions that ask for a fresh code');
create temporary table step_calls (call text);
insert into step_calls values
  ('admin_add_member(''ben@example.com'', ''viewer'')'), ('admin_delete_customer(pg_temp.who(''ben''))'), ('admin_prepared_delete(null)'),
  ('admin_booking_cancel(null, null)'), ('admin_booking_contact(null, null)'), ('admin_booking_find(null)'), ('admin_bookings_cancel_future(null)'),
  ('admin_pro_refund_target(null, null)'), ('admin_pro_subscription_target(null, ''cancel'')'), ('admin_refund_order(null)'),
  ('admin_remove_member(pg_temp.who(''dan''))'), ('admin_reset_member_mfa(pg_temp.who(''dan''))'),
  ('admin_resolve_cancellation(null, ''scheduled'', null)'), ('admin_resolve_withdrawal(null, ''accepted'')'),
  ('admin_set_reward(pg_temp.who(''ben''), ''pro_for_life'', false)'), ('admin_set_role(pg_temp.who(''dan''), ''editor'')'),
  ('admin_set_subscription(pg_temp.who(''ben''), ''cancel'', ''pro'', ''active'')');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 11);
select is(pg_temp.error_of('select public.' || call), '42501 linkyo:stepUpRequired', '13 11 minutes old: ' || call) from step_calls;
select is((select role::text from public.team_members where user_id = pg_temp.who('dan')), 'viewer', '13 and nothing changed');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 9);
select lives_ok($$ select public.admin_set_role(pg_temp.who('dan'), 'editor') $$, '13 9 minutes old: the role changes');
select lives_ok($$ select public.admin_set_role(pg_temp.who('dan'), 'viewer') $$, '13 and back');

create function pg_temp.asks(why text) returns text language sql as $$
  select is(pg_temp.error_of('select public.admin_set_role(pg_temp.who(''dan''), ''editor'')'), '42501 linkyo:stepUpRequired', '14 asks: ' || why);
$$;
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 10.02); select pg_temp.asks('just past 10 minutes');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', -2); select pg_temp.asks('a code from the future');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2'); select pg_temp.asks('no totp entry');
create function pg_temp.amr(value jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', case when value is null then current_setting('request.jwt.claims')::jsonb - 'amr'
    else jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}', value) end::text, true);
$$;
select pg_temp.amr(null); select pg_temp.asks('no amr');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2'); select pg_temp.amr('{"method": "totp"}'); select pg_temp.asks('amr is an object');
select pg_temp.amr('["totp", 1, null]'); select pg_temp.asks('amr holds words');
select pg_temp.amr('[{"method": "totp", "timestamp": "now"}, {"method": "totp"}]'); select pg_temp.asks('a time that is no number');

select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 30);
select lives_ok($$ select public.admin_set_subscription(pg_temp.who('ben'), 'plan', 'pro', 'active') $$, '15 giving Pro asks nothing');
select lives_ok($$ select public.admin_set_subscription(pg_temp.who('ben'), 'trial', 'pro', 'trialing') $$, '15 a trial asks nothing');
select is(pg_temp.error_of('select public.admin_set_subscription(pg_temp.who(''ben''), ' || c || ')'), '42501 linkyo:stepUpRequired', '15 taking Pro away asks: ' || c)
  from unnest(array['''plan'', ''free''', '''plan'', ''pro'', ''canceled''', '''plan'', ''pro'', null', '''plan'', ''pro'', ''past_due''', '''cancel'', ''pro'', ''active''', '''plan'', null']) c;
select lives_ok($$ select public.admin_set_reward(pg_temp.who('ben'), 'pro_for_life', true) $$, '15 giving Pro for life asks nothing');
select is(pg_temp.error_of('select public.admin_set_reward(pg_temp.who(''ben''), ''pro_for_life'', ' || v || ')'), '42501 linkyo:stepUpRequired', '15 taking it away asks: ' || v)
  from unnest(array['false', 'null']) v;

select pg_temp.switch(false);
select pg_temp.act('cara');
select lives_ok($$ select public.admin_set_role(pg_temp.who('dan'), 'editor') $$, '17 off: no step-up');
select is(pg_temp.error_of('select public.require_step_up(true)'), '42501 linkyo:mfaRequired', '17 always: aal1 is refused while the switch is off');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 11);
select is(pg_temp.error_of('select public.require_step_up(true)'), '42501 linkyo:stepUpRequired', '17 always: an old code is refused while the switch is off');
select is(pg_temp.error_of('select public.require_step_up(null)'), '42501 linkyo:stepUpRequired', '17 null counts as always');

-- ── 18–20 Registering ───────────────────────────────────────────────────────────────────────
insert into public.team_members (user_id, role) values (pg_temp.who('omar'), 'owner');
insert into s select 'omar-factor', pg_temp.factor('omar');
insert into s select 'omar2', pg_temp.session('omar', pg_temp.at('omar-factor'));
insert into s select 'omar1', pg_temp.session('omar');
select pg_temp.act('omar', pg_temp.at('omar2'), 'aal2', 0);
create function pg_temp.registering(factor uuid) returns text language sql as $$
  select pg_temp.error_of(format('select public.team_mfa_register(%L)', factor));
$$;
select ok((public.admin_me() -> 'mfa') @> jsonb_build_object('state', 'foreign', 'factor', pg_temp.at('omar-factor'), 'here', false, 'mailFresh', false), '20 a verified factor nobody registered is "foreign"');
select is(pg_temp.registering(pg_temp.at('omar-factor')), 'P0001 linkyo:mailCodeRequired', '19 a fresh otp in the token without the server''s proof (a link, the hand-off, a password) is not enough');
select is(public.team_mail_proof(pg_temp.who('ben'), pg_temp.session('ben')), false, '18 no proof is kept for a customer');
select is(public.team_mail_proof(pg_temp.who('omar'), pg_temp.at('cara2')), false, '18 nor for somebody else''s session');
select is(public.team_mail_proof(pg_temp.who('omar'), pg_temp.at('omar1')), true, '18 a proof is kept for the member''s own session');
select is(pg_temp.registering(pg_temp.at('omar-factor')), 'P0001 linkyo:mailCodeRequired', '19 the proof of another session does not count');
select is(public.team_mail_proof(pg_temp.who('omar'), pg_temp.at('omar2')), true, '18 the newest proof replaces it');
update public.team_mail_proofs set proven_at = now() - interval '60 minutes' where user_id = pg_temp.who('omar');
select is(pg_temp.registering(pg_temp.at('omar-factor')), 'P0001 linkyo:mailCodeRequired', '19 60 minutes later it no longer counts');
update public.team_mail_proofs set proven_at = now() - interval '59 minutes' where user_id = pg_temp.who('omar');
select is(pg_temp.registering(pg_temp.at('cara-factor')), '42501 linkyo:mfaRequired', '19 another member''s factor');
select is(pg_temp.registering(null), '42501 linkyo:mfaRequired', '19 no factor');
select pg_temp.act('omar', pg_temp.at('omar1'));
select is(pg_temp.registering(pg_temp.at('omar-factor')), '42501 linkyo:mfaRequired', '19 a session without the second step');
insert into s select 'omar-other', pg_temp.factor('omar');
insert into s select 'omar3', pg_temp.session('omar', pg_temp.at('omar-other'));
select pg_temp.act('omar', pg_temp.at('omar3'), 'aal2', 0);
select is(pg_temp.registering(pg_temp.at('omar-factor')), '42501 linkyo:mfaRequired', '19 a session raised by another factor');
select pg_temp.act('ben', pg_temp.session('ben'), 'aal2', 0);
select is(pg_temp.registering(pg_temp.at('omar-factor')), '42501 linkyo:forbidden', '19 not on the team');
select pg_temp.act('omar', pg_temp.at('omar2'), 'aal2', 0);
select is(pg_temp.registering(pg_temp.at('omar-factor')), 'none', '18 all of it together registers');
select is(pg_temp.registering(pg_temp.at('omar-factor')), 'none', '18 the same factor again is fine');
select is((select count(*)::int from public.audit_log where action = 'member.mfa' and target = 'omar@example.com'), 1, '18 one entry in the log');
select ok((select mfa_factor_id = pg_temp.at('omar-factor') and mfa_since = now() from public.team_members where user_id = pg_temp.who('omar')), '18 the member row holds it');
select is(pg_temp.registering(pg_temp.at('omar-other')), 'P0001 linkyo:resetRequired', '19 a second factor needs a reset');
savepoint removed;
delete from auth.mfa_factors where id = pg_temp.at('omar-factor');
select is(pg_temp.registering(pg_temp.at('omar-other')), 'P0001 linkyo:resetRequired', '19 also after the first is gone');
rollback to removed;

-- ── 26 The Team screen ──────────────────────────────────────────────────────────────────────
savepoint lost;
delete from auth.mfa_factors where user_id = pg_temp.who('omar');
insert into public.team_members (user_id, role) values (pg_temp.who('ben'), 'viewer');
select is(pg_temp.factor('ben') is not null, true, '26 (a factor for ben)');
select is((select jsonb_object_agg(m ->> 'email', jsonb_build_array(m -> 'mfa', m ->> 'mfaSince' is not null)) from jsonb_array_elements(public.admin_team()) m),
  '{"cara@example.com": ["registered", true], "alma@example.com": ["registered", true], "omar@example.com": ["lost", false], "dan@example.com": ["none", false], "ben@example.com": ["foreign", false]}'::jsonb,
  '26 admin_team names each member''s state');
rollback to lost;

-- ── 21–23 Resetting, removing, the last owner ───────────────────────────────────────────────
select pg_temp.switch(true);
select pg_temp.act('alma', pg_temp.at('alma2'), 'aal2', 1);
select is(pg_temp.error_of('select public.admin_reset_member_mfa(pg_temp.who(''omar''))'), '42501 linkyo:forbidden', '21 an admin may not reset');
select pg_temp.act('cara', pg_temp.at('cara2'), 'aal2', 1);
insert into s select 'ben-factor', pg_temp.factor('ben');
select is(pg_temp.error_of('select public.admin_reset_member_mfa(pg_temp.who(''ben''))'), 'P0001 linkyo:notFound', '21 a customer is not reset');
select is(pg_temp.error_of('select public.admin_reset_member_mfa(gen_random_uuid())'), 'P0001 linkyo:notFound', '21 nor an unknown id');
select is((select count(*)::int from auth.mfa_factors where user_id = pg_temp.who('ben')), 1, '21 the customer''s factor stays');
select lives_ok($$ select public.admin_reset_member_mfa(pg_temp.who('omar')) $$, '21 an owner resets another owner');
select ok(not exists (select 1 from auth.mfa_factors where user_id = pg_temp.who('omar')) and not exists (select 1 from auth.sessions where user_id = pg_temp.who('omar'))
  and not exists (select 1 from public.team_mail_proofs where user_id = pg_temp.who('omar'))
  and (select mfa_factor_id is null and mfa_since is null from public.team_members where user_id = pg_temp.who('omar')), '21 factor, sessions, proof and registration are gone');
select is((select count(*)::int from public.audit_log where action = 'member.mfa_reset' and target = 'omar@example.com' and actor = 'cara@example.com'), 1, '21 one entry in the log');
select lives_ok($$ select public.admin_remove_member(pg_temp.who('ben')) $$, '22 removing somebody who is not on the team');
select is((select count(*)::int from auth.mfa_factors where user_id = pg_temp.who('ben')), 1, '22 leaves their factor alone');
select lives_ok($$ select public.admin_remove_member(pg_temp.who('alma')) $$, '22 removing a member');
select ok(exists (select 1 from auth.users where id = pg_temp.who('alma')) and not exists (select 1 from auth.mfa_factors where user_id = pg_temp.who('alma')), '22 keeps the account, removes the factor');
select lives_ok($$ select public.admin_remove_member(pg_temp.who('omar')) $$, '23 (only one owner is left)');
select is(pg_temp.error_of('select public.admin_add_member(''cara@example.com'', ''viewer'')'), 'P0001 linkyo:lastOwner', '23 the only owner cannot be demoted by adding them again');
select lives_ok($$ select public.admin_add_member('omar@example.com', 'owner') $$, '23 with a second owner');
select lives_ok($$ select public.admin_add_member('cara@example.com', 'viewer') $$, '23 it works');
select is((select role::text from public.team_members where user_id = pg_temp.who('cara')), 'viewer', '23 and the role changed');
update public.team_members set role = 'owner' where user_id = pg_temp.who('cara');
savepoint self;
select lives_ok($$ select public.admin_reset_member_mfa(pg_temp.who('cara')) $$, '21 an owner resets themselves');
select pg_temp.refused('the owner''s old token after the reset');
rollback to self;

-- ── 24–25 The database owner's two lines ────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true);
select pg_temp.switch(false);
select is(pg_temp.error_of('select public.team_mfa_require(true)'), 'P0001 linkyo:notEnrolled: dan@example.com, omar@example.com', '24 it names who is missing');
select is((select mfa_required from public.team_settings), false, '24 and the switch stays off');
insert into s select 'dan2', pg_temp.enrolled('dan');
insert into s select 'omar4', pg_temp.enrolled('omar');
select is(public.team_mfa_require(true), '{"mfaRequired": true, "owners": 2, "note": null}'::jsonb, '24 with everybody set up it goes on');
select is((select actor from public.audit_log where action = 'team.mfa_on'), 'system', '24 the log says so');
select lives_ok($$ select public.team_mfa_reset(' OMAR@example.com ') $$, '25 the reset works while the switch is on');
select is((select public.team_mfa_state(pg_temp.who('omar')) ->> 'state'), 'none', '25 the owner can set it up again');
select is(pg_temp.error_of('select public.team_mfa_reset(''nobody@example.com'')'), 'P0001 linkyo:notFound', '25 an unknown address');
select is(public.team_mfa_require(false) ->> 'mfaRequired', 'false', '24 off works with somebody missing');
delete from public.team_settings;
select is(public.team_mfa_required(), false, '24 a missing row counts as off');
select is(public.team_mfa_require(false) ->> 'mfaRequired', 'false', '24 and comes back');
delete from public.team_members;
select matches(pg_temp.error_of('select public.team_mfa_require(true)'), 'no owner', '24 refused without an owner');

select * from finish();
rollback;
