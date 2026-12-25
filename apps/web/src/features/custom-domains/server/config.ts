import "server-only";

import { isIP } from "node:net";

import { supabaseEnabled } from "@/lib/supabase/config";
import { siteUrl } from "@/lib/site-url";

import { DEFAULT_TARGETS, type RouteTargets } from "../records";
import { domainsSwitchedOn, isLoopback } from "../switch";

/**
 * Custom domains (ADR 0125) on this server: the switch itself lives in `../switch` (pure, so `proxy.ts` reads the
 * same one); here the server's own settings. The browser learns availability from GET /api/domains, never from a
 * public variable.
 */
type Env = Readonly<Record<string, string | undefined>>;

export { VERCEL_DEFAULT_BASE, vercelBase, vercelConfig, type VercelConfig } from "../switch";

/** Real accounts on and Vercel configured: creators can connect domains (and proxy.ts serves them). */
export function domainsEnabled(env: Env = process.env, accounts: boolean = supabaseEnabled): boolean {
  return domainsSwitchedOn(env, accounts);
}

/** Where domains point (LINKYO_DOMAIN_CNAME, LINKYO_DOMAIN_A as a comma-separated list), Vercel's defaults otherwise. */
export function routeTargets(env: Env = process.env): RouteTargets {
  const cname = env.LINKYO_DOMAIN_CNAME?.trim().toLowerCase().replace(/\.$/, "") ?? "";
  const a = (env.LINKYO_DOMAIN_A ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => isIP(value) === 4);
  return { cname: cname === "" ? DEFAULT_TARGETS.cname : cname, a: a.length > 0 ? a : DEFAULT_TARGETS.a };
}

/**
 * The DNS stand-in's address (LINKYO_FAKE_DNS, the Vercel stand-in's `/__dns`), only on a loopback address, off
 * Vercel and in a test run (NODE_ENV test, or the real-mode e2e suite's E2E_MOCKS=1): production always asks the
 * real DNS.
 */
export function fakeDnsUrl(env: Env = process.env): string | null {
  const value = env.LINKYO_FAKE_DNS?.trim() ?? "";
  if (value === "" || env.VERCEL || (env.NODE_ENV !== "test" && env.E2E_MOCKS !== "1")) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && isLoopback(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** The hosts of this deployment, which nobody may connect (the hostname rules know Linkyo's and the platforms'). */
export function ownHostnames(env: Env = process.env): string[] {
  const hosts = [siteUrl().hostname, env.NEXT_PUBLIC_CREATOR_DOMAIN?.trim().replace(/:\d+$/, "") ?? "", ...(env.LINKYO_APP_HOSTS ?? "").split(",")];
  return [...new Set(hosts.map((host) => host.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[:/].*$/, "")).filter((host) => host !== "" && host !== "localhost"))];
}
