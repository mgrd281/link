import "server-only";

import { serviceSupabase } from "@/lib/supabase/server";

import { bookingTransport } from "./mail-transport";
import { bookingSecrets } from "./tokens";

/**
 * The rehearsal of a booking job, before bookings go live (go-live step O.7d; ADR 0110 §26). The flag may only be
 * switched on once the jobs' heartbeats are green, and both job routes do not exist while it is off. So with real
 * accounts and pg_cron's own secret a route rehearses instead: it proves the way from pg_cron through Vault to our
 * server and back into the database, and for the bookings that e-mails could go out, and writes one heartbeat.
 *
 * It does none of the job's work: it claims and sends no e-mail, polls no delivery, reads no calendar and compares no
 * time zones. The heartbeat's meaning stays what it is: a job that could do its work, now.
 */
export type RehearsedJob = "bookings" | "booking-calendars";

/** Whether the booking e-mails could go out: a transport that delivers (any counts away from Vercel) and the secret their links need. */
function bookingsReady(): boolean {
  const transport = bookingTransport()?.transport;
  if (transport === undefined || bookingSecrets() === null) return false;
  return transport === "tem" || !process.env.VERCEL;
}

/** Beats once for `job` and logs one line: no setting's value, no message, only the database's error code. Never throws. */
export async function rehearseJob(job: RehearsedJob): Promise<void> {
  const ready = job === "booking-calendars" || bookingsReady();
  let code: string | null = null;
  try {
    const { error } = await serviceSupabase().rpc("booking_heartbeat_beat", { job, ok: ready });
    if (error) code = error.code === "" ? "unknown" : error.code;
  } catch {
    code = "unknown";
  }
  console.warn(JSON.stringify({ evt: "bookings_rehearsal", job, ok: ready && code === null, ...(code === null ? {} : { code }) }));
}
