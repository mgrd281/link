-- AI assistants are part of Pro, and a new account can start from one (ADR 0144,
-- docs/DECISIONS/0144-assistants-with-pro.md; follows 20261212140000_mcp.sql, ADR 0126).
--
-- 1. Connecting an assistant and every call it makes need Pro (public.has_pro()): the consent screen learns whether the
--    account has it, an "allow" without Pro is refused and leaves the request open, and mcp_access() says it for each
--    call. When Pro ends the connection stays, and works again with Pro.
-- 2. An authorization waits an hour instead of ten minutes: someone new signs up, gets Pro and comes back to it. It
--    still belongs to the first account and session that opens it, and is answered once.
-- 3. my_mcp_pro(): Settings › KI-Assistenten asks for the signed-in account, with the same rule.
-- Tests: supabase/tests/mcp.test.sql.
--
-- Needs: 20261212140000_mcp.sql and public.has_pro() (20261123100400_review_fixes.sql). Safe to run again.
-- Rollback: run the three functions of 20261212140000_mcp.sql again as "create or replace", set the default of
-- mcp_requests.expires_at back to now() + interval '10 minutes' and drop function public.my_mcp_pro(). The web app reads
-- a missing 'pro' as "no Pro" (nothing opens by mistake).

alter table public.mcp_requests alter column expires_at set default now() + interval '60 minutes';

/**
 * The consent screen opens a waiting authorization: binds it to the signed-in account and session on first sight
 * (another account gets nothing) and stores the hash of a new nonce the answer must carry. Answers what the screen
 * shows, with whether the account has Pro, or null when the request is unknown, expired, answered or someone else's.
 */
create or replace function public.mcp_open_request(request text, account uuid, session_key text, nonce text) returns jsonb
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
    'pro', public.has_pro(account),
    'connected', exists (select 1 from public.mcp_grants g where g.profile_id = account and g.client_id = r.client_id and g.revoked_at is null)
  );
end;
$$;

/**
 * The creator's answer. Checks the request is theirs, from the same session, with the nonce the screen got, not
 * expired and not answered. Allow needs Pro: without it the answer is {error: 'notPro'} and the request stays open.
 * Else it makes or refreshes the account's connection to the assistant and stores the code's hash. Answers
 * {redirectUri, state} to send the browser back with, or null.
 */
create or replace function public.mcp_decide(request text, account uuid, session_key text, nonce text, allow boolean, code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.mcp_requests%rowtype;
  c public.mcp_clients%rowtype;
  grant_row uuid;
  host text;
begin
  -- Before the request is touched: it stays open while the creator gets Pro and comes back.
  if allow and not public.has_pro(account) then
    return jsonb_build_object('error', 'notPro');
  end if;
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

/**
 * The MCP endpoint's check of an access token (its hash) for this resource: the connection, the account, what it may do
 * and whether the account has Pro now, or null. Notes when the connection was last used (once a minute at most).
 */
create or replace function public.mcp_access(token text, target text) returns jsonb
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
  return jsonb_build_object('grantId', g.id, 'profileId', g.profile_id, 'scopes', to_jsonb(t.scopes), 'clientName', g.client_name,
    'pro', public.has_pro(g.profile_id));
end;
$$;

/** Whether the signed-in account has Pro now, for Settings › KI-Assistenten: the rule above, never another account's. */
create or replace function public.my_mcp_pro() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.has_pro((select auth.uid())), false);
$$;
revoke execute on function public.my_mcp_pro() from public, anon;
grant execute on function public.my_mcp_pro() to authenticated;
