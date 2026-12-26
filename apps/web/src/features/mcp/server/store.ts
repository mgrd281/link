import "server-only";

import type { Json } from "@/lib/supabase/database.types";
import { serviceSupabase } from "@/lib/supabase/server";

import { MCP_SCOPES, type McpScope } from "../config";
import type { AuthorizeRequest, Registration } from "./oauth";
import { randomId } from "./oauth";

/**
 * The database side of the MCP feature (ADR 0126), with the secret key: our server alone reads and writes the OAuth
 * state, codes, tokens and suggestions, through the functions of 20261212140000_mcp.sql and 20270105100000_mcp_pro.sql
 * (a missing `pro` in their answers counts as no Pro). Every code and token is
 * passed as its SHA-256 hash; nothing here logs a value.
 */

export interface McpAccess {
  grantId: string;
  profileId: string;
  scopes: McpScope[];
  clientName: string | null;
  /** The account has Pro now (ADR 0144). Without it no tool runs; the connection waits. */
  pro: boolean;
}

export interface SiteState {
  page: unknown;
  theme: unknown;
  updatedAt: string;
  /** The published copy while manual publishing is on (ADR 0098); null: the working copy is public. */
  release: { page: unknown; theme: unknown } | null;
  /** The welcome flow is done: only then is the page public. */
  onboarded: boolean;
}

export interface StoredSuggestion {
  id: string;
  ops: unknown;
  revision: number;
}

export type SaveResult = { id: string | null; revision: number } | { conflict: true } | { revoked: true };

export interface StatsRow {
  dimension: string;
  key: string;
  views: number;
  visitors: number;
  clicks: number;
}

/** What the tools need from the database: injectable, so their tests run without one. */
export interface McpStore {
  site(profileId: string): Promise<SiteState | null>;
  suggestion(grantId: string): Promise<StoredSuggestion | null>;
  saveSuggestion(grantId: string, expected: number, ops: unknown[]): Promise<SaveResult>;
  take(bucket: string, windowSeconds: number, max: number): Promise<boolean>;
  stats(profileId: string, fromDay: string, toDay: string): Promise<StatsRow[]>;
}

const obj = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const scopesOf = (value: unknown): McpScope[] => (Array.isArray(value) ? value.filter((scope): scope is McpScope => (MCP_SCOPES as readonly unknown[]).includes(scope)) : []);

/** Fails loudly: a database error must never read as "no access" or "no page" without a trace in the logs. */
function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`mcp ${what}: ${result.error.message}`);
  return result.data;
}

export const dbStore: McpStore = {
  async site(profileId) {
    const db = serviceSupabase();
    const [site, release] = await Promise.all([
      db.from("sites").select("page, theme, updated_at, onboarded").eq("profile_id", profileId).maybeSingle(),
      db.from("site_releases").select("page, theme").eq("profile_id", profileId).maybeSingle(),
    ]);
    const row = check(site, "site");
    if (!row) return null;
    const published = check(release, "release");
    return { page: row.page, theme: row.theme, updatedAt: row.updated_at, release: published ? { page: published.page, theme: published.theme } : null, onboarded: row.onboarded };
  },
  async suggestion(grantId) {
    const row = check(await serviceSupabase().from("mcp_suggestions").select("id, ops, revision").eq("grant_id", grantId).maybeSingle(), "suggestion");
    return row ? { id: row.id, ops: row.ops, revision: row.revision } : null;
  },
  async saveSuggestion(grantId, expected, ops) {
    const data = obj(check(await serviceSupabase().rpc("mcp_save_suggestion", { connection: grantId, expected, changes: ops as Json }), "save"));
    if (data.conflict === true) return { conflict: true };
    if (data.error === "revoked") return { revoked: true };
    return { id: typeof data.id === "string" ? data.id : null, revision: typeof data.revision === "number" ? data.revision : 0 };
  },
  async take(bucket, windowSeconds, max) {
    return check(await serviceSupabase().rpc("mcp_take", { bucket_key: bucket, window_seconds: windowSeconds, max_hits: max }), "take") === true;
  },
  async stats(profileId, fromDay, toDay) {
    const rows = check(
      await serviceSupabase()
        .from("page_stats")
        .select("dimension, key, views, visitors, clicks")
        .eq("profile_id", profileId)
        .in("dimension", ["page", "block"])
        .gte("day", fromDay)
        .lte("day", toDay),
      "stats",
    );
    return rows ?? [];
  },
};

// ── OAuth ──────────────────────────────────────────────────────────────────────────────────

export async function registerClient(clientId: string, registration: Registration): Promise<string> {
  const row = check(
    await serviceSupabase()
      .from("mcp_clients")
      .insert({ client_id: clientId, client_name: registration.clientName, redirect_uris: registration.redirectUris })
      .select("registered_at")
      .single(),
    "register",
  );
  if (!row) throw new Error("mcp register: no row");
  return row.registered_at;
}

