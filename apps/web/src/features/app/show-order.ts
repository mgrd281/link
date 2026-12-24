import { isShowDate } from "@/features/directions/editor/state";

import type { FieldErrors } from "./page-rules";

/**
 * Helpers for the Events editor's long list of shows (ADR 0096): the order of "Sort by date", the
 * ticket address that tells pasted shows apart in a folded row, and the few words that say what a
 * folded show still needs.
 */

/** A time as the schema takes it ("HH:MM", 00:00 to 23:59); anything else counts as no time. */
const SHOW_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The shows ordered by date, then time, as a permutation: `order[newIndex] = oldIndex`. On one day a
 * show with a time comes before one without. Shows without a valid date (`isShowDate`) keep their order
 * at the end; shows that tie keep theirs too.
 */
export function byDate(items: readonly { date: string; time?: string | undefined }[]): number[] {
  const keys = items.map((item, index) => ({
    index,
    date: isShowDate(item.date) ? item.date : null,
    time: item.time !== undefined && SHOW_TIME.test(item.time) ? item.time : null,
  }));
  const compare = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);
  return keys
    .sort((a, b) => {
      if (a.date === null || b.date === null) return compare(a.date, b.date) || a.index - b.index;
      return compare(a.date, b.date) || compare(a.time, b.time) || a.index - b.index;
    })
    .map((key) => key.index);
}

/**
 * A ticket address in a few words, the host without "www." and the path without its closing slash
 * ("https://www.eventim.de/event/x-12/" is "eventim.de/event/x-12"), or null when it is no web address.
 */
export function ticketLabel(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !parsed.hostname) return null;
  let path = parsed.pathname.replace(/\/+$/, "");
  try {
    path = decodeURI(path);
  } catch {
    // A broken escape stays as it was written.
  }
  return `${parsed.hostname.replace(/^www\./i, "")}${path}`;
}

/** What a show still needs, for a folded row's problem line (`app.fields.showProblem`). */
export type ShowMissing = "date" | "city" | "both" | "other";

/**
 * What the form's errors say about show `index` (keys `items.<index>.<field>`): its date, its city,
 * both, something else, or nothing.
 */
export function showMissing(errors: FieldErrors, index: number): ShowMissing | null {
  const prefix = `items.${String(index)}.`;
  const date = Boolean(errors[`${prefix}date`]);
  const city = Boolean(errors[`${prefix}city`]);
  if (date && city) return "both";
  if (date) return "date";
  if (city) return "city";
  return Object.entries(errors).some(([key, message]) => key.startsWith(prefix) && Boolean(message)) ? "other" : null;
}
