import "server-only";

import type { Db } from "@/lib/supabase/server";

import { firstDifference, nodeTransitions, type OffsetRow } from "../../../../scripts/check-zone-parity.mjs";

/** Days ahead the daily check compares (the script's default too). */
export const PARITY_DAYS = 400;
/** Zones one run compares at most (each is about 10,000 offset probes in SQL). */
export const PARITY_MAX_ZONES = 30;

/**
 * The daily zone parity inside the bookings job (ADR 0110 §6 "Runtime parity"): for each zone an account uses, Node's
 * offsets for the next 400 days (`nodeTransitions`, the script's own) against `booking_zone_offsets`. Answers null when
 * all agree, the first differing zone's id when one differs, "failed" when the database could not be asked. The
 * script (`scripts/check-zone-parity.mjs`) covers every offered zone in CI and at launch.
 */
export async function zoneParity(db: Db, now: Date): Promise<string | null> {
  const { data, error } = await db.from("booking_settings").select("time_zone").limit(5000);
  if (error) return "failed";
  const zones = [...new Set(data.map((row) => row.time_zone))].sort().slice(0, PARITY_MAX_ZONES);
  const from = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
  for (const zone of zones) {
    const { data: rows, error: failed } = await db.rpc("booking_zone_offsets", { zone, from_at: from.toISOString(), days: PARITY_DAYS });
    if (failed) return "failed";
    const sql: OffsetRow[] = rows.map((row) => ({ at: Date.parse(row.valid_from), offset: row.offset_minutes }));
    if (firstDifference(nodeTransitions(zone, from.getTime(), PARITY_DAYS), sql) !== null) return zone;
  }
  return null;
}
