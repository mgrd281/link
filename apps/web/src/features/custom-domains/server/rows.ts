import "server-only";

import { revalidateCreatorPages, usernameOf } from "@/features/creator/revalidate";
import { toJson } from "@/lib/supabase/json";
import { missingInDatabase } from "@/lib/supabase/missing";
import type { Db } from "@/lib/supabase/server";

import { requiredRecords, type RouteTargets } from "../records";
import { DOMAIN_PROBLEMS, DOMAIN_STATUSES, type DnsRecord, type DomainProblem, type DomainStatus, type DomainView } from "../types";

import { checkDomain, type CheckDeps } from "./check";

/** Custom domains (ADR 0125): the stored row as the routes read it, and the step that records a check. */

export const DOMAIN_COLUMNS = "id, profile_id, hostname, status, token, vercel_records, verified_at, active_at, last_checked_at, last_error";

export interface DomainRow {
  id: string;
  account: string;
  hostname: string;
  status: DomainStatus;
  token: string;
  verified: boolean;
  activeAt: string | null;
  checkedAt: string | null;
  problem: DomainProblem | null;
  vercelRecords: DnsRecord[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

function storedRecords(value: unknown): DnsRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.name !== "string" || typeof entry.value !== "string") return [];
    const type = entry.type === "TXT" || entry.type === "CNAME" || entry.type === "A" ? entry.type : null;
    return type ? [{ type, name: entry.name, value: entry.value }] : [];
  });
}

/** One row of custom_domains, or null when it is not one. */
export function parseDomainRow(raw: unknown): DomainRow | null {
  if (!isRecord(raw)) return null;
  const { id, profile_id: account, hostname, status, token } = raw;
  if (typeof id !== "string" || typeof account !== "string" || typeof hostname !== "string" || typeof token !== "string") return null;
  if (!DOMAIN_STATUSES.includes(status as DomainStatus)) return null;
  const problem = DOMAIN_PROBLEMS.includes(raw.last_error as DomainProblem) ? (raw.last_error as DomainProblem) : null;
  return {
    id,
    account,
    hostname,
    status: status as DomainStatus,
    token,
    verified: typeof raw.verified_at === "string",
    activeAt: textOrNull(raw.active_at),
    checkedAt: textOrNull(raw.last_checked_at),
    problem,
    vercelRecords: storedRecords(raw.vercel_records),
  };
}

/** The pane's view of a row: the records to set, and whether it forwards (connected, but no Pro now). */
export function toView(row: DomainRow, targets: RouteTargets, pro: boolean): DomainView {
  return {
    hostname: row.hostname,
    status: row.status,
    problem: row.problem,
    checkedAt: row.checkedAt,
    activeAt: row.activeAt,
    records: requiredRecords(row.hostname, row.token, targets, row.vercelRecords),
    forwarding: !pro && (row.status === "active" || row.status === "failing"),
  };
}

/** The account's row read as the account (row-level security), null when it has none; `missing` before the migration. */
export async function readOwnDomain(db: Db, account: string): Promise<{ row: DomainRow | null } | { missing: true } | { failed: true }> {
  const { data, error } = await db.from("custom_domains").select(DOMAIN_COLUMNS).eq("profile_id", account).maybeSingle();
  if (error) return missingInDatabase(error) ? { missing: true } : { failed: true };
  return { row: data ? parseDomainRow(data) : null };
}

/** Whether the account has Pro now (has_pro is the server's to ask). */
export async function hasPro(service: Db, account: string): Promise<boolean | null> {
  const { data, error } = await service.rpc("has_pro", { account });
  return error ? null : data;
}

/** Thrown when custom_domain_checked() fails: the route answers 502 (or 503 before the migration). */
export class RecordFailed extends Error {
  constructor(readonly code: string | undefined) {
    super("custom_domain_checked failed");
    this.name = "RecordFailed";
  }
}

/**
 * Checks one row and records the outcome (service role). When the domain started or stopped being the page's address
 * (active before or after, not both), the page's cached copy is dropped, so its canonical address follows at once.
 * Answers the row as stored now (or null when it was removed meanwhile).
 */
export async function checkAndRecord(service: Db, row: DomainRow, deps: CheckDeps): Promise<DomainRow | null> {
  const result = await checkDomain({ hostname: row.hostname, token: row.token, verified: row.verified }, deps);
  const { data: status, error } = await service.rpc("custom_domain_checked", {
    account: row.account,
    domain: row.id,
    txt_ok: result.txtOk,
    route_ok: result.routeOk,
    ...(result.problem ? { problem: result.problem } : {}),
    ...(result.records ? { records: toJson(result.records) } : {}),
  });
  if (error) throw new RecordFailed(error.code);
  if (status === "gone") return null;
  const { data } = await service.from("custom_domains").select(DOMAIN_COLUMNS).eq("id", row.id).maybeSingle();
  const stored = data ? parseDomainRow(data) : null;
  if ((row.status === "active") !== (stored?.status === "active")) revalidateCreatorPages([await usernameOf(service, row.account)]);
  return stored;
}
