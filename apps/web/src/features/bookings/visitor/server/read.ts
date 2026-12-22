import "server-only";

import { nearestFree, nearestFreeTimes, nearRange, offersOption, readAvailability } from "@/features/bookings/server/availability";
import { scheduleCalendarRefresh } from "@/features/bookings/server/calendars";
import { slotEngine, type AvailabilityRows, type DaySlots, type Slot } from "@/features/bookings/slots";
import { serviceSupabase, type Db } from "@/lib/supabase/server";
import { addDays, type Day } from "@/lib/time/zoned";

/**
 * The server-rendered steps' reads (ADR 0110 §6, §8), over B3's `booking_availability` and slot engine
 * (features/bookings/server/availability.ts): a range of days for one option, the first free day in the booking
 * window, a stale `?start=` re-checked without writing (`booking_slot_allowed`), and the retention the notice names.
 */

/** The most one availability read spans (booking_availability's limit). */
const CHUNK = 31;

export type DaysRead =
  | { kind: "days"; days: DaySlots[] }
  /** The option is no longer offered (410 `option`): the service changed under the visitor. */
  | { kind: "gone" }
  /** No offer any more (the gate closed) or no public page. */
  | { kind: "none" }
  | { kind: "error" };

/**
 * The slots of one option for the local dates `fromDay` to `toDay` (both included, at most 31), judged against the last
 * copy of the creator's connected calendars; an old copy is read again after the page has gone (§13).
 */
export async function readDays(client: Db, username: string, optionId: string, fromDay: Day, toDay: Day, now: Date): Promise<DaysRead> {
  const read = await readAvailability(client, username, fromDay, toDay);
  if (read.kind === "error") return { kind: "error" };
  if (read.kind === "none") return { kind: "none" };
  scheduleCalendarRefresh(username, read.rows);
  return daysFromRows(read.rows, optionId, fromDay, toDay, now);
}

/** The slots of one option from rows read for exactly `fromDay` to `toDay`. */
export function daysFromRows(rows: AvailabilityRows, optionId: string, fromDay: Day, toDay: Day, now: Date): DaysRead {
  if (!offersOption(rows, optionId)) return { kind: "gone" };
  return { kind: "days", days: slotEngine(rows, { fromDay, toDay }).days(optionId, now) };
}

export type FirstFree = { kind: "day"; day: Day } | { kind: "empty" } | { kind: "error" } | { kind: "gone" } | { kind: "none" };

type DaysReader = (optionId: string, fromDay: Day, toDay: Day, now: Date) => Promise<DaysRead>;

/** The first local date from `fromDay` to `lastDay` with a free time, read 31 days at a time. */
async function firstFreeOf(read: DaysReader, optionId: string, fromDay: Day, lastDay: Day, now: Date): Promise<FirstFree> {
  for (let from = fromDay; from <= lastDay; from = addDays(from, CHUNK)) {
    const to = addDays(from, CHUNK - 1) < lastDay ? addDays(from, CHUNK - 1) : lastDay;
    const days = await read(optionId, from, to, now);
    if (days.kind !== "days") return days;
    const open = days.days.find((day) => day.state === "open");
    if (open) return { kind: "day", day: open.day };
  }
  return { kind: "empty" };
}

/** The first local date from `fromDay` to `lastDay` with a free time, read 31 days at a time. */
export function firstFreeDay(client: Db, username: string, optionId: string, fromDay: Day, lastDay: Day, now: Date): Promise<FirstFree> {
  return firstFreeOf((option, from, to, at) => readDays(client, username, option, from, to, at), optionId, fromDay, lastDay, now);
}

/** Whether a start read from an address is still bookable (read-only), and if not the three nearest free times. */
export async function recheckStart(client: Db, username: string, optionId: string, start: string, now: Date): Promise<{ free: true } | { free: false; nearest: Slot[] }> {
  const { data, error } = await client.rpc("booking_slot_allowed", { handle: username, slot_option: optionId, slot_start: start });
  if (!error && data) return { free: true };
  return { free: false, nearest: await nearestFreeTimes(client, username, optionId, new Date(start), now) };
}

/** How many days after the appointment the visitor's details are deleted (the notice names it; 90 by default). */
export async function retentionDays(client: Db, username: string): Promise<number> {
  const { data: profile } = await client.from("profiles").select("id").eq("username", username).maybeSingle();
  if (!profile) return 90;
  const { data } = await client.from("booking_settings").select("retention_days").eq("profile_id", profile.id).maybeSingle();
  return typeof data?.retention_days === "number" ? data.retention_days : 90;
}

