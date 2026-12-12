-- Edit your page from AI assistants (MCP, ADR 0126, docs/DECISIONS/0126-mcp-server.md).
--
-- A creator connects an AI assistant (Claude, ChatGPT or any MCP client) to their Linkyo account. The assistant reads
-- the page and saves suggestions; nothing goes live until the creator applies a suggestion in the dashboard. Our own
-- small OAuth 2.1 authorization server (not Supabase Auth's: its tokens would be full user JWTs with the account's
-- whole row-level power) keeps its state here. Every table has row-level security; only our server (service_role)
-- writes, through the functions below; the owner reads their own connections and suggestions and revokes or discards
-- them through functions.
--
-- New:
-- - mcp_clients: assistants that registered themselves (RFC 7591, public clients): name, redirect addresses;
-- - mcp_requests: an authorization waiting for the creator's answer on the consent screen (10 minutes);
-- - mcp_grants: an account's connection to one assistant (what it may do, since when, last used, revoked);
-- - mcp_codes and mcp_tokens: authorization codes and access/refresh tokens, as SHA-256 hashes only;
-- - mcp_suggestions: the one open suggestion per connection, a list of changes the creator reviews;
-- - mcp_limits: per-connection and global counters (tool calls, registrations);
-- - functions for the consent screen, the token endpoint, the MCP endpoint, the owner and the daily purge.
-- Tests: supabase/tests/mcp.test.sql.
--
-- Rollback: select cron.unschedule('linkyo-purge-mcp'); drop the functions below; drop table public.mcp_limits,
-- public.mcp_suggestions, public.mcp_tokens, public.mcp_codes, public.mcp_grants, public.mcp_requests,
-- public.mcp_clients. With LINKYO_MCP unset the app never touches them (the endpoints answer 404).

-- ── Assistants (registered clients) ─────────────────────────────────────────────────────────
create table public.mcp_clients (
  client_id text primary key check (client_id ~ '^lkc_[A-Za-z0-9_-]{32}$'),
  -- As the assistant named itself: untrusted text, shown as such; null when it gave none.
  client_name text check (client_name is null or char_length(client_name) between 1 and 80),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  registered_at timestamptz not null default now(),
  last_used_at timestamptz
);
comment on table public.mcp_clients is
  'AI assistants registered through dynamic client registration (ADR 0126). Public clients: no secret.';
alter table public.mcp_clients enable row level security;
revoke all on public.mcp_clients from anon, authenticated;

-- ── Waiting authorizations ──────────────────────────────────────────────────────────────────
create table public.mcp_requests (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{32}$'),
  client_id text not null references public.mcp_clients (client_id) on delete cascade,
  redirect_uri text not null,
  state text check (state is null or char_length(state) <= 500),
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  scopes text[] not null,
  resource text not null,
  -- Bound to the first signed-in account and session that opens the consent screen.
  profile_id uuid references public.profiles (id) on delete cascade,
  session_id text,
  nonce_hash text check (nonce_hash is null or nonce_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  decided_at timestamptz
);
create index mcp_requests_expires on public.mcp_requests (expires_at);
alter table public.mcp_requests enable row level security;
revoke all on public.mcp_requests from anon, authenticated;

-- ── Connections ─────────────────────────────────────────────────────────────────────────────
create table public.mcp_grants (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  client_id text not null references public.mcp_clients (client_id) on delete cascade,
  -- The name and the address the creator saw when they allowed it.
  client_name text check (client_name is null or char_length(client_name) between 1 and 80),
  redirect_host text not null check (char_length(redirect_host) between 1 and 255),
  scopes text[] not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create unique index mcp_grants_active on public.mcp_grants (profile_id, client_id) where revoked_at is null;
create index mcp_grants_client on public.mcp_grants (client_id);
alter table public.mcp_grants enable row level security;
revoke all on public.mcp_grants from anon, authenticated;
grant select on public.mcp_grants to authenticated;
create policy "Owners read their connections" on public.mcp_grants
  for select to authenticated using (profile_id = (select auth.uid()));

-- ── Codes and tokens (hashes only) ──────────────────────────────────────────────────────────
create table public.mcp_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  grant_id uuid not null references public.mcp_grants (id) on delete cascade,
  -- The tokens made from this code share it: a second use of the code removes them (OAuth 2.1, 4.1.3).
  family uuid not null default gen_random_uuid(),
  redirect_uri text not null,
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  resource text not null,
  scopes text[] not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);
create index mcp_codes_grant on public.mcp_codes (grant_id);
alter table public.mcp_codes enable row level security;
revoke all on public.mcp_codes from anon, authenticated;

create table public.mcp_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('access', 'refresh')),
  grant_id uuid not null references public.mcp_grants (id) on delete cascade,
  family uuid not null,
  resource text not null,
  scopes text[] not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- A refresh token that was exchanged (rotated): using it again revokes the connection.
  used_at timestamptz
);
create index mcp_tokens_grant on public.mcp_tokens (grant_id);
create index mcp_tokens_family on public.mcp_tokens (family);
create index mcp_tokens_expires on public.mcp_tokens (expires_at);
alter table public.mcp_tokens enable row level security;
revoke all on public.mcp_tokens from anon, authenticated;

