import "server-only";

import { txtName } from "../hostname";
import { dnsName, type RouteTargets } from "../records";
import type { DnsRecord, DomainProblem } from "../types";

import { DnsFailed, type Resolver } from "./dns";
import type { VercelClient } from "./vercel";

/**
 * Custom domains (ADR 0125): one check of one domain ("Jetzt prüfen", and the daily re-check). It looks the records
 * up and, with Vercel on, adds the domain to the project once the TXT record proved it is the creator's, and asks
 * Vercel whether it serves it. The outcome goes to custom_domain_checked(), the one place that turns it into a status.
 *
 * The order of what can be missing, and the first one missing is the problem the pane names:
 * txt (not verified yet) → vercelAdd (Vercel would not take it) → vercel (Vercel wants its own records) → route (the
 * CNAME or A record does not point at Linkyo, or Vercel says it is misconfigured). `dns` when a lookup could not be
 * made at all. A failing Vercel call throws VercelFailed: the route answers 502 and records nothing.
 */

export interface CheckInput {
  hostname: string;
  token: string;
  /** The row was verified before: the TXT record may be gone, verification stays. */
  verified: boolean;
}

export interface CheckDeps {
  dns: Resolver;
  /** Null while Vercel is off (only the DNS decides, as in tests and local runs without the stand-in). */
  vercel: VercelClient | null;
  targets: RouteTargets;
}

export interface CheckResult {
  txtOk: boolean;
  routeOk: boolean;
  problem: DomainProblem | null;
  /** The records Vercel asks for now ([] for none), or null to keep the stored ones. */
  records: DnsRecord[] | null;
}

/** Whether the TXT record `_linkyo.<host>` holds the token (a value split into chunks counts joined). */
async function txtHolds(dns: Resolver, host: string, token: string): Promise<boolean> {
  const values = await dns.txt(txtName(host));
  return values.some((chunks) => chunks.join("").trim() === token);
}

/** Whether the host's DNS sends it to Linkyo: its CNAME is the target, or every A address is one of the targets. */
export async function pointsAtLinkyo(dns: Resolver, host: string, targets: RouteTargets): Promise<boolean> {
  const cnames = await dns.cname(host);
  if (cnames.some((name) => dnsName(name) === dnsName(targets.cname))) return true;
  if (cnames.length > 0) return false;
  const addresses = await dns.a(host);
  return addresses.length > 0 && addresses.every((address) => targets.a.includes(address));
}

export async function checkDomain(input: CheckInput, deps: CheckDeps): Promise<CheckResult> {
  const host = input.hostname;
  let txtOk = false;
  let lookupFailed = false;
  try {
    txtOk = await txtHolds(deps.dns, host, input.token);
  } catch (error) {
    if (!(error instanceof DnsFailed)) throw error;
    lookupFailed = true;
  }
  if (!input.verified && !txtOk) return { txtOk: false, routeOk: false, problem: lookupFailed ? "dns" : "txt", records: null };

  let routed = false;
  try {
    routed = await pointsAtLinkyo(deps.dns, host, deps.targets);
  } catch (error) {
    if (!(error instanceof DnsFailed)) throw error;
    lookupFailed = true;
  }
  const { vercel } = deps;
  if (!vercel) return { txtOk, routeOk: routed, problem: routed ? null : lookupFailed ? "dns" : "route", records: [] };

  let state = await vercel.domain(host);
  if (!state) {
    if ((await vercel.add(host)) === "refused") return { txtOk, routeOk: false, problem: "vercelAdd", records: [] };
    state = await vercel.domain(host);
  }
  if (state && !state.verified && (await vercel.verify(host))) state = { verified: true, records: [] };
  if (!state?.verified) return { txtOk, routeOk: false, problem: "vercel", records: state?.records ?? [] };
  // Vercel's own verdict decides: it serves the domain, and issues its certificate, only once its DNS points there.
  const routeOk = await vercel.configured(host);
  return { txtOk, routeOk, problem: routeOk ? null : lookupFailed ? "dns" : "route", records: [] };
}
