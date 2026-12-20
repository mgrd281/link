import "server-only";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { slotEngine, type AvailabilityRows, type DaySlots, type Slot } from "@/features/bookings/slots";
import type { Db } from "@/lib/supabase/server";
import { addDays, type Day } from "@/lib/time/zoned";

import type { DatabaseError, Refusal } from "./respond";

/**
 * The visitor's view of an account's free times (ADR 0110 §6, §8): one read of `booking_availability` (service role)
 * and the slot engine over it. Used by the slots route (the island's week changes), by the create and manage routes for
 * the three nearest free times after a refused time, and by B4's server-rendered steps.
 */

export type AvailabilityRead =
  | { kind: "rows"; rows: AvailabilityRows }
  /** No account by that name, its page is not public, or it has no offer (booking_availability answers null). */
  | { kind: "none" }
  | { kind: "error"; error: DatabaseError };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar date as `YYYY-MM-DD`, or null for anything else (31 February included). */
export function readDay(value: unknown): Day | null {
  if (typeof value !== "string" || !DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

/** The longest range one read may span, in days (booking_availability refuses longer ones). */
export const MAX_RANGE_DAYS = BOOKING_LIMITS.availabilityMaxDays;

/** Reads the rows for the account's local dates `fromDay` to `toDay` (both included, at most 31). */
export async function readAvailability(client: Db, username: string, fromDay: Day, toDay: Day, exceptBooking?: string): Promise<AvailabilityRead> {
  const { data, error } = await client.rpc("booking_availability", {
    handle: username,
    from_day: fromDay,
    to_day: toDay,
    ...(exceptBooking ? { except_booking: exceptBooking } : {}),
  });
  if (error) return { kind: "error", error };
  if (data === null || typeof data !== "object" || Array.isArray(data)) return { kind: "none" };
  return { kind: "rows", rows: data as unknown as AvailabilityRows };
}

/** The slots of `days` local dates from `fromDay` for one option at `now`, from rows read for exactly those dates. */
export function daysOf(rows: AvailabilityRows, optionId: string, fromDay: Day, days: number, now: Date): DaySlots[] {
  return slotEngine(rows, { fromDay, toDay: addDays(fromDay, days - 1) }).days(optionId, now);
}

/** Whether the rows list the option (an active service's): otherwise the option is gone (410 `option`). */
export const offersOption = (rows: AvailabilityRows, optionId: string): boolean => rows.options.some((option) => option.id === optionId);

/** How far around a refused time the nearest free ones are looked for: four UTC dates either way (any zone's ±3 local). */
const NEAR_DAYS = 4;

/** The UTC date range read for the times near `start`. */
export function nearRange(start: Date): { fromDay: Day; toDay: Day } {
  const day = start.toISOString().slice(0, 10);
  return { fromDay: addDays(day, -NEAR_DAYS), toDay: addDays(day, NEAR_DAYS) };
}

/**
 * The `count` free starts of the option nearest to `start` (by distance either way, ties to the earlier), in time order:
 * what step 2 offers after "Diese Zeit ist nicht mehr frei" (ADR 0110 §5).
 */
export function nearestFree(rows: AvailabilityRows, optionId: string, start: Date, now: Date, count = 3): Slot[] {
  const { fromDay, toDay } = nearRange(start);
  const slots = slotEngine(rows, { fromDay, toDay })
    .days(optionId, now)
    .flatMap((day) => day.slots);
  const at = start.getTime();
  const distance = (slot: Slot) => Math.abs(Date.parse(slot.start) - at);
  return slots
    .toSorted((a, b) => distance(a) - distance(b) || Date.parse(a.start) - Date.parse(b.start))
    .slice(0, count)
    .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

/** The nearest free times for an answer, read fresh (`[]` when the read fails: the refusal stands without them). */
export async function nearestFreeTimes(client: Db, username: string, optionId: string, start: Date, now: Date, exceptBooking?: string): Promise<Slot[]> {
  const { fromDay, toDay } = nearRange(start);
  const read = await readAvailability(client, username, fromDay, toDay, exceptBooking);
  return read.kind === "rows" ? nearestFree(read.rows, optionId, start, now) : [];
}

/** A refused time's answer (409) with the three nearest free times added, for step 2 or the manage page's move. */
export async function withNearest(
  outcome: Refusal,
  lookup: { client: Db; username: string; optionId: string; start: Date; now: Date; exceptBooking?: string | undefined },
): Promise<Refusal> {
  const nearest = await nearestFreeTimes(lookup.client, lookup.username, lookup.optionId, lookup.start, lookup.now, lookup.exceptBooking);
  return { ...outcome, extra: { ...outcome.extra, nearest } };
}
