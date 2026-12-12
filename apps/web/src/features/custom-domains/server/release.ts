import "server-only";

import type { Db } from "@/lib/supabase/server";

import { vercelConfig } from "./config";
import { vercelClient } from "./vercel";

/**
 * Custom domains (ADR 0125): when an account goes (its own deletion, the team's), its domain leaves the Vercel project
 * too, so the project never keeps serving a domain nobody at Linkyo holds any more. The row itself goes with the
 * account (the foreign key cascades). Read the verified hostname before the deletion (as the owner, or with the service
 * client for the team's deletion), release it after; best effort: a failure is logged without the hostname and the
 * team removes it in Vercel's dashboard. A domain still pending was never sent to Vercel.
 */
export async function verifiedDomainOf(db: Db | (() => Db), account: string): Promise<string | null> {
  // Nothing was ever sent to Vercel while the feature is off.
  if (!vercelConfig()) return null;
  try {
    const client = typeof db === "function" ? db() : db;
    const { data } = await client.from("custom_domains").select("hostname, verified_at").eq("profile_id", account).maybeSingle();
    return data?.verified_at ? data.hostname : null;
  } catch {
    return null;
  }
}

export async function releaseDomain(hostname: string | null): Promise<void> {
  const config = vercelConfig();
  if (!hostname || !config) return;
  try {
    await vercelClient(config).remove(hostname);
  } catch {
    console.warn("custom_domain_release_failed");
  }
}
