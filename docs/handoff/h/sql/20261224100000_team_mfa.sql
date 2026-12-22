-- A second factor for the team area (programme H2.1; ADR <n>; ADR 0110 §15 and decision 30).
--
-- It changes nobody's access when it is applied: team_settings.mfa_required is false. While it is true, every team
-- permission also needs a session raised by the member's own registered authenticator app, and actions that move money,
-- delete an account or change rights need a code typed in the last 10 minutes.
--
-- New: tables team_settings (one row, the switch) and team_mail_proofs (who typed the code from their mailbox, when, in
-- which session); team_members.mfa_factor_id and mfa_since; team_mfa_required(), team_mfa_session(), team_mfa_ok(),
-- team_mfa_state(member), session_code_at(), team_mail_fresh(), require_step_up(always), team_mfa_clear(member)
-- (internal); team_mail_proof(member, signed_in_session) (the server, after a typed sign-in code);
-- team_mfa_register(factor) (a member, for themselves); admin_reset_member_mfa(member) (owners); team_mfa_require(on)
-- and team_mfa_reset(email) (the database owner in the SQL editor only).
--
-- Changed, each copied whole, same signature and grants: has_permission, require_permission, admin_me, admin_team,
-- admin_add_member, admin_set_role, admin_remove_member, admin_delete_customer, admin_set_subscription (from
-- 20261119100200_team.sql); admin_set_reward (20261121120000_referrals.sql); admin_refund_order,
-- admin_resolve_withdrawal, admin_resolve_cancellation (20261123100500_team_fixes.sql); admin_pro_refund_target,
-- admin_pro_subscription_target (20261124100100_admin_money.sql). The policy "team members see the team" asks for the
-- second factor too.
--
-- Tests: supabase/tests/team_mfa.test.sql. Recovery: docs/TEAM_MFA.md. Hosted: docs/SUPABASE_SETUP.md entry 27, go-live
-- row 16. Never apply it to the hosted project without the founder's go-ahead. The app works without it.
--
-- Rollback (in this order; first reset each member, or their factor stays and Supabase then refuses a change of their
-- e-mail without a code that no screen asks for):
--   select public.team_mfa_reset(u.email) from public.team_members m join auth.users u on u.id = m.user_id;
--   alter policy "team members see the team" on public.team_members using (public.my_team_role() is not null);
--   -- restore whole, as create or replace, the 15 functions named above from the files named above;
--   drop function public.admin_reset_member_mfa(uuid), public.team_mfa_register(uuid), public.team_mfa_reset(text),
--     public.team_mfa_require(boolean), public.team_mail_proof(uuid, uuid), public.team_mfa_clear(uuid),
--     public.require_step_up(boolean), public.team_mail_fresh(), public.session_code_at(), public.team_mfa_state(uuid),
--     public.team_mfa_ok(), public.team_mfa_session(), public.team_mfa_required();
--   drop table public.team_mail_proofs, public.team_settings;
--   alter table public.team_members drop column mfa_factor_id, drop column mfa_since;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.admin_set_reward(uuid,public.reward_kind,boolean,text)') is null then
    raise exception 'team_mfa needs 20261121120000_referrals.sql first';
  end if;
  if to_regprocedure('public.admin_pro_subscription_target(uuid,text)') is null then
    raise exception 'team_mfa needs 20261124100100_admin_money.sql first';
  end if;
  if to_regprocedure('public.admin_moderate(uuid,text,text,text,text,uuid)') is null then
    raise exception 'team_mfa needs 20261204100000_manual_publishing.sql first';
  end if;
  if to_regclass('auth.mfa_factors') is null or not exists (
       select 1 from pg_attribute where attrelid = 'auth.sessions'::regclass and attname = 'factor_id' and not attisdropped) then
    raise exception 'team_mfa needs Supabase Auth with its MFA tables';
  end if;
  -- Without this the reset cannot remove a factor. A warning, not an error: this file must never hold up later ones.
  if not has_table_privilege(current_user, 'auth.mfa_factors', 'delete') then
    raise warning 'team_mfa: % may not delete from auth.mfa_factors; do not switch mfa_required on', current_user;
  end if;
end;
$$;