-- ── Suggestions ─────────────────────────────────────────────────────────────────────────────
create table public.mcp_suggestions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  grant_id uuid references public.mcp_grants (id) on delete set null,
  client_name text check (client_name is null or char_length(client_name) between 1 and 80),
  -- The changes, in order (features/mcp/ops.ts checks each one).
  ops jsonb not null default '[]' check (jsonb_typeof(ops) = 'array' and jsonb_array_length(ops) <= 50 and pg_column_size(ops) <= 300000),
  -- Counts the writes, so two calls at once cannot lose each other's changes.
  revision int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index mcp_suggestions_grant on public.mcp_suggestions (grant_id) where grant_id is not null;
create index mcp_suggestions_profile on public.mcp_suggestions (profile_id);
alter table public.mcp_suggestions enable row level security;
revoke all on public.mcp_suggestions from anon, authenticated;
grant select on public.mcp_suggestions to authenticated;
create policy "Owners read their suggestions" on public.mcp_suggestions
  for select to authenticated using (profile_id = (select auth.uid()));

-- ── Counters ────────────────────────────────────────────────────────────────────────────────
create table public.mcp_limits (
  bucket text not null check (char_length(bucket) between 1 and 120),
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (bucket, window_start)
);
alter table public.mcp_limits enable row level security;
revoke all on public.mcp_limits from anon, authenticated;

