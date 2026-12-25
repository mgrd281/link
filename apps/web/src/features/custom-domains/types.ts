import type { HostnameProblem } from "./hostname";

/**
 * Custom domains (ADR 0125): what GET/POST/DELETE /api/domains and POST /api/domains/check answer, and what the
 * Settings pane shows. Shared by the server routes and the pane (and the demo's sample).
 */

/** The row's state: pending (TXT not found yet), verified (TXT found, not routed yet), active, failing (routed once, not now). */
export type DomainStatus = "pending" | "verified" | "active" | "failing";
export const DOMAIN_STATUSES: readonly DomainStatus[] = ["pending", "verified", "active", "failing"];

/**
 * What the last check found missing (custom_domains.last_error): the TXT record, the routing record, Vercel's own
 * records, Vercel would not take the domain (used by another Vercel account), a DNS lookup failed, or another account
 * verified the domain first.
 */
export type DomainProblem = "txt" | "route" | "vercel" | "vercelAdd" | "dns" | "taken";
export const DOMAIN_PROBLEMS: readonly DomainProblem[] = ["txt", "route", "vercel", "vercelAdd", "dns", "taken"];

/** A DNS record the creator sets at their domain's provider. */
export interface DnsRecord {
  type: "TXT" | "CNAME" | "A";
  name: string;
  value: string;
}

/** Why a record is in the list: it proves the domain is theirs, sends it to Linkyo, or Vercel asks for it. */
export type RecordPurpose = "verify" | "route" | "vercel";

export interface DomainRecord extends DnsRecord {
  purpose: RecordPurpose;
}

/** The account's domain as the pane shows it. */
export interface DomainView {
  hostname: string;
  status: DomainStatus;
  problem: DomainProblem | null;
  /** ISO times, or null. */
  checkedAt: string | null;
  activeAt: string | null;
  /** The records to set, in order: TXT, then CNAME or A, then any Vercel asks for. */
  records: DomainRecord[];
  /** The domain forwards to linkyo.app because the account has no Pro now (still connected). */
  forwarding: boolean;
}

/** GET /api/domains. */
export interface DomainsState {
  /** The feature runs here (real accounts, the Vercel token, the migration on the database). */
  available: boolean;
  /** The account has Pro now (adding needs it). */
  pro: boolean;
  domain: DomainView | null;
}

export type DomainApiError = "unauthorized" | "unavailable" | "notPro" | "inactive" | "invalid" | "exists" | "taken" | "notFound" | "rateLimited" | "failed";

/** A refusal: `{ ok: false, error }`, and for `invalid` the hostname rule it broke. */
export interface DomainRefusal {
  ok: false;
  error: DomainApiError;
  problem?: HostnameProblem;
}
