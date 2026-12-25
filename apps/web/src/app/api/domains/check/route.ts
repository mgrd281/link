import { domainsEnabled, routeTargets, vercelConfig } from "@/features/custom-domains/server/config";
import { resolverFor } from "@/features/custom-domains/server/dns";
import { absent, answer, rateLimited, refuse } from "@/features/custom-domains/server/respond";
import { checkAndRecord, hasPro, readOwnDomain, RecordFailed, toView } from "@/features/custom-domains/server/rows";
import { VercelFailed, vercelClient } from "@/features/custom-domains/server/vercel";
import { addressKey, MINUTE, rateLimit, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Custom domains (ADR 0125): "Jetzt prüfen". POST checks the signed-in account's domain now (server/check.ts: the TXT
 * record, then, with the domain verified, Vercel's records and whether the DNS points at Linkyo), records the outcome
 * with custom_domain_checked() and answers `200 { ok, domain }` with the new state.
 *
 * Bearer only; 404 in a demo build; 503 `unavailable` while the feature is off or the migration is missing; 404
 * `notFound` without a domain; 429 `rateLimited` (12 per account in 10 minutes, 60 per client address an hour); 502
 * `failed` when Vercel or the database could not be asked (nothing is recorded, try again).
 */

const ACCOUNT_LIMIT = rateLimit({ name: "domains-check-account", max: 12, windowMs: 10 * MINUTE });
const ADDRESS_LIMIT = rateLimit({ name: "domains-check-address", max: 60, windowMs: 60 * MINUTE });

export async function POST(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const account = signedIn.user.id;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", account));
  if (!byAccount.ok) return rateLimited(byAccount);
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return rateLimited(byAddress);
  const config = vercelConfig();
  if (!domainsEnabled() || !config) return refuse("unavailable", 503);

  const own = await readOwnDomain(signedIn.db, account);
  if ("missing" in own) return refuse("unavailable", 503);
  if ("failed" in own) return refuse("failed", 502);
  if (!own.row) return refuse("notFound", 404);
  const service = serviceSupabase();
  try {
    const stored = await checkAndRecord(service, own.row, { dns: resolverFor(), vercel: vercelClient(config), targets: routeTargets() });
    if (!stored) return refuse("notFound", 404);
    const pro = await hasPro(service, account);
    return answer({ ok: true, domain: toView(stored, routeTargets(), pro !== false) });
  } catch (error) {
    if (error instanceof VercelFailed) return refuse("failed", 502);
    if (error instanceof RecordFailed) return missingInDatabase({ code: error.code }) ? refuse("unavailable", 503) : refuse("failed", 502);
    throw error;
  }
}