-- ── The switch, the member's own factor, the proof from the mailbox ─────────────────────────
/** The team's own settings: one row. Only the database owner changes it (SQL editor), never the app. */
create table public.team_settings (
  id boolean primary key default true check (id),
  mfa_required boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.team_settings default values;
alter table public.team_settings enable row level security;
revoke all on public.team_settings from public, anon, authenticated, service_role;
-- scripts/check-bookings-live.mjs (B8) reads it.
grant select on public.team_settings to service_role;

-- The member's registered second factor (auth.mfa_factors.id). No foreign key: a factor that is gone must show as gone
-- ('lost'), not free the member for a new one.
alter table public.team_members
  add column mfa_factor_id uuid,
  add column mfa_since timestamptz,
  add constraint mfa_both check ((mfa_factor_id is null) = (mfa_since is null));

/**
 * The last time a member typed the 6-digit code from their mailbox, and in which session. Supabase's own `amr` cannot
 * say that: a link and the iPhone app's hand-off give the same 'otp' entry without anybody opening the mailbox.
 */
create table public.team_mail_proofs (
  user_id uuid primary key references public.team_members (user_id) on delete cascade,
  session_id uuid not null,
  proven_at timestamptz not null default now()
);
alter table public.team_mail_proofs enable row level security;
-- No policies and no rights: only the functions below touch it.
revoke all on public.team_mail_proofs from public, anon, authenticated, service_role;

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────
/** Whether the team must use the second factor. A missing row counts as off. */
create function public.team_mfa_required() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select mfa_required from public.team_settings where id), false);
$$;

/**
 * Whether this session was raised by the caller's registered factor: the token says aal2, its session still exists in
 * auth.sessions, that session's factor is the registered one, and the factor is still there and verified. So a reset or
 * a sign-out ends team access at once, not when the token runs out, and a factor added later by someone else counts
 * for nothing.
 */
create function public.team_mfa_session() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := auth.jwt();
  session_ref text := claims ->> 'session_id';
begin
  if claims ->> 'aal' is distinct from 'aal2' or session_ref is null
     or session_ref !~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    join auth.mfa_factors f on f.id = m.mfa_factor_id and f.user_id = m.user_id
      and f.factor_type = 'totp' and f.status = 'verified'
    join auth.sessions s on s.id = session_ref::uuid and s.user_id = m.user_id and s.factor_id = f.id
    where m.user_id = auth.uid()
  );
end;
$$;

/** May this session use the team area: the second factor is not required, or this session has it. */
create function public.team_mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select case when public.team_mfa_required() then public.team_mfa_session() else true end;
$$;

/**
 * Where a member stands, for admin_me() and admin_team() alike: { state, factor, since }. 'none': no factor;
 * 'registered': their own, live; 'foreign': a verified factor nobody registered (a set-up cut off, or somebody else's);
 * 'lost': registered, but gone at Supabase. Null for anybody who is not on the team.
 */
create function public.team_mfa_state(member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'state', case when r.id is not null then 'registered' when m.mfa_factor_id is not null then 'lost'
                  when f.id is not null then 'foreign' else 'none' end,
    'factor', case when m.mfa_factor_id is null then f.id else r.id end,
    'since', case when r.id is not null then m.mfa_since end)
  from public.team_members m
  left join auth.mfa_factors r on r.id = m.mfa_factor_id and r.user_id = m.user_id
    and r.factor_type = 'totp' and r.status = 'verified'
  left join lateral (
    select x.id from auth.mfa_factors x
    where x.user_id = m.user_id and x.factor_type = 'totp' and x.status = 'verified'
    order by x.created_at desc limit 1) f on true
  where m.user_id = team_mfa_state.member;
$$;

/** When this session's last authenticator code was typed (the 'totp' entry of the token's amr), or null. A refresh keeps the time. */
create function public.session_code_at() returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  entries jsonb := auth.jwt() -> 'amr';
  latest numeric;
begin
  if entries is null or jsonb_typeof(entries) <> 'array' then
    return null;
  end if;
  select max(case when jsonb_typeof(e) = 'object' and jsonb_typeof(e -> 'timestamp') = 'number'
                  then (e ->> 'timestamp')::numeric end) into latest
  from jsonb_array_elements(entries) e
  where jsonb_typeof(e) = 'object' and e ->> 'method' = 'totp';
  return to_timestamp(latest::double precision);
end;
$$;

/** Whether the code from the mailbox was typed in this very session in the last 60 minutes. */
create function public.team_mail_fresh() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_mail_proofs p
    where p.user_id = auth.uid() and p.session_id::text = auth.jwt() ->> 'session_id'
      and p.proven_at > now() - interval '60 minutes');
$$;

/**
 * The step-up: a code from the registered factor, typed in this session in the last 10 minutes; otherwise
 * 'linkyo:stepUpRequired' (or 'linkyo:mfaRequired' when the session has no second step at all). Nothing while the
 * team need not use the factor, except with `always` (visitor data, ADR 0110 §15). Call it right after
 * require_permission(), before anything is read or locked.
 */