export async function findClient(clientId: string): Promise<{ redirectUris: string[] } | null> {
  if (!/^lkc_[A-Za-z0-9_-]{32}$/.test(clientId)) return null;
  const row = check(await serviceSupabase().from("mcp_clients").select("redirect_uris").eq("client_id", clientId).maybeSingle(), "client");
  return row ? { redirectUris: row.redirect_uris } : null;
}

/** Stores a waiting authorization; answers its id (the consent screen's address). */
export async function createRequest(request: AuthorizeRequest): Promise<string> {
  const id = randomId(24);
  check(
    await serviceSupabase().from("mcp_requests").insert({
      id,
      client_id: request.clientId,
      redirect_uri: request.redirectUri,
      state: request.state,
      code_challenge: request.codeChallenge,
      scopes: request.scopes,
      resource: request.resource,
    }),
    "request",
  );
  return id;
}

export interface OpenedRequest {
  clientName: string | null;
  redirectUri: string;
  scopes: McpScope[];
  connected: boolean;
  /** The account has Pro: only then can it allow the connection (ADR 0144). */
  pro: boolean;
}

// A sign-in token without a session id (none from Supabase today) binds to "" in both calls, so they still match.
export async function openRequest(id: string, account: string, session: string | null, nonceHash: string): Promise<OpenedRequest | null> {
  const data = check(await serviceSupabase().rpc("mcp_open_request", { request: id, account, session_key: session ?? "", nonce: nonceHash }), "open");
  if (!data) return null;
  const row = obj(data);
  return {
    clientName: typeof row.clientName === "string" ? row.clientName : null,
    redirectUri: typeof row.redirectUri === "string" ? row.redirectUri : "",
    scopes: scopesOf(row.scopes),
    connected: row.connected === true,
    pro: row.pro === true,
  };
}

/** Where to send the browser back to; null: the request is gone. "notPro": nothing was allowed, and it waits on. */
export async function decideRequest(
  id: string,
  account: string,
  session: string | null,
  nonceHash: string,
  allow: boolean,
  codeHash: string | null,
): Promise<{ redirectUri: string; state: string | null } | "notPro" | null> {
  const data = check(
    await serviceSupabase().rpc("mcp_decide", { request: id, account, session_key: session ?? "", nonce: nonceHash, allow, code: codeHash ?? "" }),
    "decide",
  );
  if (!data) return null;
  const row = obj(data);
  if (row.error === "notPro") return "notPro";
  return typeof row.redirectUri === "string" ? { redirectUri: row.redirectUri, state: typeof row.state === "string" ? row.state : null } : null;
}

export type TokenGrant = { ok: true; scopes: McpScope[] } | { ok: false };

export async function exchangeCode(args: {
  codeHash: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  resource: string;
  accessHash: string;
  refreshHash: string;
  accessSeconds: number;
  refreshSeconds: number;
}): Promise<TokenGrant> {
  const data = obj(
    check(
      await serviceSupabase().rpc("mcp_exchange_code", {
        code: args.codeHash,
        client: args.clientId,
        redirect: args.redirectUri,
        challenge: args.challenge,
        target: args.resource,
        access_hash: args.accessHash,
        refresh_hash: args.refreshHash,
        access_seconds: args.accessSeconds,
        refresh_seconds: args.refreshSeconds,
      }),
      "exchange",
    ),
  );
  return typeof data.grantId === "string" ? { ok: true, scopes: scopesOf(data.scopes) } : { ok: false };
}

export async function refreshTokens(args: {
  refreshHash: string;
  clientId: string;
  resource: string;
  accessHash: string;
  newRefreshHash: string;
  accessSeconds: number;
  refreshSeconds: number;
}): Promise<TokenGrant> {
  const data = obj(
    check(
      await serviceSupabase().rpc("mcp_refresh", {
        refresh: args.refreshHash,
        client: args.clientId,
        target: args.resource,
        access_hash: args.accessHash,
        refresh_hash: args.newRefreshHash,
        access_seconds: args.accessSeconds,
        refresh_seconds: args.refreshSeconds,
      }),
      "refresh",
    ),
  );
  return typeof data.grantId === "string" ? { ok: true, scopes: scopesOf(data.scopes) } : { ok: false };
}

export async function revokeToken(tokenHash: string, clientId: string): Promise<void> {
  check(await serviceSupabase().rpc("mcp_revoke_token", { token: tokenHash, client: clientId }), "revoke");
}

export async function accessFor(tokenHash: string, resource: string): Promise<McpAccess | null> {
  const data = check(await serviceSupabase().rpc("mcp_access", { token: tokenHash, target: resource }), "access");
  if (!data) return null;
  const row = obj(data);
  if (typeof row.grantId !== "string" || typeof row.profileId !== "string") return null;
  return { grantId: row.grantId, profileId: row.profileId, scopes: scopesOf(row.scopes), clientName: typeof row.clientName === "string" ? row.clientName : null, pro: row.pro === true };
}
