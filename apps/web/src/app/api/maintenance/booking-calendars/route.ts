import { after } from "next/server";

import { calendarEnv, runCalendarJob } from "@/features/bookings/server/calendars";
import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { maintenanceAllowed } from "@/lib/server/maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/**
 * The job that reads the creators' own calendars (ADR 0110 §13; plan B7 item 2). pg_cron's `linkyo-booking-calendars`
 * posts here every 15 minutes through `worker_call('booking-calendars')` (5 s timeout) with `BOOKING_WORKER_SECRET`,
 * which this route and the bookings job accept and no other (B5-R8); tests and the local timer call it with
 * `MAINTENANCE_SECRET`. A caller without one of BOOKING_WORKER_SECRET, MAINTENANCE_SECRET or CRON_SECRET, and any call
 * while bookings are off, gets a 404 with no body, as if the route did not exist (ADR 0097). Allowed, it answers **202
 * at once** and reads in `after()` (features/bookings/server/calendars.ts).
 */
function run(request: Request): Response {
  if (!bookingRoutesOn() || !maintenanceAllowed(request, ["BOOKING_WORKER_SECRET"])) {
    return new Response(null, { status: 404, headers: noStore });
  }
  after(async () => {
    await runCalendarJob(calendarEnv());
  });
  return Response.json({ ok: true, accepted: true }, { status: 202, headers: noStore });
}

export function GET(request: Request) {
  return run(request);
}

export function POST(request: Request) {
  return run(request);
}
