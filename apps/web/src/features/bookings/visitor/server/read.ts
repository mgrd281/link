import "server-only";

import { nearestFreeTimes, offersOption, readAvailability } from "@/features/bookings/server/availability";
import { slotEngine, type DaySlots, type Slot } from "@/features/bookings/slots";
import type { Db } from "@/lib/supabase/server";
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

/** The slots of one option for the local dates `fromDay` to `toDay` (both included, at most 31). */
export async function readDays(client: Db, username: string, optionId: string, fromDay: Day, toDay: Day, now: Date): Promise<DaysRead> {
  const read = await readAvailability(client, username, fromDay, toDay);
  if (read.kind === "error") return { kind: "error" };
  if (read.kind === "none") return { kind: "none" };
  if (!offersOption(read.rows, optionId)) return { kind: "gone" };
  return { kind: "days", days: slotEngine(read.rows, { fromDay, toDay }).days(optionId, now) };
}

export type FirstFree = { kind: "day"; day: Day } | { kind: "empty" } | { kind: "error" } | { kind: "gone" } | { kind: "none" };

/** The first local date from `fromDay` to `lastDay` with a free time, read 31 days at a time. */
export async function firstFreeDay(client: Db, username: string, optionId: string, fromDay: Day, lastDay: Day, now: Date): Promise<FirstFree> {
  for (let from = fromDay; from <= lastDay; from = addDays(from, CHUNK)) {
    const to = addDays(from, CHUNK - 1) < lastDay ? addDays(from, CHUNK - 1) : lastDay;
    const read = await readDays(client, username, optionId, from, to, now);
    if (read.kind !== "days") return read;
    const open = read.days.find((day) => day.state === "open");
    if (open) return { kind: "day", day: open.day };
  }
  return { kind: "empty" };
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

/** A booking as the success view shows it after a reload (`?receipt=`): only this creator's, never the token. */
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
  key: string;
  emailCorrected: boolean;
}

export async function shownBooking(client: Db, username: string, id: string): Promise<ShownBooking | null> {
  const { data: profile } = await client.from("profiles").select("id").eq("username", username).maybeSingle();
  if (!profile) return null;
  const { data } = await client
    .from("bookings")
    .select("id, reference, status, starts_at, ends_at, expires_at, service_title, minutes, place_kind, place_label, place_detail, visitor_email, visitor_locale, visitor_time_zone, idempotency_key, email_corrected")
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
    key: data.idempotency_key,
    emailCorrected: data.email_corrected,
  };
}