/**
 * What the flow's steps read: the free days and times, the first free day, a stale start re-checked, the retention the
 * notice names and a booking shown again by its receipt. A creator's flow reads the database (`liveReads`); an example
 * flow reads its fictional rows (`rowReads`) and shows no booking again.
 */
export interface FlowReads {
  days: DaysReader;
  firstFree: (optionId: string, fromDay: Day, lastDay: Day, now: Date) => Promise<FirstFree>;
  recheck: (optionId: string, start: string, now: Date) => Promise<{ free: true } | { free: false; nearest: Slot[] }>;
  retention: () => Promise<number>;
  shown: (id: string) => Promise<ShownBooking | null>;
}

/** A creator's flow: the database, through the service role (the client is made on first use). */
export function liveReads(username: string): FlowReads {
  let client: Db | null = null;
  const db = () => (client ??= serviceSupabase());
  return {
    days: (optionId, fromDay, toDay, now) => readDays(db(), username, optionId, fromDay, toDay, now),
    firstFree: (optionId, fromDay, lastDay, now) => firstFreeDay(db(), username, optionId, fromDay, lastDay, now),
    recheck: (optionId, start, now) => recheckStart(db(), username, optionId, start, now),
    retention: () => retentionDays(db(), username),
    shown: (id) => shownBooking(db(), username, id),
  };
}

/** An example flow: its fictional rows of the dates asked for, read by the same slot engine. */
export function rowReads(rows: (fromDay: Day, toDay: Day) => AvailabilityRows, retention = 90): FlowReads {
  const days: DaysReader = (optionId, fromDay, toDay, now) => Promise.resolve(daysFromRows(rows(fromDay, toDay), optionId, fromDay, toDay, now));
  return {
    days,
    firstFree: (optionId, fromDay, lastDay, now) => firstFreeOf(days, optionId, fromDay, lastDay, now),
    recheck: (optionId, start, now) => {
      const at = new Date(start);
      const { fromDay, toDay } = nearRange(at);
      const read = rows(fromDay, toDay);
      let free = false;
      try {
        free = slotEngine(read, { fromDay, toDay }).problems(optionId, at, now).length === 0;
      } catch {
        free = false;
      }
      return Promise.resolve(free ? { free: true as const } : { free: false as const, nearest: nearestFree(read, optionId, at, now) });
    },
    retention: () => Promise.resolve(retention),
    shown: () => Promise.resolve(null),
  };
}

/**
 * A booking as the success view shows it after a reload (`?receipt=`): only this creator's, never the token and never
 * the idempotency key (a reload never polls, and a key in the page would let anyone with the address replay the create).
 */
export interface ShownBooking {
  id: string;
  reference: string;
  status: string;
  startsAt: string;
  endsAt: string;
  expiresAt: string | null;
  serviceTitle: string;
  minutes: number;
  placeKind: string;
  placeLabel: string;
  placeDetail: string | null;
  email: string | null;
  locale: string;
  timeZone: string | null;
  emailCorrected: boolean;
}

export async function shownBooking(client: Db, username: string, id: string): Promise<ShownBooking | null> {
  const { data: profile } = await client.from("profiles").select("id").eq("username", username).maybeSingle();
  if (!profile) return null;
  const { data } = await client
    .from("bookings")
    .select("id, reference, status, starts_at, ends_at, expires_at, service_title, minutes, place_kind, place_label, place_detail, visitor_email, visitor_locale, visitor_time_zone, email_corrected")
    .eq("id", id)
    .eq("profile_id", profile.id)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    reference: data.reference,
    status: data.status,
    startsAt: new Date(data.starts_at).toISOString(),
    endsAt: new Date(data.ends_at).toISOString(),
    expiresAt: data.expires_at === null ? null : new Date(data.expires_at).toISOString(),
    serviceTitle: data.service_title,
    minutes: data.minutes,
    placeKind: data.place_kind,
    placeLabel: data.place_label,
    placeDetail: data.place_detail,
    email: data.visitor_email,
    locale: data.visitor_locale,
    timeZone: data.visitor_time_zone,
    emailCorrected: data.email_corrected,
  };
}
