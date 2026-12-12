import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * Editing a page from AI assistants over MCP (ADR 0126): the switch, the addresses and the numbers every part of the
 * feature shares. Server only where it reads the environment (`mcpEnabled`, `mcpOrigin`); the rest is plain data
 * the dashboard may import too.
 */

/**
 * The whole MCP surface (the endpoint, the OAuth endpoints and metadata, the consent screen) is a server switch, read
 * on each request: only the exact value "on" turns it on. Unset: every endpoint answers 404 and Settings ›
 * KI-Assistenten says it is coming. Never NEXT_PUBLIC_: the dashboard learns of it from its server page.
 */
export function mcpEnabled(): boolean {
  return process.env.LINKYO_MCP === "on";
}

/**
 * Whether creators can really connect an assistant: the switch on, with real accounts (the demo's endpoints answer 503).
 * What the website's help and the Datenschutz follow (`siteState().assistants`, `legalOptions().assistants`).
 */
export function mcpAvailable(env: Readonly<Record<string, string | undefined>> = process.env, accounts: boolean = supabaseEnabled): boolean {
  return accounts && env.LINKYO_MCP === "on";
}

/** What an assistant may do: read the page, and save suggestions the creator reviews. Never publish. */
export const MCP_SCOPES = ["page:read", "page:suggest"] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

/** Protocol versions we speak, newest first (Streamable HTTP; 2024-11-05 clients use the same POST shape). */
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
/** Assumed when a request carries no MCP-Protocol-Version header (the spec's rule for older clients). */
export const MCP_DEFAULT_VERSION = "2025-03-26";

/** One hour for an access token, 30 days for a refresh token (rotated on each use), ten minutes for a code. */
export const ACCESS_SECONDS = 60 * 60;
export const REFRESH_SECONDS = 30 * 24 * 60 * 60;

/** Limits per connection: tool calls a minute, saved suggestions an hour; and registrations a day, all clients. */
export const CALLS_PER_MINUTE = 30;
export const WRITES_PER_HOUR = 60;
export const REGISTRATIONS_PER_DAY = 500;
/** The largest request body the endpoints read (bytes). */
export const MAX_BODY_BYTES = 64 * 1024;

/** The endpoint's path and the protected-resource metadata's (RFC 9728, with the path inserted). */
export const MCP_PATH = "/api/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/api/mcp";

/**
 * Browsers' Origin headers the endpoint accepts (MCP's DNS-rebinding rule): the assistants' web apps by default, plus
 * LINKYO_MCP_ORIGINS (comma separated, exact origins). Requests without an Origin (servers, desktop apps) pass; they
 * carry no cookie anyway, only a bearer token.
 */
const DEFAULT_ORIGINS = ["https://claude.ai", "https://claude.com", "https://chatgpt.com", "https://chat.openai.com"];

export function allowedOrigins(): readonly string[] {
  const extra = (process.env.LINKYO_MCP_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => /^https?:\/\/[^/\s]+$/.test(origin));
  return [...DEFAULT_ORIGINS, ...extra];
}

/**
 * Our public origin, the OAuth issuer and the base of the resource: the configured site address (NEXT_PUBLIC_SITE_URL,
 * else the Vercel production domain). Only without either (local runs, the e2e suite) the request's own origin.
 */
export function mcpOrigin(request: Request): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit).origin;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  return new URL(request.url).origin;
}

/** The MCP endpoint's address: the resource every token is bound to (RFC 8707). */
export const resourceUrl = (origin: string): string => `${origin}${MCP_PATH}`;

/** Where the creator reviews a suggestion (unprefixed: the site sends them to their language). */
export const suggestionPath = (id: string): string => `/app/suggestions/${id}`;