/** Counts one hit for `bucket_key` in the current window of `window_seconds`; true while within `max_hits`. */
create function public.mcp_take(bucket_key text, window_seconds int, max_hits int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  start timestamptz := to_timestamp(floor(extract(epoch from now()) / window_seconds) * window_seconds);
  counted int;
begin
  insert into public.mcp_limits as l (bucket, window_start, hits) values (bucket_key, start, 1)
    on conflict (bucket, window_start) do update set hits = l.hits + 1
    returning l.hits into counted;
  return counted <= max_hits;
end;
$$;
revoke execute on function public.mcp_take(text, int, int) from public, anon, authenticated;
grant execute on function public.mcp_take(text, int, int) to service_role;

-- ── The consent screen ──────────────────────────────────────────────────────────────────────
/**
 * The consent screen opens a waiting authorization: binds it to the signed-in account and session on first sight
 * (another account gets nothing) and stores the hash of a new nonce the answer must carry. Answers what the screen
 * shows, or null when the request is unknown, expired, answered or someone else's.
 */
create function public.mcp_open_request(request text, account uuid, session_key text, nonce text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.mcp_requests%rowtype;
  c public.mcp_clients%rowtype;
begin
  update public.mcp_requests set profile_id = account, session_id = session_key, nonce_hash = nonce
    where id = request and decided_at is null and expires_at > now()
      and (profile_id is null or (profile_id = account and session_id is not distinct from session_key))
    returning * into r;
  if r.id is null then
    return null;
  end if;
  select * into c from public.mcp_clients where client_id = r.client_id;
  return jsonb_build_object(
    'clientName', c.client_name,
    'redirectUri', r.redirect_uri,
    'scopes', to_jsonb(r.scopes),
    'registeredAt', c.registered_at,
    'connected', exists (select 1 from public.mcp_grants g where g.profile_id = account and g.client_id = r.client_id and g.revoked_at is null)
  );
end;
$$;
revoke execute on function public.mcp_open_request(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.mcp_open_request(text, uuid, text, text) to service_role;

/**
 * The creator's answer. Checks the request is theirs, from the same session, with the nonce the screen got, not
 * expired and not answered. Allow: makes or refreshes the account's connection to the assistant and stores the code's
 * hash. Answers {redirectUri, state} to send the browser back with, or null.
 */
create function public.mcp_decide(request text, account uuid, session_key text, nonce text, allow boolean, code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.mcp_requests%rowtype;
  c public.mcp_clients%rowtype;
  grant_row uuid;
  host text;
begin
  update public.mcp_requests set decided_at = now()
    where id = request and decided_at is null and expires_at > now()
      and profile_id = account and session_id is not distinct from session_key and nonce_hash = nonce
    returning * into r;
  if r.id is null then
    return null;
  end if;
  if allow then
    if not public.is_active(account) or code is null or code !~ '^[0-9a-f]{64}$' then
      return null;
    end if;
    select * into c from public.mcp_clients where client_id = r.client_id;
    host := substring(r.redirect_uri from '^[a-z][a-z0-9+.-]*://([^/?#]+)');
    select id into grant_row from public.mcp_grants
      where profile_id = account and client_id = r.client_id and revoked_at is null for update;
    if grant_row is null then
      insert into public.mcp_grants (profile_id, client_id, client_name, redirect_host, scopes)
        values (account, r.client_id, c.client_name, coalesce(host, '?'), r.scopes) returning id into grant_row;
    else
      update public.mcp_grants set client_name = c.client_name, redirect_host = coalesce(host, '?'), scopes = r.scopes
        where id = grant_row;
    end if;
    insert into public.mcp_codes (code_hash, grant_id, redirect_uri, code_challenge, resource, scopes)
      values (code, grant_row, r.redirect_uri, r.code_challenge, r.resource, r.scopes);
    update public.mcp_clients set last_used_at = now() where client_id = r.client_id;
  end if;
  return jsonb_build_object('redirectUri', r.redirect_uri, 'state', r.state);
end;
$$;
revoke execute on function public.mcp_decide(text, uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.mcp_decide(text, uuid, text, text, boolean, text) to service_role;

-- ── The token endpoint ──────────────────────────────────────────────────────────────────────
/**
 * authorization_code: trades a code (its hash) for an access and a refresh token (their hashes). `challenge` is
 * BASE64URL(SHA-256(code_verifier)) as our server computed it. A code works once, for ten minutes, for the client,
 * redirect address and resource it was made for; a second use removes the tokens made from it. Answers
 * {grantId, scopes} or {error}.
 */
create function public.mcp_exchange_code(
  code text, client text, redirect text, challenge text, target text, access_hash text, refresh_hash text,
  access_seconds int, refresh_seconds int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.mcp_codes%rowtype;
  g public.mcp_grants%rowtype;
begin
  select * into k from public.mcp_codes where code_hash = code for update;
  if k.code_hash is null then
    return jsonb_build_object('error', 'invalid_grant');
  end if;
  if k.used_at is not null then
    delete from public.mcp_tokens where family = k.family;
    return jsonb_build_object('error', 'invalid_grant', 'reused', true);
  end if;
  select * into g from public.mcp_grants where id = k.grant_id;
  if k.expires_at <= now() or g.revoked_at is not null or g.client_id <> client or k.redirect_uri <> redirect
    or k.code_challenge <> challenge or k.resource <> target or not public.is_active(g.profile_id) then
    return jsonb_build_object('error', 'invalid_grant');
  end if;
  update public.mcp_codes set used_at = now() where code_hash = code;
  insert into public.mcp_tokens (token_hash, kind, grant_id, family, resource, scopes, expires_at) values
    (access_hash, 'access', g.id, k.family, k.resource, k.scopes, now() + make_interval(secs => access_seconds)),
    (refresh_hash, 'refresh', g.id, k.family, k.resource, k.scopes, now() + make_interval(secs => refresh_seconds));
  update public.mcp_grants set last_used_at = now() where id = g.id;
  return jsonb_build_object('grantId', g.id, 'scopes', to_jsonb(k.scopes));
end;
$$;
revoke execute on function public.mcp_exchange_code(text, text, text, text, text, text, text, int, int) from public, anon, authenticated;
grant execute on function public.mcp_exchange_code(text, text, text, text, text, text, text, int, int) to service_role;

/**
 * refresh_token: rotates a refresh token. A refresh token works once: a second use means it leaked, so the whole
 * connection is revoked (its tokens and codes removed). `target` null keeps the token's resource; another resource is
 * refused. Answers {grantId, scopes} or {error}.
 */
create function public.mcp_refresh(
  refresh text, client text, target text, access_hash text, refresh_hash text, access_seconds int, refresh_seconds int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.mcp_tokens%rowtype;
  g public.mcp_grants%rowtype;
begin
  select * into t from public.mcp_tokens where token_hash = refresh and kind = 'refresh' for update;
  if t.token_hash is null then
    return jsonb_build_object('error', 'invalid_grant');
  end if;
  select * into g from public.mcp_grants where id = t.grant_id;
  if g.client_id <> client then
    return jsonb_build_object('error', 'invalid_grant');
  end if;
  if t.used_at is not null then
    update public.mcp_grants set revoked_at = now() where id = g.id and revoked_at is null;
    delete from public.mcp_tokens where grant_id = g.id;
    delete from public.mcp_codes where grant_id = g.id;
    return jsonb_build_object('error', 'invalid_grant', 'reused', true);
  end if;
  if t.expires_at <= now() or g.revoked_at is not null or (target is not null and target <> t.resource)
    or not public.is_active(g.profile_id) then
    return jsonb_build_object('error', 'invalid_grant');
  end if;
  update public.mcp_tokens set used_at = now() where token_hash = refresh;
  insert into public.mcp_tokens (token_hash, kind, grant_id, family, resource, scopes, expires_at) values
    (access_hash, 'access', g.id, t.family, t.resource, t.scopes, now() + make_interval(secs => access_seconds)),
    (refresh_hash, 'refresh', g.id, t.family, t.resource, t.scopes, now() + make_interval(secs => refresh_seconds));
  update public.mcp_grants set last_used_at = now() where id = g.id;
  return jsonb_build_object('grantId', g.id, 'scopes', to_jsonb(t.scopes));
end;
$$;
revoke execute on function public.mcp_refresh(text, text, text, text, text, int, int) from public, anon, authenticated;
grant execute on function public.mcp_refresh(text, text, text, text, text, int, int) to service_role;

/** RFC 7009: an assistant gives a token back; the tokens made with it (its family) go too. Unknown tokens are fine. */
create function public.mcp_revoke_token(token text, client text) returns void
language sql security definer set search_path = '' as $$
  delete from public.mcp_tokens where family in (
    select t.family from public.mcp_tokens t join public.mcp_grants g on g.id = t.grant_id
    where t.token_hash = token and g.client_id = client
  );
$$;
revoke execute on function public.mcp_revoke_token(text, text) from public, anon, authenticated;
grant execute on function public.mcp_revoke_token(text, text) to service_role;

-- ── The MCP endpoint ────────────────────────────────────────────────────────────────────────
/**
 * Who an access token (its hash) speaks for: a valid token for `target`, its connection not revoked, its account
 * active. Marks the connection used (at most once a minute). Answers {grantId, profileId, scopes, clientName} or null.
 */
create function public.mcp_access(token text, target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.mcp_tokens%rowtype;
  g public.mcp_grants%rowtype;
begin
  select * into t from public.mcp_tokens where token_hash = token and kind = 'access' and expires_at > now();
  if t.token_hash is null or t.resource <> target then
    return null;
  end if;
  select * into g from public.mcp_grants where id = t.grant_id and revoked_at is null;
  if g.id is null or not public.is_active(g.profile_id) then
    return null;
  end if;
  update public.mcp_grants set last_used_at = now()
    where id = g.id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return jsonb_build_object('grantId', g.id, 'profileId', g.profile_id, 'scopes', to_jsonb(t.scopes), 'clientName', g.client_name);
end;
$$;
revoke execute on function public.mcp_access(text, text) from public, anon, authenticated;
grant execute on function public.mcp_access(text, text) to service_role;

/**
 * Saves the connection's suggestion: replaces its changes when `expected` is the revision our server read (0: there is
 * none yet), else answers {conflict}. An empty list removes the suggestion. Answers {id, revision} or {conflict}.
 */
create function public.mcp_save_suggestion(connection uuid, expected int, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.mcp_grants%rowtype;
  s public.mcp_suggestions%rowtype;
begin
  select * into g from public.mcp_grants where id = connection and revoked_at is null;
  if g.id is null then
    return jsonb_build_object('error', 'revoked');
  end if;
  select * into s from public.mcp_suggestions where grant_id = connection for update;
  if coalesce(s.revision, 0) <> expected then
    return jsonb_build_object('conflict', true);
  end if;
  if jsonb_array_length(changes) = 0 then
    delete from public.mcp_suggestions where grant_id = connection;
    return jsonb_build_object('id', null, 'revision', 0);
  end if;
  if s.id is null then
    insert into public.mcp_suggestions (profile_id, grant_id, client_name, ops, revision)
      values (g.profile_id, g.id, g.client_name, changes, 1) returning * into s;
  else
    update public.mcp_suggestions set ops = changes, revision = s.revision + 1, client_name = g.client_name, updated_at = now()
      where id = s.id returning * into s;
  end if;
  return jsonb_build_object('id', s.id, 'revision', s.revision);
end;
$$;
revoke execute on function public.mcp_save_suggestion(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.mcp_save_suggestion(uuid, int, jsonb) to service_role;

-- ── The owner ───────────────────────────────────────────────────────────────────────────────
/** Settings › KI-Assistenten: the caller ends a connection. Its tokens and codes go at once; its suggestion stays. */
create function public.revoke_my_mcp_grant(connection uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  found_one boolean;
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  update public.mcp_grants set revoked_at = now() where id = connection and profile_id = me and revoked_at is null;
  found_one := found;
  delete from public.mcp_tokens where grant_id = connection and exists (select 1 from public.mcp_grants g where g.id = connection and g.profile_id = me);
  delete from public.mcp_codes where grant_id = connection and exists (select 1 from public.mcp_grants g where g.id = connection and g.profile_id = me);
  return found_one;
end;
$$;
revoke execute on function public.revoke_my_mcp_grant(uuid) from public, anon;
grant execute on function public.revoke_my_mcp_grant(uuid) to authenticated;

/** The caller applied or discarded a suggestion: it is removed (applying is an edit of the page like any other). */
create function public.close_my_mcp_suggestion(suggestion uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  delete from public.mcp_suggestions where id = suggestion and profile_id = me;
  return found;
end;
$$;
revoke execute on function public.close_my_mcp_suggestion(uuid) from public, anon;
grant execute on function public.close_my_mcp_suggestion(uuid) to authenticated;

-- ── Daily purge ─────────────────────────────────────────────────────────────────────────────
/**
 * Removes what is no longer needed: answered or expired authorizations after a day, used or expired codes and
 * expired tokens, connections revoked 30 days ago, suggestions untouched for 30 days, assistants without a connection
 * registered 90 days ago, counters older than two days.
 */
create function public.mcp_purge() returns void
language sql security definer set search_path = '' as $$
  delete from public.mcp_requests where expires_at < now() - interval '1 day';
  delete from public.mcp_codes where expires_at < now() - interval '1 day';
  delete from public.mcp_tokens where expires_at < now();
  delete from public.mcp_grants where revoked_at < now() - interval '30 days';
  delete from public.mcp_suggestions where updated_at < now() - interval '30 days';
  delete from public.mcp_clients c where c.registered_at < now() - interval '90 days'
    and not exists (select 1 from public.mcp_grants g where g.client_id = c.client_id)
    and (c.last_used_at is null or c.last_used_at < now() - interval '90 days');
  delete from public.mcp_limits where window_start < now() - interval '2 days';
$$;
revoke execute on function public.mcp_purge() from public, anon, authenticated;
grant execute on function public.mcp_purge() to service_role;

select cron.schedule('linkyo-purge-mcp', '43 3 * * *', 'select public.mcp_purge()');
