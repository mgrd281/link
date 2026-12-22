import { after } from "next/server";

import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { outboxEnv, runOutboxJob } from "@/features/bookings/server/outbox";
import { rehearseJob } from "@/features/bookings/server/rehearsal";
import { maintenanceAllowed, routeSecretAllowed } from "@/lib/server/maintenance";
import { supabaseEnabled } from "@/lib/supabase/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };
const absent = () => new Response(null, { status: 404, headers: noStore });
const accepted = () => Response.json({ ok: true, accepted: true }, { status: 202, headers: noStore });

/**
 * The bookings job (ADR 0110 §12; plan B5 item 2). pg_cron's `linkyo-booking-notify` posts here every 5 minutes through
 * `worker_call('bookings')` (5 s timeout) with `BOOKING_WORKER_SECRET`, which only the bookings' jobs accept (B5-R8); tests and
 * the local timer call it with `MAINTENANCE_SECRET`. A caller without one of BOOKING_WORKER_SECRET, MAINTENANCE_SECRET or
 * CRON_SECRET, and any call while bookings are off (the demo, a build without the flag), gets a 404 with no body, as if
 * the route did not exist (ADR 0097). Allowed, it answers **202 at once** and does the work in
 * `after()`: the outbox in batches of 5 for at most 45 s, the delivery polling, the daily zone parity and the heartbeat.
 * The one exception to that 404: with real accounts, while bookings are off, BOOKING_WORKER_SECRET alone gets a 202 and
 * the job only rehearses (rehearsal.ts): one heartbeat, no e-mail, so go-live can wait for it to be green (O.7d).
 */
function run(request: Request): Response {
  if (!bookingRoutesOn()) {
    if (!supabaseEnabled || !routeSecretAllowed(request, "BOOKING_WORKER_SECRET")) return absent();
    after(() => rehearseJob("bookings"));
    return accepted();
  }
  if (!maintenanceAllowed(request, ["BOOKING_WORKER_SECRET"])) return absent();
  after(async () => {
    await runOutboxJob(outboxEnv());
  });
  return accepted();
}

export function GET(request: Request) {
  return run(request);
}

export function POST(request: Request) {
  return run(request);
}
