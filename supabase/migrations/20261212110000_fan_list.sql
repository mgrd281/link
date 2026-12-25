-- The fan list (ADR 0122; docs/DECISIONS/0122-fan-list.md): visitors of a creator page leave their e-mail address in
-- the page's sign-up block (the block type "newsletter"), confirm it through a link Linkyo mails them (double opt-in),
-- and the creator owns the list: reads it, deletes entries, exports it. The creator is the controller, Linkyo the
-- processor (the AGB's annex). No cookie, nothing stored on the visitor's device, no IP address and no browser string
-- in the database: the route's limits are in-memory HMACs (ADR 0090), the per-page limit below counts rows.
--
-- New:
-- - table fan_subscribers: one row per account and address (status pending, confirmed or unsubscribed), the consent's
--   version and the hash of the sentence the visitor saw, when they agreed and confirmed, the sign-up block, the
--   page's language, the two links' hashes (sha256 of a random token: the raw tokens are only ever in the e-mail);
--   owners read their confirmed rows (granted columns only, never a hash) and delete their rows; nobody else reads
--   them, nobody writes them but the functions below;
-- - fan_subscribe, fan_link, fan_confirm, fan_unsubscribe (service role only: the server's routes);
-- - my_fan_counts() (the owner's numbers) and admin_fan_counts(customer) (the team with customers.view: numbers only,
--   never an address);
-- - fans_sweep() (pg_cron 'linkyo-fans-sweep', 03:23 UTC): unconfirmed rows after their link expired, unsubscribed
--   rows (which keep no address) after 30 days;
-- - the page name "fans" reserved (the visitors' pages /<locale>/fans/*; RESERVED_USERNAMES in @linkyo/blocks).
--
-- Mirrored numbers: FAN_UNSUBSCRIBED_DAYS (`interval '30 days'` in fans_sweep and my_fan_counts) in
-- apps/web/src/features/fans/limits.ts; limits.test.ts reads the newest migration that defines each function. Every
-- other number (the cap per account, the new rows per page and hour, the days a link lives, the minutes between two
-- confirmation mails) is an argument the server passes in from limits.ts, so SQL holds no copy of it.
-- The token formats (64 hex digits, sha256) and the address shape mirror features/fans/tokens.ts and email.ts.
-- Tests: supabase/tests/fan_list.test.sql (and ai.test.sql's list of cron jobs).
-- Go-live: the app reads a missing function as "not available" (PGRST202/42883): the block stays off the page. The
-- switch LINKYO_FANS=on is set on Vercel only after this file is on the hosted project and e-mail delivers
-- (EMAIL_TRANSPORT=tem, after the sending domain); docs/SUPABASE_SETUP.md, "Go-live order". Never apply it there
-- without the founder's go-ahead.
--
-- Rollback (nothing else depends on this file; account deletion needs no change, the foreign key cascades):
--   select cron.unschedule('linkyo-fans-sweep');
--   drop function public.fans_sweep(), public.admin_fan_counts(uuid), public.my_fan_counts(),
--     public.fan_unsubscribe(text), public.fan_confirm(text), public.fan_link(text, text),
--     public.fan_subscribe(text, text, text, text, text, text, text, text, integer, integer, integer, integer);
--   drop table public.fan_subscribers;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.public_page(text)') is null or to_regprocedure('public.require_permission(text)') is null then
    raise exception 'fan_list needs public.public_page and public.require_permission (core, team)';
  end if;
end;
$$;

-- ── The list ────────────────────────────────────────────────────────────────────────────────
create table public.fan_subscribers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Lower case, as the server writes it. Gone once the fan unsubscribed: the row then only says that someone left.
  email text constraint email_shape check (
    email is null or (char_length(email) between 3 and 254 and email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+$')),
  status text not null default 'pending' constraint status_known check (status in ('pending', 'confirmed', 'unsubscribed')),
  -- The sign-up block the address came from (a block id of the page).
  source_block text not null constraint source_block_format check (source_block ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The page's language, which the e-mails speak.
  locale text not null constraint locale_known check (locale in ('de', 'en', 'ar')),
  -- Which consent sentence the visitor saw (its version) and the sha256 of it, as shown, with the creator's name.
  consent_version text not null constraint consent_version_format check (consent_version ~ '^[0-9a-z.-]{1,32}$'),
  consent_hash text not null constraint consent_hash_format check (consent_hash ~ '^[0-9a-f]{64}$'),
  consented_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  -- sha256 (hex) of the links' tokens. The confirmation link's goes when the fan unsubscribes.
  confirm_hash text constraint confirm_hash_format check (confirm_hash is null or confirm_hash ~ '^[0-9a-f]{64}$'),
  unsubscribe_hash text not null constraint unsubscribe_hash_format check (unsubscribe_hash ~ '^[0-9a-f]{64}$'),
  -- Until when the confirmation link works; an unconfirmed row is deleted after it (fans_sweep).
  confirm_until timestamptz not null,
  -- When the last confirmation e-mail was asked for (one per address and page within a few minutes).
  mailed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint address_until_unsubscribed check ((status = 'unsubscribed') = (email is null)),
  constraint confirmed_has_time check (status <> 'confirmed' or confirmed_at is not null),
  constraint unsubscribed_has_time check ((status = 'unsubscribed') = (unsubscribed_at is not null)),
  constraint pending_has_link check (status <> 'pending' or confirm_hash is not null)
);
comment on table public.fan_subscribers is
  'A creator''s fan list (ADR 0122): addresses visitors confirmed by e-mail. The creator is the controller, Linkyo the processor.';
-- One row per account and address while it has one (an unsubscribed row has none, so the fan may sign up again).
create unique index fan_subscribers_address on public.fan_subscribers (profile_id, email) where email is not null;
create unique index fan_subscribers_confirm on public.fan_subscribers (confirm_hash) where confirm_hash is not null;
create unique index fan_subscribers_unsubscribe on public.fan_subscribers (unsubscribe_hash);
create index fan_subscribers_list on public.fan_subscribers (profile_id, status, confirmed_at desc);
create index fan_subscribers_recent on public.fan_subscribers (profile_id, created_at);
create index fan_subscribers_expiry on public.fan_subscribers (confirm_until) where status = 'pending';
create index fan_subscribers_left on public.fan_subscribers (unsubscribed_at) where status = 'unsubscribed';

alter table public.fan_subscribers enable row level security;
create policy "owners read their confirmed fans" on public.fan_subscribers
  for select to authenticated using (profile_id = (select auth.uid()) and status = 'confirmed');
create policy "owners delete their fans" on public.fan_subscribers
  for delete to authenticated using (profile_id = (select auth.uid()));
revoke all on public.fan_subscribers from authenticated, anon;
-- Never the hashes, the link's expiry or the mail bookkeeping.
grant select (id, profile_id, email, status, source_block, locale, consented_at, confirmed_at) on public.fan_subscribers to authenticated;
grant delete on public.fan_subscribers to authenticated;

-- ── The server's functions ──────────────────────────────────────────────────────────────────
/**
 * A visitor signs up on a creator page (POST /api/fans/subscribe, as the service role). Only for a page visitors can
 * see now (`public_page`, not paused) that shows this sign-up block and a complete legal notice (the controller named,
 * Art. 13 DSGVO); anything else is 'unknown'. Under a lock per account:
 * - the address already confirmed: 'listed' (nothing changes, no e-mail);
 * - pending, its last e-mail less than `resend_minutes` ago: 'wait' (no e-mail);
 * - pending otherwise: new links, `confirm_days` more, the consent of now: 'mail';
 * - new: 'full' at `list_cap` pending and confirmed rows, 'busy' at `page_hourly` new rows in the last hour, else the
 *   row is written: 'mail'.
 * The route answers the visitor the same for 'mail', 'wait' and 'listed' (no enumeration) and sends the confirmation
 * e-mail only for 'mail'. Answers {state, name} (name: the page's display name, for the e-mail).
 */
create function public.fan_subscribe(
  fan_handle text, fan_block text, fan_email text, fan_locale text, fan_consent_version text, fan_consent_hash text,
  fan_confirm_hash text, fan_unsubscribe_hash text, list_cap integer, page_hourly integer, confirm_days integer,
  resend_minutes integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  shown jsonb;
  account uuid;
  found_row public.fan_subscribers;
  total integer;
  recent integer;
  display_name text;
begin
  shown := public.public_page(fan_handle);
  if shown is null or coalesce(shown -> 'legal', '{}'::jsonb) = '{}'::jsonb or jsonb_typeof(shown #> '{page,blocks}') <> 'array'
    or coalesce(shown #> '{page,profile,visibility,paused}', 'false'::jsonb) = 'true'::jsonb
    or not exists (
      select 1 from jsonb_array_elements(shown #> '{page,blocks}') as e (block)
      where e.block ->> 'type' = 'newsletter' and e.block ->> 'id' = fan_block
    ) then
    return jsonb_build_object('state', 'unknown');
  end if;
  select p.id into account from public.profiles p where p.username = lower(trim(fan_handle))::extensions.citext;
  if account is null then
    return jsonb_build_object('state', 'unknown');
  end if;
  display_name := coalesce(nullif(trim(shown #>> '{page,profile,displayName}'), ''), lower(trim(fan_handle)));

  -- One sign-up of an account at a time: the cap and the hourly count hold under concurrent requests.
  perform pg_advisory_xact_lock(hashtextextended('fan_list:' || account::text, 0));

  select * into found_row from public.fan_subscribers f
  where f.profile_id = account and f.email = fan_email
  for update;
  if found then
    if found_row.status = 'confirmed' then
      return jsonb_build_object('state', 'listed', 'name', display_name);
    end if;
    if found_row.mailed_at is not null and found_row.mailed_at > now() - make_interval(mins => resend_minutes) then
      return jsonb_build_object('state', 'wait', 'name', display_name);
    end if;
    update public.fan_subscribers f set
      confirm_hash = fan_confirm_hash, unsubscribe_hash = fan_unsubscribe_hash,
      confirm_until = now() + make_interval(days => confirm_days), mailed_at = now(),
      source_block = fan_block, locale = fan_locale, consent_version = fan_consent_version,
      consent_hash = fan_consent_hash, consented_at = now()
    where f.id = found_row.id;
    return jsonb_build_object('state', 'mail', 'name', display_name);
  end if;

  select count(*)::integer into total from public.fan_subscribers f
  where f.profile_id = account and f.status in ('pending', 'confirmed');
  if total >= list_cap then
    return jsonb_build_object('state', 'full', 'name', display_name);
  end if;
  select count(*)::integer into recent from public.fan_subscribers f
  where f.profile_id = account and f.created_at > now() - interval '1 hour';
  if recent >= page_hourly then
    return jsonb_build_object('state', 'busy', 'name', display_name);
  end if;

  insert into public.fan_subscribers (profile_id, email, status, source_block, locale, consent_version, consent_hash,
    confirm_hash, unsubscribe_hash, confirm_until, mailed_at)
  values (account, fan_email, 'pending', fan_block, fan_locale, fan_consent_version, fan_consent_hash,
    fan_confirm_hash, fan_unsubscribe_hash, now() + make_interval(days => confirm_days), now());
  return jsonb_build_object('state', 'mail', 'name', display_name);
end;
$$;

/** The name a link's page shows: the page's display name as visitors see it, else the address's name. */
create function public.fan_page_name(account uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'username', p.username::text,
    'name', coalesce(nullif(trim(public.public_page(p.username::text) #>> '{page,profile,displayName}'), ''), p.username::text)
  )
  from public.profiles p where p.id = account;
$$;

/**
 * What a link from an e-mail leads to, without changing anything (the pages behind the links, which ask before they
 * act): `link_kind` 'confirm' answers 'pending', 'expired', 'confirmed' or 'unknown'; 'unsubscribe' answers 'listed'
 * (pending or confirmed), 'unsubscribed' or 'unknown'. With the page's address and name, never the fan's address.
 */
create function public.fan_link(link_kind text, link_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  found_row public.fan_subscribers;
  state text;
begin
  if link_kind = 'confirm' then
    select * into found_row from public.fan_subscribers f where f.confirm_hash = link_hash;
  elsif link_kind = 'unsubscribe' then
    select * into found_row from public.fan_subscribers f where f.unsubscribe_hash = link_hash;
  end if;
  if found_row.id is null then
    return jsonb_build_object('state', 'unknown');
  end if;
  state := case
    when link_kind = 'confirm' and found_row.status = 'confirmed' then 'confirmed'
    when link_kind = 'confirm' and found_row.status = 'pending' and found_row.confirm_until > now() then 'pending'
    when link_kind = 'confirm' and found_row.status = 'pending' then 'expired'
    when link_kind = 'unsubscribe' and found_row.status = 'unsubscribed' then 'unsubscribed'
    when link_kind = 'unsubscribe' then 'listed'
    else 'unknown'
  end;
  return jsonb_build_object('state', state, 'locale', found_row.locale) || coalesce(public.fan_page_name(found_row.profile_id), '{}'::jsonb);
end;
$$;

/**
 * The fan confirms (POST /api/fans/confirm): a pending row whose link still works becomes confirmed ('confirmed');
 * a confirmed one stays ('already'); an expired link is 'expired'; anything else 'unknown'.
 */
create function public.fan_confirm(link_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_row public.fan_subscribers;
  state text;
begin
  select * into found_row from public.fan_subscribers f where f.confirm_hash = link_hash for update;
  if found_row.id is null then
    return jsonb_build_object('state', 'unknown');
  end if;
  if found_row.status = 'confirmed' then
    state := 'already';
  elsif found_row.status = 'pending' and found_row.confirm_until > now() then
    update public.fan_subscribers f set status = 'confirmed', confirmed_at = now() where f.id = found_row.id;
    state := 'confirmed';
  elsif found_row.status = 'pending' then
    state := 'expired';
  else
    return jsonb_build_object('state', 'unknown');
  end if;
  return jsonb_build_object('state', state, 'locale', found_row.locale) || coalesce(public.fan_page_name(found_row.profile_id), '{}'::jsonb);
end;
$$;

/**
 * The fan leaves the list (POST /api/fans/unsubscribe, from any e-mail or the confirmation page): the row keeps no
 * address and no confirmation link from now on ('unsubscribed'); a second time is 'already'; an unknown link
 * 'unknown'. Pending rows leave the same way (someone else's sign-up of this address).
 */
create function public.fan_unsubscribe(link_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_row public.fan_subscribers;
  state text;
begin
  select * into found_row from public.fan_subscribers f where f.unsubscribe_hash = link_hash for update;
  if found_row.id is null then
    return jsonb_build_object('state', 'unknown');
  end if;
  if found_row.status = 'unsubscribed' then
    state := 'already';
  else
    update public.fan_subscribers f set status = 'unsubscribed', email = null, confirm_hash = null, unsubscribed_at = now()
    where f.id = found_row.id;
    state := 'unsubscribed';
  end if;
  return jsonb_build_object('state', state, 'locale', found_row.locale) || coalesce(public.fan_page_name(found_row.profile_id), '{}'::jsonb);
end;
$$;

revoke execute on function public.fan_subscribe(text, text, text, text, text, text, text, text, integer, integer, integer, integer),
  public.fan_page_name(uuid), public.fan_link(text, text), public.fan_confirm(text), public.fan_unsubscribe(text)
  from public, anon, authenticated;
grant execute on function public.fan_subscribe(text, text, text, text, text, text, text, text, integer, integer, integer, integer),
  public.fan_link(text, text), public.fan_confirm(text), public.fan_unsubscribe(text) to service_role;

-- ── Numbers ─────────────────────────────────────────────────────────────────────────────────
/** The owner's numbers: confirmed, waiting for confirmation, and left in the last 30 days (no addresses). */
create function public.my_fan_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'confirmed', count(*) filter (where f.status = 'confirmed'),
    'pending', count(*) filter (where f.status = 'pending' and f.confirm_until > now()),
    'unsubscribed', count(*) filter (where f.status = 'unsubscribed' and f.unsubscribed_at > now() - interval '30 days')
  )
  from public.fan_subscribers f where f.profile_id = auth.uid();
$$;
revoke execute on function public.my_fan_counts() from public, anon;
grant execute on function public.my_fan_counts() to authenticated;

/** The team (customers.view): an account's numbers only, never an address (the list is the creator's). */
create function public.admin_fan_counts(customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  perform public.require_permission('customers.view');
  select jsonb_build_object(
    'confirmed', count(*) filter (where f.status = 'confirmed'),
    'pending', count(*) filter (where f.status = 'pending' and f.confirm_until > now())
  ) into answer
  from public.fan_subscribers f where f.profile_id = customer;
  return answer;
end;
$$;
revoke execute on function public.admin_fan_counts(uuid) from public, anon;
grant execute on function public.admin_fan_counts(uuid) to authenticated;

-- ── The nightly sweep ───────────────────────────────────────────────────────────────────────
/**
 * Unconfirmed rows whose link expired, and unsubscribed rows (no address) 30 days after the fan left. Answers how
 * many of each went.
 */
create function public.fans_sweep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  expired integer;
  left_list integer;
begin
  delete from public.fan_subscribers f where f.status = 'pending' and f.confirm_until <= now();
  get diagnostics expired = row_count;
  delete from public.fan_subscribers f where f.status = 'unsubscribed' and f.unsubscribed_at <= now() - interval '30 days';
  get diagnostics left_list = row_count;
  return jsonb_build_object('expired', expired, 'unsubscribed', left_list);
end;
$$;
revoke execute on function public.fans_sweep() from public, anon, authenticated;
grant execute on function public.fans_sweep() to service_role;

select cron.schedule('linkyo-fans-sweep', '23 3 * * *', 'select public.fans_sweep()');

-- ── The visitors' pages' first segment ─────────────────────────────────────────────────────────
-- /<locale>/fans/sent, /confirm and /unsubscribe: like every first-level route, "fans" is no page address anyone can
-- take. Mirrors RESERVED_USERNAMES in @linkyo/blocks (features/account/reserved.test.ts compares). Only adds.
insert into public.reserved_usernames (username) values ('fans') on conflict do nothing;
