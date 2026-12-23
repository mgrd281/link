/**
 * The booking flow's formatters (ADR 0110 §6), on lib/time/zoned-core.ts's pinned ones: Gregorian calendar and Latin digits
 * in every language (Node resolves `ar-SA` to the Gregorian calendar, browsers have answered `islamic-umalqura`; the
 * pin settles it), 24 hours in German and Arabic, and English by the visitor's region: `en-US` 12 hours, every other
 * region 24 (the island reads `navigator.language`; without JavaScript the route reads `Accept-Language`). Weekdays are
 * `short` in German and English and `narrow` in Arabic. Zone labels are never abbreviations (Arabic renders "GMT+1" as
 * "غرينتش+1"): the long generic name and the offset, "Mitteleuropäische Zeit (UTC+1)".
 *
 * Calendar days (`YYYY-MM-DD`) are formatted at their UTC noon in UTC, so a day never shifts with the zone it is read in.
 */
import { formatterIn, offsetMinutes, type Day } from "@/lib/time/zoned-core";

export type BookingLang = "de" | "en" | "ar";

const REGION = /^[A-Za-z]{2}$/;

/** The pinned locale of a visitor: language, an optional region (two letters, else left out), the pins. */
export function bookingLocale(lang: BookingLang, region?: string | null): string {
  const country = region && REGION.test(region) ? region.toUpperCase() : undefined;
  const tag = new Intl.Locale(lang, country ? { region: country } : {});
  return new Intl.Locale(tag.toString(), {
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: lang === "en" && country === "US" ? "h12" : "h23",
  }).toString();
}

const noon = (day: Day) => new Date(`${day}T12:00:00Z`);
const isArabic = (locale: string) => new Intl.Locale(locale).language === "ar";

/** The comma between the parts of a label or a line: ", ", and the Arabic comma "، " in Arabic. */
export function listComma(locale: string): string {
  return isArabic(locale) ? "، " : ", ";
}

/**
 * How a time is written: two-digit hours on a 24-hour clock, plain hours on a 12-hour one. `bookingLocale` says which of
 * the two (its own pin, which `formatterIn` alone would drop); the dashboard's plain "en" has none, so its formatter's
 * own clock counts.
 */
export function clockOptions(locale: string, zone: string): Intl.DateTimeFormatOptions {
  const cycle = new Intl.Locale(locale).hourCycle ?? formatterIn(locale, zone, { hour: "numeric" }).resolvedOptions().hourCycle;
  return cycle === "h12" ? { hour: "numeric", minute: "2-digit", hourCycle: "h12" } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
}

/** The time of an instant on the clock of `zone`: two-digit hours on a 24-hour clock ("08:05", "14:05"), "2:05 PM". */
export function formatTime(locale: string, zone: string, at: Date): string {
  return formatterIn(locale, zone, clockOptions(locale, zone)).format(at);
}

/** The weekday of a calendar day: "Di", "Tue", "ث". */
export function formatWeekday(locale: string, day: Day): string {
  return formatterIn(locale, "UTC", { weekday: isArabic(locale) ? "narrow" : "short" }).format(noon(day));
}

/** "2. März", "2 March", "2 مارس". */
export function formatDayMonth(locale: string, day: Day): string {
  return formatterIn(locale, "UTC", { day: "numeric", month: "long" }).format(noon(day));
}

/** "Dienstag, 2. März 2027". */
export function formatLongDay(locale: string, day: Day): string {
  return formatterIn(locale, "UTC", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(noon(day));
}

/** The month of a calendar day: "März 2027". */
export function formatMonth(locale: string, day: Day): string {
  return formatterIn(locale, "UTC", { month: "long", year: "numeric" }).format(noon(day));
}

const minuteFormats = new Map<string, Intl.NumberFormat>();

/** A duration: "90 Min.", "30 min", "45 د". */
export function formatMinutes(locale: string, minutes: number): string {
  let format = minuteFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" });
    minuteFormats.set(locale, format);
  }
  return format.format(minutes);
}

/** An offset from UTC: "UTC+1", "UTC+5:30", "UTC−5" (a true minus sign), "UTC". */
export function formatOffset(minutes: number): string {
  if (minutes === 0) return "UTC";
  const size = Math.abs(minutes);
  const hours = Math.floor(size / 60);
  const rest = size % 60;
  return `UTC${minutes < 0 ? "\u2212" : "+"}${String(hours)}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

/** What Intl answers when it has no name: an offset ("GMT+03:00", "غرينتش+3", "UTC−5"). */
const OFFSET_NAME = /^(GMT|UTC|غرينتش)([+\-\u2212]|$)/;

function nameOf(locale: string, zone: string, at: Date, style: "longGeneric" | "long"): string {
  return formatterIn(locale, zone, { timeZoneName: style }).formatToParts(at).find((part) => part.type === "timeZoneName")?.value ?? "";
}

/**
 * The zone's long name in a language at an instant ("Mitteleuropäische Zeit", "توقيت الخليج"): the generic name, else
 * the long one (UTC: "Koordinierte Weltzeit"), else the city of its id.
 */
export function zoneLongName(locale: string, zone: string, at: Date): string {
  for (const style of ["longGeneric", "long"] as const) {
    const name = nameOf(locale, zone, at, style);
    if (name && !OFFSET_NAME.test(name)) return name;
  }
  return (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");
}

/** "Mitteleuropäische Zeit (UTC+1)", "توقيت الخليج (UTC+4)": the zone line's name of a zone at an instant. */
export function zoneLabel(locale: string, zone: string, at: Date): string {
  return `${zoneLongName(locale, zone, at)} (${formatOffset(offsetMinutes(zone, at))})`;
}
