import { after } from "next/server";

import { calendarEnv, runCalendarJob } from "@/features/bookings/server/calendars";
import { bookingRoutesOn } from "@/features/bookings/server/guard";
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
 * The job that reads the creators' own calendars (ADR 0110 §13; plan B7 item 2). pg_cron's `linkyo-booking-calendars`
 * posts here every 15 minutes through `worker_call('booking-calendars')` (5 s timeout) with `BOOKING_WORKER_SECRET`,
 * which this route and the bookings job accept and no other (B5-R8); tests and the local timer call it with
 * `MAINTENANCE_SECRET`. A caller without one of BOOKING_WORKER_SECRET, MAINTENANCE_SECRET or CRON_SECRET, and any call
 * while bookings are off, gets a 404 with no body, as if the route did not exist (ADR 0097). Allowed, it answers **202
 * at once** and reads in `after()` (features/bookings/server/calendars.ts).
 * The one exception to that 404: with real accounts, while bookings are off, BOOKING_WORKER_SECRET alone gets a 202 and
 * the job only rehearses (rehearsal.ts): one heartbeat, no calendar read, so go-live can wait for it to be green (O.7d).
 */
function run(request: Request): Response {
  if (!bookingRoutesOn()) {
    if (!supabaseEnabled || !routeSecretAllowed(request, "BOOKING_WORKER_SECRET")) return absent();
    after(() => rehearseJob("booking-calendars"));
    return accepted();
  }
  if (!maintenanceAllowed(request, ["BOOKING_WORKER_SECRET"])) return absent();
  after(async () => {
    await runCalendarJob(calendarEnv());
  });
  return accepted();
}

export function GET(request: Request) {
  return run(request);
}

export function POST(request: Request) {
  return run(request);
}
