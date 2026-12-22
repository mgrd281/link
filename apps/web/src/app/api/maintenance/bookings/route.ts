import { after } from "next/server";

import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { outboxEnv, runOutboxJob } from "@/features/bookings/server/outbox";
import { maintenanceAllowed } from "@/lib/server/maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/**
 * The bookings job (ADR 0110 §12; plan B5 item 2). pg_cron's `linkyo-booking-notify` posts here every 5 minutes through
 * `worker_call('bookings')` (5 s timeout) with `BOOKING_WORKER_SECRET`, which only the bookings' jobs accept (B5-R8); tests and
 * the local timer call it with `MAINTENANCE_SECRET`. A caller without one of BOOKING_WORKER_SECRET, MAINTENANCE_SECRET or
 * CRON_SECRET, and any call while bookings are off (the demo, a build without the flag), gets a 404 with no body, as if
 * the route did not exist (ADR 0097). Allowed, it answers **202 at once** and does the work in
 * `after()`: the outbox in batches of 5 for at most 45 s, the delivery polling, the daily zone parity and the heartbeat.
 */
function run(request: Request): Response {
  if (!bookingRoutesOn() || !maintenanceAllowed(request, ["BOOKING_WORKER_SECRET"])) return new Response(null, { status: 404, headers: noStore });
  after(async () => {
    await runOutboxJob(outboxEnv());
  });
  return Response.json({ ok: true, accepted: true }, { status: 202, headers: noStore });
}

export function GET(request: Request) {
  return run(request);
}

export function POST(request: Request) {
  return run(request);
}
