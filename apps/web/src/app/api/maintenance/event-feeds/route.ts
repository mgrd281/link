import { revalidateCreatorPages } from "@/features/creator/revalidate";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { providerFor } from "@/features/event-feeds/server/provider";
import { RpcFailed } from "@/features/event-feeds/server/quota";
import { runDueFeeds } from "@/features/event-feeds/server/sync";
import { maintenanceAllowed } from "@/lib/server/maintenance";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/**
 * The tour-date job (ADR 0104, spec §5.5). Vercel Cron calls it with GET once a day at 04:17 UTC (after the sweep at
 * 03:33); POST is for manual runs. Only a caller with MAINTENANCE_SECRET or CRON_SECRET gets past
 * `maintenanceAllowed`; anyone else, a demo build and a deployment without the feature (no key, a refused base address)
 * get a 404 with no body, as if the route did not exist.
 *
 * One run reads the due feeds within its budget (`runDueFeeds`: chunks of 12, 3 calls in flight, 4 starts a second,
 * no new chunk after 45 s, at most 150 feeds) and answers `{ ok, claimed, synced, changed, failed, skipped, quota }`.
 * While the hosted database lacks the migration, the run is skipped with a 200 and one warning, so the daily job does
 * not alarm; any other database error is a 500. Nothing about a feed, an account or the provider is logged.
 */
async function run(request: Request): Promise<Response> {
  if (!maintenanceAllowed(request) || !supabaseEnabled || !eventFeedsEnabled()) return new Response(null, { status: 404, headers: noStore });
  try {
    const result = await runDueFeeds({
      service: serviceSupabase(),
      provider: (id) => providerFor(id),
      now: () => new Date(),
      revalidate: (usernames) => {
        revalidateCreatorPages(usernames);
      },
      sleep: (ms) =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, ms);
        }),
      clock: () => Date.now(),
    });
    return Response.json({ ok: true, ...result }, { headers: noStore });
  } catch (error) {
    if (error instanceof RpcFailed && missingInDatabase(error)) {
      console.warn("event_feeds_migration_missing");
      return Response.json({ ok: true, skipped: "migration" }, { headers: noStore });
    }
    return Response.json({ ok: false }, { status: 500, headers: noStore });
  }
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
