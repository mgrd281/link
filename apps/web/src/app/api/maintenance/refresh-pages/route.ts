import { isUsernameFormat } from "@linkyo/blocks/rules";
import { revalidatePath } from "next/cache";

import { missingFunction } from "@/features/admin/billing";
import { creatorKeys } from "@/lib/creator-language";
import { maintenanceAllowed } from "@/lib/server/maintenance";
import { supabaseEnabled } from "@/lib/supabase/config";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Pages whose shows ended (or whose block schedule turned) this long before the run are dropped. */
const WINDOW_MS = 26 * 60 * 60 * 1000;
/** No new page of names is asked for once this much time has passed; the next run's window covers the rest. */
const BUDGET_MS = 45_000;
/** `pages_due_refresh` answers at most this many names per call. */
const PAGE_SIZE = 1000;

/** The fictional pages (examples, the `/directions` samples and prototype dashboards): their dates roll at render. */
const FICTIONAL_ROUTES = ["/[locale]/p/[slug]", "/[locale]/directions", "/[locale]/directions/[direction]/dashboard"] as const;

const noStore = { "Cache-Control": "no-store" };

/**
 * The daily refresh (ADR 0097, past events). Vercel Cron calls it with GET at 12:01 UTC, right after
 * every show of the previous day has ended everywhere on Earth, and at 23:05 UTC, right after midnight
 * in Berlin (ADR 0099); POST is for manual runs. Only a caller with MAINTENANCE_SECRET or CRON_SECRET
 * gets past `maintenanceAllowed`; anyone else gets a 404.
 *
 * A cached creator page is served once more after it went stale, however late that visit comes. So
 * the route drops the cached copy of
 *  1. every fictional page (rolled dates, ended shows), and
 *  2. with real accounts, `/u/<name>` of every page whose show ended (typed: 36 h after its date's UTC
 *     midnight, ADR 0097; synced from a ticket provider: at the end of its day at the venue, ADR 0104),
 *     or whose block schedule started or ended, or whose release's day turned, in the last 26 hours
 *     (`pages_due_refresh`, read 1000 names at a time after the last name of the page before). One path
 *     per name: the page is what draws shows and scheduled blocks; its link preview reads no blocks, and
 *     its kit and project pages draw no shows. The window is longer than the longest gap between two
 *     runs, so every end is in the window of the first run after it.
 * Dropping a copy twice is the same as once, so overlapping windows and repeated calls are harmless.
 * Names are not logged. While the hosted database lacks `pages_due_refresh`, the creator part is
 * skipped with a 200, so the daily job does not alarm.
 */
async function refresh(request: Request): Promise<Response> {
  if (!maintenanceAllowed(request)) return new Response(null, { status: 404, headers: noStore });
  const started = Date.now();
  try {
    for (const route of FICTIONAL_ROUTES) revalidatePath(route, "page");
    if (!supabaseEnabled) return Response.json({ ok: true, pages: 0, capped: false }, { headers: noStore });

    const since = new Date(started - WINDOW_MS).toISOString();
    const until = new Date(started).toISOString();
    const db = serviceSupabase();
    let after = "";
    let pages = 0;
    let capped = false;
    for (;;) {
      const { data, error } = await db.rpc("pages_due_refresh", { since, until, after });
      if (error) {
        if (missingFunction(error)) return Response.json({ ok: true, pages, capped: false, creators: "skipped" }, { headers: noStore });
        return Response.json({ ok: false }, { status: 500, headers: noStore });
      }
      const names = (Array.isArray(data) ? data : []).map((row) => row.username);
      for (const name of names) {
        if (typeof name !== "string" || !isUsernameFormat(name)) continue;
        // Each key the proxy makes of the name (ADR 0124): the plain page and the page in each language and ranking.
        for (const key of creatorKeys(name)) revalidatePath(`/u/${key}`);
        pages += 1;
      }
      const last = names.at(-1);
      if (names.length < PAGE_SIZE || typeof last !== "string") break;
      if (Date.now() - started >= BUDGET_MS) {
        capped = true;
        break;
      }
      after = last;
    }
    return Response.json({ ok: true, pages, capped }, { headers: noStore });
  } catch {
    return Response.json({ ok: false }, { status: 500, headers: noStore });
  }
}

export async function GET(request: Request) {
  return refresh(request);
}

export async function POST(request: Request) {
  return refresh(request);
}
