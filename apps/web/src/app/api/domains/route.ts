import * as z from "zod";

import { revalidateCreatorPages, usernameOf } from "@/features/creator/revalidate";
import { normalizeHostname } from "@/features/custom-domains/hostname";
import { domainsEnabled, ownHostnames, routeTargets, vercelConfig } from "@/features/custom-domains/server/config";
import { absent, answer, rateLimited, readJson, refuse } from "@/features/custom-domains/server/respond";
import { hasPro, readOwnDomain, toView } from "@/features/custom-domains/server/rows";
import { VercelFailed, vercelClient } from "@/features/custom-domains/server/vercel";
import { addressKey, MINUTE, rateLimit, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Custom domains (ADR 0125): the signed-in account's domain.
 *
 *   GET                 200 { ok, available, pro, domain: DomainView | null }
 *   POST { host }       connect a domain: 200 { ok, domain }
 *   DELETE              disconnect it: 200 { ok }
 *
 * - Bearer only (`requireUser`); 404 in a demo build. GET reads as the account (row-level security); `available` is
 *   false while the feature is off (no Vercel token or project) or the database lacks the migration, and the pane says
 *   "kommt bald". `pro` is has_pro() now (adding needs it; the pane shows the plan note without).
 * - POST checks the hostname (hostname.ts, with this deployment's own hosts) and calls add_custom_domain() as the
 *   account, which checks Pro and an active account again: 400 `invalid` (+ `problem`), 403 `notPro` or `inactive`,
 *   409 `exists` (one per account) or `taken` (another account verified it), 503 `unavailable`, 429 `rateLimited`
 *   (10 per account, 30 per client address an hour). Nothing reaches Vercel yet: a domain joins the project only once
 *   its TXT record proved it is the creator's (POST /api/domains/check).
 * - DELETE takes a verified domain off the Vercel project first (502 `failed` when Vercel cannot be reached: the
 *   domain stays, try again), then removes the row, and drops the page's cached copy when the domain was its address.
 *   404 `notFound` when there is none. Allowed without Pro and while the feature is off (removing only narrows).
 */

const ACCOUNT_LIMIT = rateLimit({ name: "domains-account", max: 10, windowMs: 60 * MINUTE });
const ADDRESS_LIMIT = rateLimit({ name: "domains-address", max: 30, windowMs: 60 * MINUTE });

const MAX_BODY = 1024;
const bodySchema = z.strictObject({ host: z.string().max(300) });

export async function GET(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const [own, pro] = await Promise.all([readOwnDomain(signedIn.db, signedIn.user.id), hasPro(serviceSupabase(), signedIn.user.id)]);
  if ("missing" in own) return answer({ ok: true, available: false, pro: pro === true, domain: null });
  if ("failed" in own || pro === null) return refuse("failed", 502);
  return answer({ ok: true, available: domainsEnabled(), pro, domain: own.row ? toView(own.row, routeTargets(), pro) : null });
}

/** add_custom_domain()'s answers that are refusals, as the API says them. */
const ADD_REFUSALS: Readonly<Record<string, [Parameters<typeof refuse>[0], number]>> = {
  notPro: ["notPro", 403],
  inactive: ["inactive", 403],
  invalid: ["invalid", 400],
  exists: ["exists", 409],
  taken: ["taken", 409],
};

export async function POST(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const account = signedIn.user.id;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", account));
  if (!byAccount.ok) return rateLimited(byAccount);
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return rateLimited(byAddress);
  if (!domainsEnabled()) return refuse("unavailable", 503);

  const body = bodySchema.safeParse(await readJson(request, MAX_BODY));
  if (!body.success) return refuse("invalid", 400, "format");
  const checked = normalizeHostname(body.data.host, ownHostnames());
  if (!checked.ok) return refuse("invalid", 400, checked.problem);

  const { data, error } = await signedIn.db.rpc("add_custom_domain", { host: checked.host });
  if (error) return missingInDatabase(error) ? refuse("unavailable", 503) : refuse("failed", 502);
  const refusal = ADD_REFUSALS[data];
  if (refusal) return refuse(refusal[0], refusal[1], refusal[0] === "invalid" ? "format" : undefined);
  if (data !== "ok") return refuse("failed", 502);
  const own = await readOwnDomain(signedIn.db, account);
  if (!("row" in own) || !own.row) return refuse("failed", 502);
  return answer({ ok: true, domain: toView(own.row, routeTargets(), true) });
}

export async function DELETE(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const account = signedIn.user.id;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", account));
  if (!byAccount.ok) return rateLimited(byAccount);

  const own = await readOwnDomain(signedIn.db, account);
  if ("missing" in own) return refuse("notFound", 404);
  if ("failed" in own) return refuse("failed", 502);
  if (!own.row) return refuse("notFound", 404);
  const config = vercelConfig();
  if (own.row.verified && config) {
    try {
      await vercelClient(config).remove(own.row.hostname);
    } catch (error) {
      if (error instanceof VercelFailed) return refuse("failed", 502);
      throw error;
    }
  }
  const { error } = await signedIn.db.rpc("remove_custom_domain");
  if (error) return refuse("failed", 502);
  if (own.row.status === "active") revalidateCreatorPages([await usernameOf(signedIn.db, account)]);
  return answer({ ok: true });
}
