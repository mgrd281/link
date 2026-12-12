import { accessToken } from "@/lib/supabase/access-token";

import type { HostnameProblem } from "./hostname";
import { DOMAIN_PROBLEMS, DOMAIN_STATUSES, type DomainApiError, type DomainProblem, type DomainRecord, type DomainStatus, type DomainsState, type DomainView } from "./types";

/**
 * Custom domains (ADR 0125): the Settings pane's calls of /api/domains, with the account's bearer token. Every answer
 * is read defensively; anything unexpected is `failed`. Loaded only with the pane (its own route).
 */

export interface Refused {
  ok: false;
  error: DomainApiError;
  problem?: HostnameProblem;
}

const API_ERRORS: readonly DomainApiError[] = ["unauthorized", "unavailable", "notPro", "inactive", "invalid", "exists", "taken", "notFound", "rateLimited", "failed"];
const HOST_PROBLEMS: readonly HostnameProblem[] = ["empty", "format", "ip", "port", "path", "linkyo", "reserved", "long"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

function recordOf(value: unknown): DomainRecord | null {
  if (!isRecord(value)) return null;
  const { type, name, value: content, purpose } = value;
  if ((type !== "TXT" && type !== "CNAME" && type !== "A") || typeof name !== "string" || typeof content !== "string") return null;
  if (purpose !== "verify" && purpose !== "route" && purpose !== "vercel") return null;
  return { type, name, value: content, purpose };
}

/** A DomainView from an answer, or null. */
export function viewOf(value: unknown): DomainView | null {
  if (!isRecord(value) || typeof value.hostname !== "string" || !DOMAIN_STATUSES.includes(value.status as DomainStatus)) return null;
  const records = Array.isArray(value.records) ? value.records.map(recordOf).filter((record): record is DomainRecord => record !== null) : [];
  return {
    hostname: value.hostname,
    status: value.status as DomainStatus,
    problem: DOMAIN_PROBLEMS.includes(value.problem as DomainProblem) ? (value.problem as DomainProblem) : null,
    checkedAt: text(value.checkedAt),
    activeAt: text(value.activeAt),
    records,
    forwarding: value.forwarding === true,
  };
}

function refusalOf(body: unknown): Refused {
  const error = isRecord(body) && API_ERRORS.includes(body.error as DomainApiError) ? (body.error as DomainApiError) : "failed";
  const problem = isRecord(body) && HOST_PROBLEMS.includes(body.problem as HostnameProblem) ? (body.problem as HostnameProblem) : undefined;
  return problem ? { ok: false, error, problem } : { ok: false, error };
}

async function call(method: "GET" | "POST" | "DELETE", path: string, body?: object): Promise<{ ok: boolean; body: unknown }> {
  try {
    const token = await accessToken();
    if (!token) return { ok: false, body: { error: "unauthorized" } };
    const response = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    return { ok: response.ok, body: await response.json().catch(() => null) };
  } catch {
    return { ok: false, body: null };
  }
}

/** GET /api/domains. */
export async function loadDomains(): Promise<({ ok: true } & DomainsState) | Refused> {
  const { ok, body } = await call("GET", "/api/domains");
  if (!ok || !isRecord(body)) return refusalOf(body);
  const domain = body.domain === null ? null : viewOf(body.domain);
  if (body.domain !== null && domain === null) return { ok: false, error: "failed" };
  return { ok: true, available: body.available === true, pro: body.pro === true, domain };
}

/** An answer that carries the domain as it is now. */
async function withDomain(method: "POST", path: string, body?: object): Promise<{ ok: true; domain: DomainView } | Refused> {
  const answer = await call(method, path, body);
  if (!answer.ok) return refusalOf(answer.body);
  const domain = isRecord(answer.body) ? viewOf(answer.body.domain) : null;
  return domain ? { ok: true, domain } : { ok: false, error: "failed" };
}

/** POST /api/domains: connect `host`. */
export const connectDomain = (host: string) => withDomain("POST", "/api/domains", { host });

/** POST /api/domains/check: "Jetzt prüfen". */
export const checkDomainNow = () => withDomain("POST", "/api/domains/check");

/** DELETE /api/domains. */
export async function removeDomain(): Promise<{ ok: true } | Refused> {
  const { ok, body } = await call("DELETE", "/api/domains");
  return ok ? { ok: true } : refusalOf(body);
}
