import { formatterIn } from "@/lib/time/zoned";

import type { CalendarConnection, CalendarError } from "./types";

/*
 * What a connected calendar's row says (ADR 0110 §13, §14): it is being read, when it was read and what was found, or
 * that it cannot be read now, since when and why. Pure: the row draws it, a test reads it.
 *
 * The job reads calendars only while the account accepts bookings (`enabled`, D-14). While it does not, a read's age is
 * no fault of the calendar and nobody can book: only what really went wrong is said then.
 */

export type CalendarStatus =
  | { kind: "reading" }
  /** Never read, and nothing reads it by itself while bookings are off. */
  | { kind: "waiting" }
  /** `count`: its busy times; null once they are deleted, 30 days after the last good read (booking_purge). */
  | { kind: "read"; at: string; count: number | null }
  /**
   * `since`: the last good read, null when there never was one. `stale`: 30 minutes have passed without one, so the
   * owner's choice for such a calendar holds (`busyStale`) and the note says what it means for the page.
   */
  | { kind: "unread"; since: string | null; error: CalendarError | null; stale: boolean };

/**
 * A calendar without a good read for 30 minutes is unread, whatever its state. Before that, one that only a new address
 * can help (`broken`) and one whose first read failed say so at once; one that failed once after a good read keeps that
 * read, which still holds.
 */
export function calendarStatus(
  calendar: Pick<CalendarConnection, "state" | "stale" | "lastOkAt" | "lastError" | "events">,
  enabled: boolean,
): CalendarStatus {
  const { state, lastOkAt, lastError, events } = calendar;
  const stale = enabled && calendar.stale;
  if (stale || state === "broken" || (lastOkAt === null && lastError !== null))
    return { kind: "unread", since: lastOkAt, error: lastError, stale };
  if (lastOkAt === null) return { kind: enabled ? "reading" : "waiting" };
  return { kind: "read", at: lastOkAt, count: events };
}

/**
 * The day and time of a calendar's last good read ("10. Mai um 09:20"), in the account's zone; the hour as `formatTime`
 * writes it, which gives the time of a good read in the same row while the job reads it.
 */
export function calendarSince(locale: string, zone: string, at: string): string {
  return formatterIn(locale, zone, {
    day: "numeric",
    month: "long",
    hour: new Intl.Locale(locale).hourCycle === "h12" ? "numeric" : "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

/** The day the feed's address was made ("22. Dezember 2026"): a subscription may run for years. */
export function feedSince(locale: string, zone: string, at: string): string {
  return formatterIn(locale, zone, { day: "numeric", month: "long", year: "numeric" }).format(new Date(at));
}
