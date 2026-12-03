import "server-only";

import { manualPublishingEnabled } from "@/lib/flags";
import type { Db } from "@/lib/supabase/server";

/*
 * Manual publishing (ADR 0098) for server routes: the one reader of an account's release outside SQL. Production runs
 * ahead of the hosted database (PLAN §1), so a build whose flag is set before the migration reached the database
 * degrades every caller to "no release", which is today's behaviour, instead of failing.
 */

/**
 * An account's release as a server route sees it:
 * - "none": manual publishing is off for the account (no row), the build has no manual publishing, or the database
 *   has no `site_releases` yet;
 * - "release": the published copy's page as stored (`release_copy`), unchecked;
 * - "unknown": the read failed (no answer, a refused read): the caller must not take it for either of the others.
 */
export type ReleaseRead = { state: "none" } | { state: "release"; page: unknown } | { state: "unknown" };

/**
 * PostgREST's and Postgres' words for a table or relationship this database does not have: an unknown relationship
 * (PGRST200), an unknown table (PGRST205) and Postgres' undefined table (42P01).
 */
const ABSENT = new Set(["PGRST200", "PGRST205", "42P01"]);

/**
 * An account's release, read from `site_releases` on its own (never as an embed of `sites`, so a missing relationship
 * cannot fail the caller's own read). As the caller's client reads it: the owner's own row under row-level security,
 * or any row with the secret key. Never throws.
 */
export async function readRelease(db: Db, id: string): Promise<ReleaseRead> {
  if (!manualPublishingEnabled) return { state: "none" };
  try {
    const { data, error } = await db.from("site_releases").select("page").eq("profile_id", id).maybeSingle();
    if (error) return ABSENT.has(error.code) ? { state: "none" } : { state: "unknown" };
    return data ? { state: "release", page: data.page } : { state: "none" };
  } catch {
    return { state: "unknown" };
  }
}
