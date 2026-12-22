import "server-only";

import { bookingsEnabled, readBookingsLive } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { anonServerSupabase, type Db } from "@/lib/supabase/server";

/**
 * Whether the bookings migration is on the database (ADR 0110 §16), the third condition of `siteState().bookings`
 * besides real accounts and the flag: production runs ahead of the hosted database (build plan §1), and no site line
 * may say bookings are there before their functions are. Asked only with real accounts and the flag on: the demo and
 * a build with the flag off make no call at all.
 *
 * The probe calls `booking_offer()` (granted to anon) for a name nobody can have, and `booking_job_fresh()` (granted to
 * anon, from 20261221110000_booking_scheduler.sql): without the scheduler's functions no e-mail leaves, not even a
 * hold's code, so bookings are not live on a database that stops before it (B5 review R9). Both answering without an
 * error means the migrations are there; `missingInDatabase()` means they are not. A probe that fails otherwise (the
 * network, a timeout) says "not yet" too, so a doubt never shows a booking line. Answers are kept per server process (a found migration for
 * five minutes, anything else for one); callers at the same moment share one probe.
 */
export const PROBE_PRESENT_MS = 5 * 60_000;
export const PROBE_ABSENT_MS = 60_000;
/** A probe never holds a page (or a static build) longer than this. */
export const PROBE_TIMEOUT_MS = 3000;
/** Not a username (the pattern needs letters, digits and dots or underscores), so the function reads no account. */
const NOBODY = "-";

interface Probe {
  answer: Promise<boolean>;
  /** Until when the answer stands; set when it is known. */
  until: number;
}

let probe: Probe | null = null;

async function ask(client: Db): Promise<boolean> {
  try {
    const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
    const answers = await Promise.all([
      client.rpc("booking_offer", { handle: NOBODY }).abortSignal(signal),
      client.rpc("booking_job_fresh", { job: "bookings", minutes: 15 }).abortSignal(signal),
    ]);
    const error = answers.find((answer) => answer.error !== null)?.error ?? null;
    if (error === null) return true;
    if (!missingInDatabase(error)) console.error(`bookings: migration probe failed ${error.code === "" ? "unknown" : error.code}`);
    return false;
  } catch (error) {
    console.error(`bookings: migration probe failed ${error instanceof Error ? error.name : "unknown"}`);
    return false;
  }
}

/** The bookings migration is on the database (false without real accounts or the flag, without a call). */
export async function bookingsMigrated(now: () => number = Date.now, client: () => Db = anonServerSupabase): Promise<boolean> {
  if (!supabaseEnabled || !bookingsEnabled) return false;
  if (probe !== null && now() < probe.until) return probe.answer;
  const current: Probe = { answer: ask(client()), until: Number.POSITIVE_INFINITY };
  probe = current;
  const found = await current.answer;
  current.until = now() + (found ? PROBE_PRESENT_MS : PROBE_ABSENT_MS);
  return found;
}

/** `siteState().bookings`: real accounts, the flag and the migration. */
export async function bookingsLive(): Promise<boolean> {
  return readBookingsLive(supabaseEnabled, bookingsEnabled, await bookingsMigrated());
}

/** Tests only: forget the last probe. */
export function forgetProbe(): void {
  probe = null;
}
