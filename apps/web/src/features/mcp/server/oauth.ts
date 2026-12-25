import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { MCP_SCOPES, type McpScope } from "../config";

/**
 * Our small OAuth 2.1 authorization server for AI assistants (ADR 0126), the pure parts: registering a client
 * (RFC 7591), reading an authorization request (PKCE S256 only, RFC 8707 resource), and the tokens and hashes.
 * The database keeps only SHA-256 hashes of codes and tokens (supabase/migrations/20261212140000_mcp.sql).
 */

/** A random string of `bytes` bytes, base64url (no padding). */
export const randomId = (bytes: number): string => randomBytes(bytes).toString("base64url");

/** SHA-256 as lower-case hex: how codes, tokens and nonces are stored and looked up. */
export const sha256Hex = (value: string): string => createHash("sha256").update(value).digest("hex");

/** PKCE S256 (RFC 7636): BASE64URL(SHA-256(ASCII(code_verifier))). */
export const s256 = (verifier: string): string => createHash("sha256").update(verifier, "ascii").digest("base64url");

/** A code verifier as RFC 7636 allows it: 43–128 unreserved characters. */
export const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
/** A code challenge for S256: 43 base64url characters. */
export const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export const newClientId = (): string => `lkc_${randomId(24)}`;
export const newAccessToken = (): string => `lkat_${randomId(32)}`;
export const newRefreshToken = (): string => `lkrt_${randomId(32)}`;
export const newCode = (): string => `lkac_${randomId(32)}`;

// ── Registration (RFC 7591) ────────────────────────────────────────────────────────────────

export interface Registration {
  clientName: string | null;
  redirectUris: string[];
}

export type RegistrationResult = { ok: true; value: Registration } | { ok: false; error: "invalid_redirect_uri" | "invalid_client_metadata"; description: string };

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** An address an assistant may be sent back to: https, or http on this machine (desktop apps, RFC 8252). */
export function redirectAllowed(value: string): boolean {
  if (value.length > 512 || /[\s\p{Cc}]/u.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return url.hostname.length > 0;
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

/**
 * The client's own name as we may show it: trimmed, without control and direction-override characters (a name must
 * not turn the text around it), 1–80 characters; null when nothing is left. Still untrusted: shown in <bdi>, as data.
 */
export function cleanClientName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value
    .replace(/[\p{Cc}\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return null;
  return Array.from(clean).slice(0, 80).join("");
}

const fail = (error: "invalid_redirect_uri" | "invalid_client_metadata", description: string): RegistrationResult => ({ ok: false, error, description });

/** Reads a registration request. Only public clients: no secret is issued, none accepted. A logo is never fetched. */
export function readRegistration(body: unknown): RegistrationResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("invalid_client_metadata", "The body must be a JSON object.");
  const input = body as Record<string, unknown>;
  const uris = input.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 5 || !uris.every((uri): uri is string => typeof uri === "string")) {
    return fail("invalid_redirect_uri", "Give 1 to 5 redirect_uris.");
  }
  if (!uris.every(redirectAllowed)) return fail("invalid_redirect_uri", "Each redirect URI must be https, or http on localhost, without a fragment.");
  const method = input.token_endpoint_auth_method;
  if (method !== undefined && method !== "none") return fail("invalid_client_metadata", "Only public clients: token_endpoint_auth_method must be none.");
  const grants = input.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || !grants.every((grant) => grant === "authorization_code" || grant === "refresh_token"))) {
    return fail("invalid_client_metadata", "Supported grant types: authorization_code, refresh_token.");
  }
  const responses = input.response_types;
  if (responses !== undefined && (!Array.isArray(responses) || !responses.every((type) => type === "code"))) {
    return fail("invalid_client_metadata", "Supported response type: code.");
  }
  if (input.scope !== undefined && (typeof input.scope !== "string" || readScopes(input.scope) === null)) {
    return fail("invalid_client_metadata", `Supported scopes: ${MCP_SCOPES.join(" ")}.`);
  }
  return { ok: true, value: { clientName: cleanClientName(input.client_name), redirectUris: [...new Set(uris)] } };
}

// ── Scopes ─────────────────────────────────────────────────────────────────────────────────

/** The scopes asked for (space separated); none asked means all we offer. Null when one is unknown. */
export function readScopes(value: string | null | undefined): McpScope[] | null {
  const asked = (value ?? "").split(" ").filter(Boolean);
  if (asked.length === 0) return [...MCP_SCOPES];
  if (!asked.every((scope): scope is McpScope => (MCP_SCOPES as readonly string[]).includes(scope))) return null;
  // Suggesting needs reading the page: one never comes without the other.
  return [...new Set<McpScope>(["page:read", ...asked])].sort((a, b) => MCP_SCOPES.indexOf(a) - MCP_SCOPES.indexOf(b));
}

// ── Authorization requests ─────────────────────────────────────────────────────────────────

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scopes: McpScope[];
  resource: string;
}

/**
 * What to do with an authorization request: show the consent screen, answer the client at its redirect address
 * with an error (only once the address is known to be the client's), or answer here (unknown client or address:
 * never redirect there, RFC 6749 4.1.2.1).
 */
export type AuthorizeVerdict =
  | { kind: "consent"; request: AuthorizeRequest }
  | { kind: "redirect"; redirectUri: string; state: string | null; error: string; description: string }
  | { kind: "page"; error: "invalid_client" | "invalid_redirect_uri" | "invalid_request" };

/** Reads /authorize's query against the registered client (`client`: its redirect addresses, or null if unknown). */
export function readAuthorize(params: URLSearchParams, client: { redirectUris: readonly string[] } | null, resource: string): AuthorizeVerdict {
  const clientId = params.get("client_id");
  if (!clientId || !client) return { kind: "page", error: "invalid_client" };
  const asked = params.get("redirect_uri");
  // Exact match only (no prefix, no wildcard); without one, only when the client registered exactly one.
  const redirectUri = asked ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return { kind: "page", error: "invalid_redirect_uri" };
  const rawState = params.get("state");
  if (rawState !== null && rawState.length > 500) return { kind: "page", error: "invalid_request" };
  const state = rawState;
  const back = (error: string, description: string): AuthorizeVerdict => ({ kind: "redirect", redirectUri, state, error, description });
  if (params.get("response_type") !== "code") return back("unsupported_response_type", "Only response_type=code.");
  const challenge = params.get("code_challenge");
  if (!challenge || params.get("code_challenge_method") !== "S256" || !CHALLENGE.test(challenge)) {
    return back("invalid_request", "PKCE is required: code_challenge with code_challenge_method=S256.");
  }
  const targets = params.getAll("resource");
  if (targets.length > 1 || (targets.length === 1 && normalizeResource(targets[0] ?? "") !== resource)) {
    return back("invalid_target", `The only resource is ${resource}.`);
  }
  const scopes = readScopes(params.get("scope"));
  if (!scopes) return back("invalid_scope", `Supported scopes: ${MCP_SCOPES.join(" ")}.`);
  return { kind: "consent", request: { clientId, redirectUri, state, codeChallenge: challenge, scopes, resource } };
}

/** A resource address as compared: without a trailing slash (clients differ there). */
export const normalizeResource = (value: string): string => value.replace(/\/+$/, "");

/** The redirect address with the answer's parameters added (its own query kept), and `iss` (RFC 9207). */
export function redirectWith(redirectUri: string, values: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(values)) if (value !== null) url.searchParams.set(key, value);
  return url.toString();
}
