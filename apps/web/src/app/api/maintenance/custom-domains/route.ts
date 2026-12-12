import { domainsEnabled, routeTargets, vercelConfig } from "@/features/custom-domains/server/config";
import { resolverFor } from "@/features/custom-domains/server/dns";
import { checkAndRecord, DOMAIN_COLUMNS, parseDomainRow, type DomainRow } from "@/features/custom-domains/server/rows";
import { vercelClient } from "@/features/custom-domains/server/vercel";
import { maintenanceAllowed } from "@/lib/server/maintenance";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/** A domain is checked again once its last check is this old. */
const RECHECK_HOURS = 20;
/** At most this many domains a run, four at a time, no new one after 45 s. */
const PER_RUN = 120;
const PARALLEL = 4;
const BUDGET_MS = 45_000;

/**
 * Custom domains (ADR 0125): the daily re-check. Vercel Cron calls it with GET at 04:41 UTC; POST is for manual runs.
 * Only a caller with MAINTENANCE_SECRET or CRON_SECRET gets past `maintenanceAllowed`; anyone else, a demo build and a
 * deployment without the feature get a 404 with no body.
 *
 * Every verified domain whose last check is older than 20 hours is checked as "Jetzt prüfen" checks it: an active one
 * whose DNS no longer points at Linkyo turns failing (its page's canonical address goes back to linkyo.app), a failing
 * one that points back turns active, and Vercel's verdict is read again. Answers `{ ok, checked, active, failing,
 * failed }`. Nothing about a domain or an account is logged.
 */
async function run(request: Request): Promise<Response> {
  const config = vercelConfig();
  if (!maintenanceAllowed(request) || !supabaseEnabled || !domainsEnabled() || !config) return new Response(null, { status: 404, headers: noStore });
  const service = serviceSupabase();
  const due = new Date(Date.now() - RECHECK_HOURS * 3_600_000).toISOString();
  const { data, error } = await service
    .from("custom_domains")
    .select(DOMAIN_COLUMNS)
    .not("verified_at", "is", null)
    .or(`last_checked_at.is.null,last_checked_at.lt.${due}`)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(PER_RUN);
  if (error) {
    if (missingInDatabase(error)) {
      console.warn("custom_domains_migration_missing");
      return Response.json({ ok: true, skipped: "migration" }, { headers: noStore });
    }
    return Response.json({ ok: false }, { status: 500, headers: noStore });
  }
  const rows = (Array.isArray(data) ? (data as unknown[]) : []).map(parseDomainRow).filter((row): row is DomainRow => row !== null);
  const deps = { dns: resolverFor(), vercel: vercelClient(config), targets: routeTargets() };
  const started = Date.now();
  const tally = { checked: 0, active: 0, failing: 0, failed: 0 };
  for (let at = 0; at < rows.length && Date.now() - started < BUDGET_MS; at += PARALLEL) {
    const results = await Promise.allSettled(rows.slice(at, at + PARALLEL).map((row) => checkAndRecord(service, row, deps)));
    for (const result of results) {
      if (result.status === "rejected") {
        tally.failed += 1;
        continue;
      }
      tally.checked += 1;
      if (result.value?.status === "active") tally.active += 1;
      if (result.value?.status === "failing") tally.failing += 1;
    }
  }
  return Response.json({ ok: true, ...tally }, { headers: noStore });
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
