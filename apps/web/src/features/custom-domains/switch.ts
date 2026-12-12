/**
 * Custom domains (ADR 0125): the switch, as one pure function that `proxy.ts` and the server read alike, so a
 * creator's domain is served exactly while creators can connect one. The switch is VERCEL_API_TOKEN with
 * VERCEL_PROJECT_ID (server only, never NEXT_PUBLIC_; VERCEL_TEAM_ID when the project belongs to a team): without
 * them nothing reaches Vercel, the proxy treats every host as it did before custom domains, GET /api/domains answers
 * `available: false` and the pane says "kommt bald", adding answers 503, the daily job 404, and the pricing calls the
 * line "geplant". A domain must be on the Vercel project before Vercel serves it (and issues its certificate), so the
 * feature is off rather than half there.
 *
 * VERCEL_API_BASE points the client at the local stand-in (e2e/mocks/vercel.handler.mjs) on a loopback address, only
 * off Vercel. No Node module here: the proxy loads it too.
 */
type Env = Readonly<Record<string, string | undefined>>;

export const VERCEL_DEFAULT_BASE = "https://api.vercel.com";
const VERCEL_HOST = "api.vercel.com";

/** A host on this machine: localhost, 127.0.0.0/8 or ::1 (a URL's hostname, so an IPv4 address is already canonical). */
export const isLoopback = (hostname: string): boolean => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host === "::1") return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
};

/**
 * A base address on this machine, only off Vercel (tests, the real-mode e2e suite); null for anything else, so a
 * deployment can never send the token to a stray host.
 */
function localBase(value: string, env: Env): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  if (url.protocol === "https:" && url.hostname === VERCEL_HOST && url.port === "") return base;
  if ((url.protocol === "http:" || url.protocol === "https:") && isLoopback(url.hostname) && !env.VERCEL) return base;
  return null;
}

/** VERCEL_API_BASE as requests start from: Vercel's own (default, also when empty) or a local stand-in; null when refused. */
export function vercelBase(env: Env = process.env): string | null {
  const value = env.VERCEL_API_BASE?.trim() ?? "";
  return value === "" ? VERCEL_DEFAULT_BASE : localBase(value, env);
}

export interface VercelConfig {
  token: string;
  projectId: string;
  teamId: string | null;
  base: string;
}

/** The Vercel settings, or null while the feature is off (no token or project, or a refused base). */
export function vercelConfig(env: Env = process.env): VercelConfig | null {
  const token = env.VERCEL_API_TOKEN?.trim() ?? "";
  const projectId = env.VERCEL_PROJECT_ID?.trim() ?? "";
  const base = vercelBase(env);
  if (token === "" || projectId === "" || base === null) return null;
  const teamId = env.VERCEL_TEAM_ID?.trim() ?? "";
  return { token, projectId, teamId: teamId === "" ? null : teamId, base };
}

/** Real accounts on and Vercel configured: creators can connect domains, and the proxy serves them. */
export function domainsSwitchedOn(env: Env, accounts: boolean): boolean {
  return accounts && vercelConfig(env) !== null;
}
