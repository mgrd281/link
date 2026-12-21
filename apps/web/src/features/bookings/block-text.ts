import type { BookingRow, HoursGroup, PlaceKind } from "@linkyo/blocks/booking";

import { formatterIn } from "@/lib/time/zoned";

import { bookingLocale, type BookingLang } from "./format";

/**
 * The words of the booking block (ADR 0110 §7), shared by every template's renderer: a row's duration chip, its line
 * of durations ("60 oder 90 Min."), its price and places ("ab 69 € · Studio oder Hausbesuch") and the weekly hours
 * ("Mo–Fr" "9–13 und 14–20"). Gregorian, Latin digits and 24-hour times in every language (the pinned locale of
 * ./format.ts); nothing here reads the clock, so cached HTML never holds anything live.
 */

/** The block's own messages (`booking.block`), as a translator reads them. */
export type BlockWords = (key: "free" | "onRequest" | `places.${PlaceKind}` | "from", values?: { price: string }) => string;

export const blockLang = (locale: string): BookingLang => (locale === "ar" || locale === "en" ? locale : "de");

const unitFormats = new Map<string, Intl.NumberFormat>();
function minuteParts(lang: BookingLang, minutes: number): Intl.NumberFormatPart[] {
  const locale = bookingLocale(lang);
  let format = unitFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" });
    unitFormats.set(locale, format);
  }
  return format.formatToParts(minutes);
}

/** The chip: the shortest duration's number and the unit's short word ("60", "Min."). */
export function durationChip(lang: BookingLang, minutes: number): { value: string; unit: string } {
  const parts = minuteParts(lang, minutes);
  return {
    value: parts.filter((part) => part.type === "integer" || part.type === "group").map((part) => part.value).join(""),
    unit: parts.find((part) => part.type === "unit")?.value ?? "",
  };
}

/** Every duration on one line, the unit once: "30 Min.", "60 oder 90 Min.", "60 or 90 min", "60 أو 90 د". */
export function durationsLine(lang: BookingLang, minutes: readonly number[]): string {
  const last = minutes.at(-1);
  if (last === undefined) return "";
  const numbers = new Intl.ListFormat(lang, { type: "disjunction" }).format(minutes.map((value) => durationChip(lang, value).value));
  return minuteParts(lang, last)
    .map((part) => (part.type === "integer" ? numbers : part.type === "group" ? "" : part.value))
    .join("");
}

/** A price in whole units when it has no cents: "69 €", "69,50 €", "€69". */
export function priceText(lang: BookingLang, cents: number, currency: string): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(bookingLocale(lang), { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(cents / 100);
}

/** The row's price words: "ab 69 €", "69 €", "kostenlos", "Preis auf Anfrage". */
export function rowPriceText(lang: BookingLang, row: BookingRow, words: BlockWords): string {
  switch (row.price.kind) {
    case "free":
      return words("free");
    case "request":
      return words("onRequest");
    case "amount": {
      const price = priceText(lang, row.price.cents, row.price.currency);
      return row.price.from ? words("from", { price }) : price;
    }
  }
}

/** The kinds of place a row is offered at: "Studio oder Hausbesuch". */
export function placesText(lang: BookingLang, places: readonly PlaceKind[], words: BlockWords): string {
  return new Intl.ListFormat(lang, { type: "disjunction" }).format(places.map((kind) => words(`places.${kind}`)));
}

/** 1 January 2024 was a Monday: weekday n (1 Monday … 7 Sunday) is that day plus n − 1. */
const weekdayDate = (weekday: number): Date => new Date(Date.UTC(2024, 0, weekday, 12));

/** A group's days: "Mo–Fr", "Sa", "Mon–Fri", "الاثنين–الجمعة" (Arabic spells the days out: one letter reads as none). */
export function daysText(lang: BookingLang, group: Pick<HoursGroup, "from" | "to">): string {
  const format = formatterIn(bookingLocale(lang), "UTC", { weekday: lang === "ar" ? "long" : "short" });
  const name = (weekday: number) => format.format(weekdayDate(weekday));
  return group.from === group.to ? name(group.from) : `${name(group.from)}–${name(group.to)}`;
}

/** A clock time from minutes after midnight, short: "9", "9:30", "20", "24". */
const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? String(hours) : `${String(hours)}:${String(rest).padStart(2, "0")}`;
};

/** A range of a day: "9–13", "9:30–18". */
export const rangeText = ([start, end]: readonly [number, number]): string => `${clock(start)}–${clock(end)}`;

/** The parts of "9–13 und 14–20" in a language: each range (`index`) and the words between them. */
export function rangesParts(lang: BookingLang, count: number): ({ kind: "range"; index: number } | { kind: "text"; value: string })[] {
  const marks = Array.from({ length: count }, (_, index) => `\u0000${String(index)}\u0000`);
  return new Intl.ListFormat(lang, { type: "conjunction" }).formatToParts(marks).map((part) =>
    part.type === "element" ? { kind: "range" as const, index: Number(part.value.replaceAll("\u0000", "")) } : { kind: "text" as const, value: part.value },
  );
}
