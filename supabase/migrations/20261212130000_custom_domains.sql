-- Custom domains for creator pages (ADR 0125; docs/DECISIONS/0125-custom-domains.md).
--
-- A Pro creator shows their page under a domain they own (www.mila-musik.de) instead of linkyo.app/<username>. They
-- enter the domain in Settings › Eigene Domain, set two DNS records (a TXT record `_linkyo.<host>` holding this row's
-- token, which proves they control the domain's DNS, and a CNAME or A record that sends the domain to Linkyo), and
-- press "Jetzt prüfen". Our server looks the records up, adds the domain to the Vercel project once the TXT record is
-- there, and writes the outcome here. proxy.ts asks domain_page(host) which page a request for a foreign host is for.
--
-- New:
-- - table custom_domains (one per account; the owner and the team with customers.view read it; no client writes);
-- - domain_hostname_ok(host) (the hostname rules, also the table's check; mirrored by BLOCKED_SUFFIXES and
--   RESERVED_TLDS in apps/web/src/features/custom-domains/hostname.ts, hostname-sql.test.ts compares);
-- - add_custom_domain(host) and remove_custom_domain() for the signed-in account (auth.uid(); adding also needs an
--   active account and Pro now, has_pro());
-- - custom_domain_checked(account, domain, txt_ok, route_ok, problem, vercel_records) for our server (service role):
--   the only writer of status, verified_at, active_at, last_checked_at and last_error;
-- - domain_page(host) and public_domain(handle) for visitors (anon): which page a host serves, and the address a page's
--   canonical link names.
--
-- Hostnames are lowercase ASCII (an IDN arrives as punycode, the app converts it), without a trailing dot, port or
-- path, at least two labels, a top-level label that starts with a letter (so no IPv4 address), at most 253
-- characters. Never Linkyo's own host or one of its subdomains, never a platform host (Vercel, Supabase), never a
-- special-use name (localhost, local, internal, invalid, onion, arpa …). The app refuses the hosts of the running
-- deployment as well (siteUrl, NEXT_PUBLIC_CREATOR_DOMAIN, LINKYO_APP_HOSTS), which SQL cannot know.
--
-- Who may hold a hostname: any number of accounts may have it pending (never checked or never verified), so nobody can
-- squat a domain by typing it; the first account whose TXT record is found verifies it, and from then on it is that
-- account's (a unique index on verified rows). A later check of another account's pending row answers 'taken'.
--
-- What visitors get (domain_page): a domain whose row is active or failing (it was verified and routed once; failing
-- means a later check found its routing record gone, and requests that still arrive are served) of an active,
-- confirmed, onboarded account the team has not taken off the web answers 'serve' while the account has Pro, and
-- 'forward' without Pro (proxy.ts answers 307 to linkyo.app/<username>, so links keep working; temporary, because a
-- renewed Pro must be able to take the domain back). Anything else (pending, verified but not routed, unknown) is
-- nothing: the proxy answers 404. public_domain names a domain only while it is active and the account has Pro.
--
-- Tests: supabase/tests/custom_domains.test.sql (every earlier file unchanged).
-- Go-live: the app degrades without it (PGRST202/PGRST205/42883/42P01 read as "not there yet": the proxy treats every
-- foreign host as unknown, the pane says "kommt bald"). Set VERCEL_API_TOKEN only after this file is on the hosted
-- project. Never apply it there without the founder's go-ahead.
--
-- Rollback (nothing else depends on this file; account deletion needs no change, the foreign key cascades; remove the
-- domains from the Vercel project first, they would answer 404 otherwise):
--   drop function public.public_domain(text), public.domain_page(text),
--     public.custom_domain_checked(uuid, uuid, boolean, boolean, text, jsonb), public.remove_custom_domain(),
--     public.add_custom_domain(text);
--   drop table public.custom_domains;
--   drop function public.domain_hostname_ok(text);

-- ── The hostname rules ──────────────────────────────────────────────────────────────────────
/**
 * Whether a hostname may be connected: the normalised form (lowercase, no trailing dot), labels of letters, digits and
 * hyphens (1 to 63 characters, not starting or ending with a hyphen), at least two of them, a top-level label starting
 * with a letter, 4 to 253 characters in all; not a Linkyo, Vercel or Supabase host and not a special-use name.
 * Immutable (the table's check uses it). Mirrored in hostname.ts (`BLOCKED_SUFFIXES`, `RESERVED_TLDS`).
 */
create function public.domain_hostname_ok(host text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    char_length(host) between 4 and 253
      and host ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'
      and host !~ '(^|\.)(linkyo\.app|vercel\.app|vercel\.com|vercel\.sh|vercel-dns\.com|now\.sh|supabase\.co|supabase\.com|supabase\.in)$'
      and host !~ '\.(localhost|local|localdomain|internal|intranet|invalid|onion|arpa|home|lan|corp)$',
    false);
$$;
revoke execute on function public.domain_hostname_ok(text) from public, anon;
grant execute on function public.domain_hostname_ok(text) to authenticated, service_role;

-- ── The domains ─────────────────────────────────────────────────────────────────────────────
-- One row per account for now. Written only through the functions below: the owner adds and removes, our server
-- writes what a check found. Nobody can mark their own domain verified or active.
create table public.custom_domains (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  hostname text not null constraint hostname_ok check (public.domain_hostname_ok(hostname)),
  status text not null default 'pending' constraint status_known check (status in ('pending', 'verified', 'active', 'failing')),
  -- What the TXT record `_linkyo.<hostname>` must hold: made here, never chosen by the client.
  token text not null default encode(extensions.gen_random_bytes(16), 'hex') constraint token_format check (token ~ '^[0-9a-f]{32}$'),
  -- Records Vercel asks for before it serves the domain (its own TXT challenge when the domain was used elsewhere on
  -- Vercel), as the last check read them: [{type, name, value}], at most four.
  vercel_records jsonb not null default '[]'::jsonb constraint vercel_records_list check (
    jsonb_typeof(vercel_records) = 'array' and jsonb_array_length(vercel_records) <= 4),
  created_at timestamptz not null default now(),
  -- The first check that found the TXT record.
  verified_at timestamptz,
  -- The first check that found the domain routed to Linkyo (and, with Vercel on, configured there).
  active_at timestamptz,
  last_checked_at timestamptz,
  -- What the last check found missing, the first in this order: txt, route, vercelAdd, vercel; or dns (a lookup
  -- failed), taken (another account verified the domain first). Null after a check that found nothing missing.
  last_error text constraint last_error_known check (
    last_error is null or last_error in ('txt', 'route', 'vercel', 'vercelAdd', 'dns', 'taken')),
  updated_at timestamptz not null default now(),
  constraint one_per_account unique (profile_id),
  constraint pending_until_verified check ((status = 'pending') = (verified_at is null)),
  constraint active_once_routed check (status not in ('active', 'failing') or active_at is not null)
);
-- A verified hostname belongs to one account; pending claims never block anyone.
create unique index custom_domains_verified_host on public.custom_domains (hostname) where verified_at is not null;
create index custom_domains_host on public.custom_domains (hostname);
-- The daily re-check takes verified domains, the longest unchecked first.
create index custom_domains_due on public.custom_domains (last_checked_at nulls first) where verified_at is not null;

alter table public.custom_domains enable row level security;
create policy "owners read their domain" on public.custom_domains
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "team reads domains" on public.custom_domains
  for select to authenticated using (public.has_permission('customers.view'));
revoke insert, update, delete on public.custom_domains from authenticated, anon;
revoke all on public.custom_domains from anon;
create trigger custom_domains_touch before update on public.custom_domains
  for each row execute function public.touch_updated_at();

-- ── The owner's writes ──────────────────────────────────────────────────────────────────────
/**
 * Adds a domain for the signed-in account: 'ok', or why not: 'inactive' (suspended), 'notPro' (no Pro now),
 * 'invalid' (the hostname rules), 'exists' (the account has a domain already; one per account), 'taken' (another
 * account verified this hostname). The row starts pending with a fresh token. Raises 42501 without a session.
 */
create function public.add_custom_domain(host text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  wanted text := lower(trim(host));
begin
  if me is null then
    raise exception 'linkyo:unauthorized' using errcode = '42501';
  end if;
  if not public.is_active(me) then
    return 'inactive';
  end if;
  if not public.has_pro(me) then
    return 'notPro';
  end if;
  if not public.domain_hostname_ok(wanted) then
    return 'invalid';
  end if;
  if exists (select 1 from public.custom_domains d where d.profile_id = me) then
    return 'exists';
  end if;
  if exists (select 1 from public.custom_domains d where d.hostname = wanted and d.verified_at is not null) then
    return 'taken';
  end if;
  insert into public.custom_domains (profile_id, hostname) values (me, wanted);
  return 'ok';
exception
  -- Two adds at once from one account.
  when unique_violation then
    return 'exists';
end;
$$;
revoke execute on function public.add_custom_domain(text) from public, anon;
grant execute on function public.add_custom_domain(text) to authenticated;

/**
 * Removes the signed-in account's domain (any status, also without Pro or while suspended: removing only narrows what
 * is served). Answers {hostname, verified} of the removed row, so the server can take a verified domain off the Vercel
 * project, or null when there was none. Raises 42501 without a session.
 */
create function public.remove_custom_domain() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  removed public.custom_domains;
begin
  if me is null then
    raise exception 'linkyo:unauthorized' using errcode = '42501';
  end if;
  delete from public.custom_domains d where d.profile_id = me returning * into removed;
  if removed.id is null then
    return null;
  end if;
  return jsonb_build_object('hostname', removed.hostname, 'verified', removed.verified_at is not null);
end;
$$;
revoke execute on function public.remove_custom_domain() from public, anon;
grant execute on function public.remove_custom_domain() to authenticated;

-- ── Our server's write ──────────────────────────────────────────────────────────────────────
/**
 * Records a check of one account's domain (service role only: the dashboard's "Jetzt prüfen" and the daily re-check).
 * `txt_ok`: the TXT record holds the token; `route_ok`: the domain reaches Linkyo (its CNAME or A record, and with
 * Vercel on, Vercel's own verdict); `problem`: what the check found missing first (null when nothing); `records`: the
 * records Vercel asks for (null keeps the stored ones).
 *
 * The rule, in one place: the first check that finds the TXT record verifies the domain for good (removing the record
 * later does not undo it); a verified domain that is routed is active; an active one that no longer is turns failing,
 * and back to active when it is routed again; a verified one that was never routed stays verified. Answers the new
 * status, 'taken' when another account verified the hostname first (the row stays pending, last_error 'taken'), or
 * 'gone' when the row no longer exists (removed meanwhile).
 */
create function public.custom_domain_checked(account uuid, domain uuid, txt_ok boolean, route_ok boolean,
    problem text default null, records jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  current public.custom_domains;
  verified boolean;
  next_status text;
begin
  select * into current from public.custom_domains d where d.id = domain and d.profile_id = account for update;
  if current.id is null then
    return 'gone';
  end if;
  verified := current.verified_at is not null or coalesce(txt_ok, false);
  if current.verified_at is null and verified and exists (
    select 1 from public.custom_domains d where d.hostname = current.hostname and d.verified_at is not null and d.id <> current.id
  ) then
    update public.custom_domains d set last_checked_at = now(), last_error = 'taken' where d.id = current.id;
    return 'taken';
  end if;
  next_status := case
    when not verified then 'pending'
    when coalesce(route_ok, false) then 'active'
    when current.status in ('active', 'failing') then 'failing'
    else 'verified'
  end;
  update public.custom_domains d set
    status = next_status,
    verified_at = case when verified then coalesce(d.verified_at, now()) end,
    active_at = case when next_status = 'active' then coalesce(d.active_at, now()) else d.active_at end,
    last_checked_at = now(),
    last_error = case when next_status = 'active' then null else problem end,
    vercel_records = case when records is not null and jsonb_typeof(records) = 'array' and jsonb_array_length(records) <= 4
      then records else d.vercel_records end
  where d.id = current.id;
  return next_status;
exception
  -- Another account verified the same hostname in the same moment.
  when unique_violation then
    update public.custom_domains d set last_checked_at = now(), last_error = 'taken' where d.id = domain;
    return 'taken';
end;
$$;
revoke execute on function public.custom_domain_checked(uuid, uuid, boolean, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.custom_domain_checked(uuid, uuid, boolean, boolean, text, jsonb) to service_role;

-- ── What visitors get ───────────────────────────────────────────────────────────────────────
/**
 * Which page a request for `host` is for (proxy.ts, with the publishable key): one row {username, action} or none.
 * 'serve' while the account has Pro, 'forward' without it (the proxy sends visitors to linkyo.app/<username>); only for
 * a domain that is active or failing, of an active, confirmed and onboarded account the team has not taken off the
 * web. A paused page is served (it shows its calm offline page, as on linkyo.app). The host is read as a Host header
 * carries it: any case, an optional trailing dot. Says nothing about pending or unknown hosts, so nobody can learn
 * which domains are being connected.
 */
create function public.domain_page(host text) returns table (username text, action text)
language sql stable security definer set search_path = '' as $$
  select p.username::text, case when public.has_pro(p.id) then 'serve' else 'forward' end
  from public.custom_domains d
  join public.profiles p on p.id = d.profile_id
  join public.sites s on s.profile_id = p.id
  join auth.users u on u.id = p.id
  where d.hostname = rtrim(lower(trim(host)), '.')
    and d.status in ('active', 'failing')
    and p.status = 'active' and s.onboarded and u.email_confirmed_at is not null
    and not exists (
      select 1 from public.moderation_decisions m
      where m.profile_id = p.id and m.action = 'unpublish' and m.lifted_at is null
    )
  limit 1;
$$;
revoke execute on function public.domain_page(text) from public;
grant execute on function public.domain_page(text) to anon, authenticated, service_role;

/**
 * The domain a public page's canonical address names (the creator page's metadata, with the publishable key): the
 * hostname while it is active and the account has Pro, else null (the page keeps linkyo.app/<username>). The same
 * account conditions as domain_page and public_page.
 */
create function public.public_domain(handle text) returns text
language sql stable security definer set search_path = '' as $$
  select d.hostname
  from public.profiles p
  join public.custom_domains d on d.profile_id = p.id
  join public.sites s on s.profile_id = p.id
  join auth.users u on u.id = p.id
  where p.username = lower(trim(handle))::extensions.citext
    and d.status = 'active'
    and p.status = 'active' and s.onboarded and u.email_confirmed_at is not null
    and public.has_pro(p.id)
    and not exists (
      select 1 from public.moderation_decisions m
      where m.profile_id = p.id and m.action = 'unpublish' and m.lifted_at is null
    );
$$;
revoke execute on function public.public_domain(text) from public;
grant execute on function public.public_domain(text) to anon, authenticated, service_role;
