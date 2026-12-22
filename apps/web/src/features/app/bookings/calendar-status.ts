import { formatterIn } from "@/lib/time/zoned";

import type { CalendarConnection, CalendarError } from "./types";

/*
 * What a connected calendar's row says (ADR 0110 §13, §14): it is being read, when it was read and what was found, or
 * that it cannot be read now, since when and why. Pure: the row draws it, a test reads it.
 */

export type CalendarStatus =
  | { kind: "reading" }
  | { kind: "read"; at: string; count: number }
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
): CalendarStatus {
  const { state, stale, lastOkAt, lastError, events } = calendar;
  if (stale || state === "broken" || (lastOkAt === null && lastError !== null))
    return { kind: "unread", since: lastOkAt, error: lastError, stale };
  if (lastOkAt === null) return { kind: "reading" };
  return { kind: "read", at: lastOkAt, count: events ?? 0 };
}

/**
 * The day and time of a calendar's last good read ("10. Mai um 09:20"), in the account's zone; the hour as `formatTime`
 * writes it, which gives the time of a good read in the same row.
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
