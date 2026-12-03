import "server-only";

import { isIP } from "node:net";

import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * Tour dates from ticket providers (ADR 0104): when the feature runs on this server. The key is the switch
 * (TICKETMASTER_API_KEY, server only, never NEXT_PUBLIC_): without it nothing reaches Ticketmaster, the routes answer
 * 503 `unavailable`, the job 404, and pages keep their own dates. It is set only after a read-only check that the
 * migration 20261207100000_event_feeds is on the hosted database (production runs ahead of it, build plan §1).
 * The browser learns availability from GET /api/event-feeds (`available`), never from a public variable.
 */
type Env = Readonly<Record<string, string | undefined>>;

/** Ticketmaster's Discovery API, version 2. */
export const TICKETMASTER_DEFAULT_BASE = "https://app.ticketmaster.com/discovery/v2";

const TICKETMASTER_HOST = "app.ticketmaster.com";

const isLoopback = (hostname: string): boolean => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost") return true;
  if (isIP(host) === 4) return host.startsWith("127.");
  return host === "::1";
};

/**
 * TICKETMASTER_API_BASE as the address requests start from, without a trailing slash: Ticketmaster's own (the default,
 * also when the variable is empty), or a mock on this machine (tests, the real-mode e2e suite) while not on Vercel.
 * Anything else (another host, plain http to Ticketmaster, a loopback address on Vercel, user info, a query) is null,
 * and the feature is off: a deployment can never send the key to a stray host.
 */
export function ticketmasterBase(env: Env = process.env): string | null {
  const value = env.TICKETMASTER_API_BASE?.trim() ?? "";
  if (value === "") return TICKETMASTER_DEFAULT_BASE;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  if (url.protocol === "https:" && url.hostname === TICKETMASTER_HOST && url.port === "") return base;
  if ((url.protocol === "http:" || url.protocol === "https:") && isLoopback(url.hostname) && !env.VERCEL) return base;
  return null;
}

/** Real accounts on, a key set and an allowed base address: the dashboard's search and connect, and the job, work. */
export function eventFeedsEnabled(env: Env = process.env, accounts: boolean = supabaseEnabled): boolean {
  return accounts && (env.TICKETMASTER_API_KEY?.trim() ?? "") !== "" && ticketmasterBase(env) !== null;
}