create function public.require_step_up(always boolean default false) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  typed_at timestamptz;
begin
  if not coalesce(always, true) and not public.team_mfa_required() then
    return;
  end if;
  if not public.team_mfa_session() then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  typed_at := public.session_code_at();
  if typed_at is null or typed_at <= now() - interval '10 minutes' or typed_at > now() + interval '1 minute' then
    raise exception 'linkyo:stepUpRequired' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.team_mfa_required(), public.team_mfa_session(), public.team_mfa_state(uuid),
  public.session_code_at(), public.team_mail_fresh(), public.require_step_up(boolean)
  from public, anon, authenticated, service_role;
-- The team_members policy runs as the reader, so signed-in accounts may ask. It says nothing about anyone else.
revoke execute on function public.team_mfa_ok() from public, anon, service_role;
grant execute on function public.team_mfa_ok() to authenticated;

/**
 * The server calls this right after a member typed the 6-digit code from their mailbox (/api/auth/verify), never for a
 * link, a password or the iPhone app's hand-off. True when it was kept: only for a team member's own live session.
 */
create function public.team_mail_proof(member uuid, signed_in_session uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.team_mail_proofs as p (user_id, session_id, proven_at)
  select m.user_id, s.id, now()
  from public.team_members m
  join auth.sessions s on s.id = team_mail_proof.signed_in_session and s.user_id = m.user_id
  where m.user_id = team_mail_proof.member
  on conflict (user_id) do update set session_id = excluded.session_id, proven_at = excluded.proven_at;
  return found;
end;
$$;
revoke execute on function public.team_mail_proof(uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_mail_proof(uuid, uuid) to service_role;

-- ── The two checks everything stands on ─────────────────────────────────────────────────────
-- `case`, not `and`: customers, for whom policies call this per row, stop at the first lookup.
create or replace function public.has_permission(wanted text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when exists (
    select 1 from public.team_members m
    join public.role_permissions r on r.role = m.role
    where m.user_id = auth.uid() and r.permission = wanted
  ) then public.team_mfa_ok() else false end;
$$;

create or replace function public.require_permission(wanted text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.has_permission(wanted) then
    return;
  end if;
  -- The role allows it, so what is missing is the second factor: the console then asks for the code.
  if exists (
    select 1 from public.team_members m
    join public.role_permissions r on r.role = m.role
    where m.user_id = auth.uid() and r.permission = wanted
  ) then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  raise exception 'linkyo:forbidden' using errcode = '42501';
end;
$$;

-- The one policy that asked for the role without has_permission().
alter policy "team members see the team" on public.team_members
  using (public.my_team_role() is not null and public.team_mfa_ok());

-- ── Reading the team ────────────────────────────────────────────────────────────────────────
/**
 * The caller's role, permissions and second factor; null when the caller is not on the team. The one team function that
 * answers without the second factor: the console's gate reads here what to ask for. Without it `permissions` is empty.
 */
create or replace function public.admin_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  my_role public.team_role := public.my_team_role();
  passed boolean;
  step jsonb;
begin
  if my_role is null then
    return null;
  end if;
  passed := public.team_mfa_ok();
  step := public.team_mfa_state(auth.uid());
  return jsonb_build_object(
    'role', my_role,
    'email', (select email from auth.users where id = auth.uid()),
    'permissions', case when passed then
      (select coalesce(jsonb_agg(permission order by permission), '[]'::jsonb)
       from public.role_permissions where role = my_role) else '[]'::jsonb end,
    'mfa', jsonb_build_object(
      'required', public.team_mfa_required(),
      'ok', passed,
      'here', public.team_mfa_session(),
      'state', step -> 'state',
      'factor', step -> 'factor',
      'mailFresh', public.team_mail_fresh())
  );
end;
$$;

create or replace function public.admin_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.my_team_role() is null then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  if not public.team_mfa_ok() then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.user_id, 'email', u.email, 'role', m.role, 'addedAt', m.added_at,
      'name', coalesce(nullif(s.page #>> '{profile,displayName}', ''), split_part(u.email, '@', 1)),
      'mfa', public.team_mfa_state(m.user_id) ->> 'state', 'mfaSince', public.team_mfa_state(m.user_id) ->> 'since'
    ) order by m.added_at)
    from public.team_members m
    join auth.users u on u.id = m.user_id
    left join public.sites s on s.profile_id = m.user_id
  ), '[]'::jsonb);
end;
$$;

-- ── Actions that need a fresh code ──────────────────────────────────────────────────────────
-- In each, require_step_up() stands directly after require_permission(): before anything is read, locked or refused.
/** Adds someone who already has an account to the team (they sign up first). */
create or replace function public.admin_add_member(member_email text, member_role public.team_role) returns void
language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  -- One change of the team at a time: two owners who demote each other must not both pass the last-owner count.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:team', 0));
  select id into member from auth.users where lower(email) = lower(trim(member_email));
  if member is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  -- The same guard as admin_set_role: adding the only owner again with another role would leave the team without one.
  if member_role <> 'owner'
     and (select role from public.team_members where user_id = member) = 'owner'
     and (select count(*) from public.team_members where role = 'owner') = 1 then
    raise exception 'linkyo:lastOwner' using errcode = 'P0001';
  end if;
  insert into public.team_members (user_id, role, added_by) values (member, member_role, auth.uid())
  on conflict (user_id) do update set role = excluded.role;
  perform public.audit('member.add', member, lower(trim(member_email)), jsonb_build_object('role', member_role));
end;
$$;

create or replace function public.admin_set_role(member uuid, member_role public.team_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  -- One change of the team at a time: two owners who demote each other must not both pass the last-owner count.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:team', 0));
  if member_role <> 'owner'
     and (select role from public.team_members where user_id = member) = 'owner'
     and (select count(*) from public.team_members where role = 'owner') = 1 then
    raise exception 'linkyo:lastOwner' using errcode = 'P0001';
  end if;
  update public.team_members set role = member_role where user_id = member;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('member.role', member, coalesce((select email from auth.users where id = member), ''),
    jsonb_build_object('role', member_role));
end;
$$;

create or replace function public.admin_remove_member(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  -- One change of the team at a time: two owners who demote each other must not both pass the last-owner count.
  perform pg_advisory_xact_lock(hashtextextended('linkyo:team', 0));
  if (select role from public.team_members where user_id = member) = 'owner'
     and (select count(*) from public.team_members where role = 'owner') = 1 then
    raise exception 'linkyo:lastOwner' using errcode = 'P0001';
  end if;
  delete from public.team_members where user_id = member;
  if found then
    -- They keep a customer account: with a factor left, Supabase would ask for a code no customer screen can take.
    delete from auth.mfa_factors where user_id = member;
  end if;
  perform public.audit('member.remove', member, coalesce((select email from auth.users where id = member), ''));
end;
$$;

/** Deletes a customer and everything they own. Owners only; never yourself or a team member. */
create or replace function public.admin_delete_customer(customer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  label text := public.customer_label(customer);
begin
  perform public.require_permission('customers.delete');
  perform public.require_step_up();
  if customer = auth.uid() or exists (select 1 from public.team_members where user_id = customer) then
    raise exception 'linkyo:notYourself' using errcode = 'P0001';
  end if;
  delete from auth.users where id = customer;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('customer.delete', customer, coalesce(label, ''));
end;
$$;

/**
 * Changes a subscription by hand (support cases; Stripe will write the same table). `action` is
 * what the console did, for the activity log: plan, trial, cancel or resume.
 */
create or replace function public.admin_set_subscription(
  customer uuid,
  action text,
  plan public.plan,
  status public.subscription_status default null,
  started_at timestamptz default null,
  trial_ends_at timestamptz default null,
  canceled_at timestamptz default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('billing.manage');
  -- Taking Pro away asks for a fresh code. has_pro() counts 'active' and 'trialing' only, so any other status ends it.
  if action = 'cancel' or not coalesce(admin_set_subscription.plan = 'pro'
       and admin_set_subscription.status in ('active', 'trialing'), false) then
    perform public.require_step_up();
  end if;
  if action not in ('plan', 'trial', 'cancel', 'resume') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = customer) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  insert into public.subscriptions as s (profile_id, plan, status, started_at, trial_ends_at, canceled_at)
  values (
    customer, admin_set_subscription.plan,
    case when admin_set_subscription.plan = 'free' then null else admin_set_subscription.status end,
    admin_set_subscription.started_at, admin_set_subscription.trial_ends_at, admin_set_subscription.canceled_at
  )
  on conflict (profile_id) do update set
    plan = excluded.plan, status = excluded.status, started_at = excluded.started_at,
    trial_ends_at = excluded.trial_ends_at, canceled_at = excluded.canceled_at;
  perform public.audit('customer.' || action, customer, public.customer_label(customer),
    jsonb_build_object('plan', admin_set_subscription.plan, 'status', admin_set_subscription.status));
end;
$$;

/** Give or remove a reward by hand. Pro for life needs billing.manage. */
create or replace function public.admin_set_reward(customer uuid, kind public.reward_kind, granted boolean, why text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission(case when kind = 'pro_for_life' then 'billing.manage' else 'customers.manage' end);
  -- Taking Pro for life away is ending a paid right by hand, like admin_set_subscription.
  if kind = 'pro_for_life' and granted is not true then
    perform public.require_step_up();
  end if;
  if not exists (select 1 from public.profiles where id = customer) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if granted then
    -- The conflict target names the key, not its columns: `kind` is also this function's argument.
    insert into public.rewards (profile_id, kind, source) values (customer, admin_set_reward.kind, 'team')
    on conflict on constraint rewards_pkey do update set revoked_at = null, revoked_by = null, revoke_reason = null;
  else
    update public.rewards w set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = left(coalesce(why, ''), 200)
    where w.profile_id = customer and w.kind = admin_set_reward.kind and w.revoked_at is null;
    if not found then
      raise exception 'linkyo:notFound' using errcode = 'P0001';
    end if;
    if kind = 'verification_review' then
      update public.verification_requests set state = 'declined', decline_reason = 'other', decided_at = now(),
        reviewer_id = auth.uid()
      where profile_id = customer and state = 'requested';
    end if;
  end if;
  perform public.audit(case when granted then 'reward.restore' else 'reward.revoke' end, customer,
    public.customer_label(customer), jsonb_build_object('kind', kind, 'why', left(coalesce(why, ''), 200)));
end;
$$;

/** approve (sets the blue check, as admin_set_verified does) or decline (with a reason). */
create or replace function public.admin_review_verification(request uuid, decision text, reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  found_request public.verification_requests;
begin
  perform public.require_permission('creators.verify');
  if decision is null or decision not in ('approve', 'decline') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  select * into found_request from public.verification_requests where id = request for update;
  if found_request.id is null or found_request.state <> 'requested' then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if found_request.profile_id = auth.uid() then
    raise exception 'linkyo:notYourself' using errcode = 'P0001';
  end if;
  if decision = 'approve' then
    update public.profiles set verified = true where id = found_request.profile_id;
    -- sites_guard copies the badge into the page, as admin_set_verified does.
    update public.sites set updated_at = now() where profile_id = found_request.profile_id;
    update public.verification_requests set state = 'approved', reviewer_id = auth.uid(), decided_at = now()
    where id = request;
  else
    if reason is null or reason not in ('profileNotLinked', 'identityUnclear', 'impersonation', 'other') then
      raise exception 'linkyo:invalidAction' using errcode = 'P0001';
    end if;
    update public.verification_requests set state = 'declined', decline_reason = reason, reviewer_id = auth.uid(),
      decided_at = now()
    where id = request;
  end if;
  perform public.audit('verification.' || decision, found_request.profile_id,
    public.customer_label(found_request.profile_id), jsonb_build_object('request', request, 'reason', reason));
end;
$$;

/**
 * The team decides to refund an order (the voluntary money-back or any full refund). Called as the
 * team member before the route asks Stripe: checks `billing.manage`, writes who decided it into the
 * activity log and the order's timeline, and answers what to refund. Refused (linkyo:locked)
 * - while a withdrawal waits: that refund is decided under "withdrawals and cancellations", or it
 *   would be booked as the once-per-account money-back;
 * - once the order is withdrawn, or refunded under a kind the team chose. An order Stripe's report
 *   marked 'goodwill' stays open, so a refund whose record failed can be sent again.
 */
create or replace function public.admin_refund_order(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_order public.orders;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  select * into found_order from public.orders o where o.id = target for update;
  if found_order.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if found_order.withdrawal_pending or found_order.status = 'withdrawn'
     or (found_order.status = 'refunded' and found_order.refund_kind is distinct from 'goodwill') then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  if found_order.stripe_payment_intent is not null then
    -- One timeline entry per member, however often the request is sent again.
    if not exists (
      select 1 from public.order_events e
      where e.order_id = found_order.id and e.kind = 'refund_requested' and e.actor = auth.uid()
    ) then
      perform public.order_event(found_order.id, 'refund_requested', jsonb_build_object('amount', found_order.amount_cents));
    end if;
    perform public.audit('order.refund', found_order.profile_id, found_order.number,
      jsonb_build_object('order', found_order.id, 'amountCents', found_order.amount_cents));
  end if;
  return jsonb_build_object(
    'paymentIntent', found_order.stripe_payment_intent,
    'amountCents', found_order.amount_cents,
    'voluntaryUsed', found_order.profile_id is not null and exists (
      select 1 from public.orders x
      where x.profile_id = found_order.profile_id and x.id <> found_order.id and x.refund_kind = 'voluntary'
    )
  );
end;
$$;

/**
 * The team decides a withdrawal. 'rejected' needs a note; 'accepted' waits for the refund, or ends
 * the order at once when nothing is refunded. Returns what the route needs for Stripe and the e-mail.
 *
 * The request is finished (`handled_at`) only when nothing is left to do: at once for a rejection
 * and for an acceptance without a refund; for an acceptance with a refund when the refund is on
 * record (record_refund, settle_withdrawal). Until then it stays in the open list with its deadline,
 * and the route can finish the same decision again.
 *
 * One contract is withdrawn once: accepting is refused (linkyo:locked) when the order is already
 * withdrawn or refunded, the Pro contract already reversed, or another declaration for the same
 * contract was accepted. A second declaration is then only marked as handled.
 *
 * Locks: the contract first (order or entitlement), then the declaration, as record_refund does.
 */
create or replace function public.admin_resolve_withdrawal(
  target uuid, decision text, note text default null, refund_cents integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_withdrawal public.withdrawals;
  found_order public.orders;
  found_entitlement public.entitlements;
  finished boolean;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  if decision is null or decision not in ('accepted', 'rejected')
     or (decision = 'rejected' and nullif(trim(note), '') is null)
     or refund_cents < 0 then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into found_withdrawal from public.withdrawals w where w.id = target;
  if found_withdrawal.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  select * into found_order from public.orders o where o.id = found_withdrawal.order_id for update;
  select * into found_entitlement from public.entitlements e where e.id = found_withdrawal.entitlement_id for update;
  select * into found_withdrawal from public.withdrawals w where w.id = target for update;
  if found_withdrawal.decision is not null or found_withdrawal.handled_at is not null then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  if decision = 'accepted' then
    if found_order.id is not null and (
         found_order.status in ('refunded', 'withdrawn')
         or exists (select 1 from public.withdrawals x
                    where x.order_id = found_order.id and x.id <> target and x.decision = 'accepted')
       ) then
      raise exception 'linkyo:locked' using errcode = 'P0001';
    end if;
    if found_order.id is null and found_entitlement.id is not null and (
         found_entitlement.status = 'refunded'
         or exists (select 1 from public.withdrawals x
                    where x.entitlement_id = found_entitlement.id and x.id <> target and x.decision = 'accepted')
       ) then
      raise exception 'linkyo:locked' using errcode = 'P0001';
    end if;
    if found_order.id is not null and refund_cents > found_order.amount_cents then
      raise exception 'linkyo:invalid' using errcode = 'P0001';
    end if;
  end if;
  finished := decision = 'rejected'
    or (found_order.id is not null and refund_cents = 0)
    or (found_order.id is null and found_entitlement.id is null);
  update public.withdrawals w set
    decision = admin_resolve_withdrawal.decision,
    refund_cents = admin_resolve_withdrawal.refund_cents,
    note = coalesce(nullif(trim(admin_resolve_withdrawal.note), ''), w.note),
    handled_at = case when finished then now() end,
    handled_by = auth.uid()
  where w.id = target;
  if found_order.id is not null then
    if decision = 'rejected' then
      -- Work resumes, unless another declaration for this order still waits.
      update public.orders o set withdrawal_pending = o.status not in ('refunded', 'withdrawn') and exists (
        select 1 from public.withdrawals x
        where x.order_id = o.id and x.id <> target and x.handled_at is null
      )
      where o.id = found_order.id;
      perform public.order_event(found_order.id, 'withdrawal_rejected', jsonb_build_object('withdrawal', target));
    else
      perform public.order_event(found_order.id, 'withdrawal_accepted',
        jsonb_build_object('withdrawal', target, 'refundCents', refund_cents));
      if refund_cents = 0 then
        update public.orders o set status = 'withdrawn', withdrawn_at = now(), withdrawal_pending = false
        where o.id = found_order.id;
      end if;
    end if;
  end if;
  perform public.audit('withdrawal.' || decision, found_withdrawal.profile_id,
    coalesce(found_order.number, found_withdrawal.contract), jsonb_build_object('withdrawal', target, 'refundCents', refund_cents));
  return jsonb_build_object(
    'paymentIntent', coalesce(found_order.stripe_payment_intent, (
      select i.payment_intent from public.invoices i
      where found_entitlement.stripe_subscription_id is not null
        and i.subscription = found_entitlement.stripe_subscription_id and i.status = 'paid'
      order by i.at desc limit 1)),
    'subscription', found_entitlement.stripe_subscription_id,
    'accountEmail', (select u.email from auth.users u where u.id = found_withdrawal.profile_id),
    'locale', coalesce(found_order.locale, (select p.locale from public.profiles p where p.id = found_withdrawal.profile_id))
  );
end;
$$;

/**
 * The team decides a cancellation: scheduled (an ordinary one that was held or that Stripe did not
 * take when it arrived), ended, rejected or resumed. All but 'scheduled' need a note (for resumed:
 * the account holder's request from the account's e-mail). The route then calls Stripe and
 * confirm_cancellation. A decided cancellation stays decided (linkyo:locked): a second member's
 * stale list cannot end what the first one rejected, and nothing is done or mailed twice.
 */
create or replace function public.admin_resolve_cancellation(target uuid, decision text, note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_cancellation public.cancellations;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  if decision is null or decision not in ('scheduled', 'ended', 'rejected', 'resumed')
     or (decision <> 'scheduled' and nullif(trim(note), '') is null) then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into found_cancellation from public.cancellations c where c.id = target for update;
  if found_cancellation.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if not public.cancellation_step_allowed(found_cancellation.decision, decision)
     or (found_cancellation.decision is null and found_cancellation.handled_at is not null)
     or (decision = 'scheduled' and (found_cancellation.kind <> 'ordinary' or found_cancellation.decision is not null)) then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  update public.cancellations c set
    note = coalesce(nullif(trim(admin_resolve_cancellation.note), ''), c.note), handled_by = auth.uid()
  where c.id = target;
  perform public.audit('cancellation.' || decision, found_cancellation.profile_id, found_cancellation.contract,
    jsonb_build_object('cancellation', target, 'note', nullif(trim(note), '')));
  return jsonb_build_object(
    'subscription', (select e.stripe_subscription_id from public.entitlements e where e.id = found_cancellation.entitlement_id),
    'accountEmail', (select u.email from auth.users u where u.id = found_cancellation.profile_id)
  );
end;
$$;

/**
 * The team refunds a paid Pro invoice. Called as the member before the route asks Stripe: checks
 * `billing.manage` and answers what to refund (the log follows once Stripe refunded and it is on
 * record: admin_pro_money_done). Refused
 * with linkyo:notFound (not this customer's invoice) or linkyo:locked (not paid: failed or already
 * refunded; or a withdrawal of this subscription waits: that refund is decided under withdrawals
 * and cancellations). The route records it as Stripe's webhook does ('goodwill'): Pro goes on,
 * only an accepted withdrawal reverses the contract (record_refund).
 */
create or replace function public.admin_pro_refund_target(customer uuid, invoice text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_invoice public.invoices;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  select * into found_invoice from public.invoices i
  where i.id = admin_pro_refund_target.invoice and i.profile_id = admin_pro_refund_target.customer
  for update;
  if found_invoice.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if found_invoice.status <> 'paid' or (found_invoice.subscription is not null and exists (
       select 1 from public.withdrawals w
       join public.entitlements e on e.id = w.entitlement_id
       where e.stripe_subscription_id = found_invoice.subscription
         and w.handled_at is null and w.decision is distinct from 'rejected'
     )) then
    raise exception 'linkyo:locked' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'paymentIntent', found_invoice.payment_intent,
    'amountCents', found_invoice.amount_cents,
    'locale', (select p.locale from public.profiles p where p.id = admin_pro_refund_target.customer)
  );
end;
$$;

/**
 * The team ends a customer's Stripe Pro at the end of the paid period ('cancel') or takes that back
 * ('resume'). Called as the member before the route asks Stripe: checks `billing.manage` and answers
 * the subscription (the log follows once Stripe did it: admin_pro_money_done). linkyo:notFound
 * without a running Stripe subscription (Pro the team gave by hand is changed with
 * admin_set_subscription; no money is involved there). linkyo:customerCancelled for 'resume' while
 * the customer's own cancellation (/kuendigen, § 312k BGB) is open or scheduled: taking that back
 * needs the customer's request and is done under withdrawals and cancellations, where the
 * cancellation is marked 'resumed'.
 */
create or replace function public.admin_pro_subscription_target(customer uuid, action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_entitlement public.entitlements;
begin
  perform public.require_permission('billing.manage');
  perform public.require_step_up();
  if action is null or action not in ('cancel', 'resume') then
    raise exception 'linkyo:invalidAction' using errcode = 'P0001';
  end if;
  select * into found_entitlement from public.entitlements e
  where e.profile_id = admin_pro_subscription_target.customer and e.source = 'stripe'
    and e.status in ('active', 'past_due') and e.stripe_subscription_id is not null
  order by e.created_at desc
  limit 1
  for update;
  if found_entitlement.id is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if action = 'resume' and exists (
       select 1 from public.cancellations c
       where c.entitlement_id = found_entitlement.id
         and (c.decision = 'scheduled' or (c.decision is null and c.handled_at is null))
     ) then
    raise exception 'linkyo:customerCancelled' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'subscription', found_entitlement.stripe_subscription_id,
    'stripeCustomer', found_entitlement.stripe_customer_id,
    'periodEnd', found_entitlement.current_period_end,
    'cancelAtPeriodEnd', found_entitlement.cancel_at_period_end,
    'locale', (select p.locale from public.profiles p where p.id = admin_pro_subscription_target.customer)
  );
end;
$$;

-- ── Setting it up and resetting it ──────────────────────────────────────────────────────────
/** Clears a member's second factor and signs them out everywhere (internal). */
create function public.team_mfa_clear(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.team_members set mfa_factor_id = null, mfa_since = null where user_id = member;
  delete from public.team_mail_proofs where user_id = member;
  delete from auth.mfa_factors where user_id = member;
  delete from auth.sessions where user_id = member;
end;
$$;
revoke execute on function public.team_mfa_clear(uuid) from public, anon, authenticated, service_role;

/**
 * An owner resets a member's second factor (lost or new phone; also their own). The member is signed out everywhere,
 * signs in with the e-mail code and sets it up again.
 */
create function public.admin_reset_member_mfa(member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  label text;
begin
  perform public.require_permission('team.manage');
  perform public.require_step_up();
  select u.email into label from public.team_members m join auth.users u on u.id = m.user_id where m.user_id = member;
  if label is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('member.mfa_reset', member, label);
  perform public.team_mfa_clear(member);
end;
$$;
revoke execute on function public.admin_reset_member_mfa(uuid) from public, anon, service_role;
grant execute on function public.admin_reset_member_mfa(uuid) to authenticated;

/**
 * Makes a factor the caller's second factor for the team area. Needs: a team member; a session raised by exactly this
 * factor; the code from the mailbox typed in this session in the last 60 minutes ('linkyo:mailCodeRequired'), so neither
 * a stolen password nor a stolen session is enough to register first. A member who already has one gets
 * 'linkyo:resetRequired': only a reset releases it. The same factor twice is fine.
 */
create function public.team_mfa_register(factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  member public.team_members;
  session_ref text := auth.jwt() ->> 'session_id';
begin
  select * into member from public.team_members where user_id = me for update;
  if member.user_id is null then
    raise exception 'linkyo:forbidden' using errcode = '42501';
  end if;
  if member.mfa_factor_id is not null then
    if member.mfa_factor_id = factor
       and exists (select 1 from auth.mfa_factors f where f.id = factor and f.user_id = me and f.status = 'verified') then
      return;
    end if;
    raise exception 'linkyo:resetRequired' using errcode = 'P0001';
  end if;
  if auth.jwt() ->> 'aal' is distinct from 'aal2' or not exists (
       select 1 from auth.mfa_factors f
       join auth.sessions s on s.user_id = f.user_id and s.factor_id = f.id and s.id::text = session_ref
       where f.id = factor and f.user_id = me and f.factor_type = 'totp' and f.status = 'verified') then
    raise exception 'linkyo:mfaRequired' using errcode = '42501';
  end if;
  if not public.team_mail_fresh() then
    raise exception 'linkyo:mailCodeRequired' using errcode = 'P0001';
  end if;
  update public.team_members set mfa_factor_id = factor, mfa_since = now() where user_id = me;
  perform public.audit('member.mfa', me, (select email from auth.users where id = me));
end;
$$;
revoke execute on function public.team_mfa_register(uuid) from public, anon, service_role;
grant execute on function public.team_mfa_register(uuid) to authenticated;

-- ── For the database owner, in the SQL editor (docs/TEAM_MFA.md) ────────────────────────────
/**
 * Switches the second factor for the team on or off (SQL editor only):  select public.team_mfa_require(true);
 * On: refuses and names the members who have not set it up, so nobody is locked out. Off always works.
 */
create function public.team_mfa_require(required boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  missing text;
  owners integer;
begin
  if required is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select count(*) into owners from public.team_members where role = 'owner';
  if required then
    if owners = 0 then
      raise exception 'linkyo:notFound: no owner; run make_owner() first' using errcode = 'P0001';
    end if;
    select string_agg(u.email, ', ' order by u.email) into missing
    from public.team_members m
    join auth.users u on u.id = m.user_id
    where public.team_mfa_state(m.user_id) ->> 'state' <> 'registered';
    if missing is not null then
      raise exception 'linkyo:notEnrolled: %', missing using errcode = 'P0001';
    end if;
  end if;
  update public.team_settings set mfa_required = required, updated_at = now() where id;
  if not found then
    insert into public.team_settings (mfa_required) values (required);
  end if;
  perform public.audit(case when required then 'team.mfa_on' else 'team.mfa_off' end, null, '');
  return jsonb_build_object('mfaRequired', required, 'owners', owners,
    'note', case when owners = 1 then 'Only one owner: a lost phone is then reset here, not in the console.' end);
end;
$$;
revoke execute on function public.team_mfa_require(boolean) from public, anon, authenticated, service_role;

/** Resets one account's second factor (SQL editor only):  select public.team_mfa_reset('you@example.com'); */
create function public.team_mfa_reset(member_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  select id into member from auth.users where lower(email) = lower(trim(member_email));
  if member is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('member.mfa_reset', member, lower(trim(member_email)));
  perform public.team_mfa_clear(member);
end;
$$;
revoke execute on function public.team_mfa_reset(text) from public, anon, authenticated, service_role;
