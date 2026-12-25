import "server-only";

import { anonServerSupabase, type Db } from "@/lib/supabase/server";

import { bookingsLive } from "./migration";

/**
 * Honest reminders (ADR 0110 §12; plan B5 item 6, SA-7): the dashboard's reminder settings and every reminder sentence of
 * the flow, help and pricing show only while `LINKYO_BOOKING_REMINDERS=on` and the bookings job's heartbeat ended well
 * within the last 15 minutes; the job passes the same switch to the claim, so what the site says and what the outbox
 * does never part. The one exception is step 3's notice, which always names the legal basis of reminders and the right to
 * object: a booking made before the switch is on can still be reminded after it. The heartbeat is read through
 * `booking_job_fresh` (granted to anon; no account data), kept per server process for a minute, and a failing read says
 * "not now".
 */
export const REMINDERS_HEARTBEAT_MINUTES = 15;
export const REMINDERS_PROBE_MS = 60_000;
export const REMINDERS_PROBE_TIMEOUT_MS = 3000;

/** `LINKYO_BOOKING_REMINDERS=on`: the switch the job passes to the claim. */
export const remindersSwitchOn = (env: Readonly<Record<string, string | undefined>> = process.env): boolean => env.LINKYO_BOOKING_REMINDERS?.trim() === "on";

let probe: { answer: Promise<boolean>; until: number } | null = null;

async function ask(client: Db): Promise<boolean> {
  try {
    const { data, error } = await client
      .rpc("booking_job_fresh", { job: "bookings", minutes: REMINDERS_HEARTBEAT_MINUTES })
      .abortSignal(AbortSignal.timeout(REMINDERS_PROBE_TIMEOUT_MS));
    return error === null && data;
  } catch {
    return false;
  }
}

/** `siteState().bookingReminders`: bookings live, the switch on and the heartbeat fresh. */
export async function bookingRemindersLive(
  env: Readonly<Record<string, string | undefined>> = process.env,
  now: () => number = Date.now,
  client: () => Db = anonServerSupabase,
): Promise<boolean> {
  if (!remindersSwitchOn(env) || !(await bookingsLive())) return false;
  if (probe !== null && now() < probe.until) return probe.answer;
  const current = { answer: ask(client()), until: Number.POSITIVE_INFINITY };
  probe = current;
  await current.answer;
  current.until = now() + REMINDERS_PROBE_MS;
  return current.answer;
}

/** Tests only: forget the last probe. */
export function forgetRemindersProbe(): void {
  probe = null;
}
