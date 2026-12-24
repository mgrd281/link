import type { DateTimeFormatOptions } from "next-intl";

/*
 * How the dashboard writes when a version went public (ADR 0098): "Besucher sehen die Version vom {date}." The
 * dashboard renders only in the browser, behind AppGate, so the creator's own clock is used (a creator in Dubai reads
 * Dubai time) and the server and the browser never disagree. Arabic keeps Latin digits, as everywhere in Linkyo
 * (features/media-kit/dates.ts, the e-mails).
 */

/** The clock as Buchungen writes it (features/bookings/format.ts): 24 hours in Arabic too, whose own default is 12. */
export const dashboardClock = (locale: string): { hourCycle?: "h23" } => (locale === "ar" ? { hourCycle: "h23" } : {});

/** The options for `useFormatter().dateTime(new Date(publishedAt), …)`: a medium date with a short time. */
export function publishedDateOptions(timeZone: string | undefined, locale: string): DateTimeFormatOptions {
  return { dateStyle: "medium", timeStyle: "short", numberingSystem: "latn", ...dashboardClock(locale), ...(timeZone ? { timeZone } : {}) };
}

let zone: string | null | undefined;

/** The browser's own time zone, read once; undefined where Intl does not name one (the formatter then uses its default). */
export function browserTimeZone(): string | undefined {
  if (zone === undefined) {
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch {
      zone = null;
    }
  }
  return zone ?? undefined;
}
