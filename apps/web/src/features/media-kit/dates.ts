import type { Profile } from "@linkyo/blocks";

/*
 * How a media kit names its locale and writes its days (ADR 0095), apart from the figures (./format): the
 * dashboard's Home dates its reminder with `kitDate` on its first load, which should not carry the rest.
 */

/** The locale Intl formats a kit's numbers in: Arabic with Latin digits, German and English as they are. */
export const fmtLocale = (locale: Profile["locale"]): string => (locale === "ar" ? "ar-u-nu-latn" : locale);

/**
 * The locale dates are written in. English days stand before their month ("29 November 2026"), as on
 * the application documents (`laufbahn-documents.tsx`): the kit is a European document, read in Europe.
 */
const dateLocale = (locale: Profile["locale"]): string => (locale === "en" ? "en-GB" : fmtLocale(locale));

const DATE_STYLES = {
  long: { day: "numeric", month: "long", year: "numeric" },
  monthYear: { month: "long", year: "numeric" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/**
 * A day as the kit writes it: "29 November 2026" (`long`) or "November 2026" (`monthYear`), in Berlin
 * time. Takes an ISO day ("2026-11-29", read at noon, so it is that day everywhere) or a timestamp (a
 * page's `updatedAt`); null when it is neither.
 */
export function kitDate(value: string, locale: Profile["locale"], style: keyof typeof DATE_STYLES): string | null {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T12:00:00Z`) : Date.parse(value);
  if (Number.isNaN(time)) return null;
  return new Intl.DateTimeFormat(dateLocale(locale), { timeZone: "Europe/Berlin", ...DATE_STYLES[style] }).format(time);
}
