import { isApex, txtName } from "./hostname";
import type { DnsRecord, DomainRecord } from "./types";

/**
 * Custom domains (ADR 0125): the records a creator sets. Pure: the server builds the list for the pane from the
 * stored token and its configured targets, the demo from sample values.
 */

/** Where a domain sends its visitors: a CNAME target (for names below a domain's root) and A addresses (for a root). */
export interface RouteTargets {
  cname: string;
  a: readonly string[];
}

/** Vercel's documented targets for a project domain; LINKYO_DOMAIN_CNAME and LINKYO_DOMAIN_A replace them. */
export const DEFAULT_TARGETS: RouteTargets = { cname: "cname.vercel-dns.com", a: ["76.76.21.21"] };

/**
 * The records, in the order the creator sets them: the TXT record that proves the domain is theirs, then the one that
 * sends it to Linkyo (a CNAME below a domain's root, A records at the root, where DNS allows no CNAME), then any
 * Vercel asks for itself.
 */
export function requiredRecords(host: string, token: string, targets: RouteTargets, vercel: readonly DnsRecord[] = []): DomainRecord[] {
  const route: DomainRecord[] = isApex(host)
    ? targets.a.map((value) => ({ type: "A", name: host, value, purpose: "route" }))
    : [{ type: "CNAME", name: host, value: targets.cname, purpose: "route" }];
  return [{ type: "TXT", name: txtName(host), value: token, purpose: "verify" }, ...route, ...vercel.map((record) => ({ ...record, purpose: "vercel" as const }))];
}

/** Lowercase without the trailing dot DNS answers carry ("cname.vercel-dns.com."). */
export const dnsName = (name: string): string => name.trim().toLowerCase().replace(/\.$/, "");
