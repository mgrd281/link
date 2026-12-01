import type { Profile } from "@linkyo/blocks";

/**
 * How a media kit writes its numbers, prices, percentages, dates and names (ADR 0095), in the page's
 * language. Arabic keeps Latin digits (`ar-u-nu-latn`): a brand copies a figure as it reads it. Every
 * figure is the creator's own; these functions only write it, they never round it into a claim: below
 * 10,000 a number is shown exactly ("8,311" reads as more credible than "8.3K").
 */

export type KitLocale = Profile["locale"];

/** The locale Intl formats a kit's numbers in: Arabic with Latin digits, German and English as they are. */
export const fmtLocale = (locale: KitLocale): string => (locale === "ar" ? "ar-u-nu-latn" : locale);

/**
 * The locale dates are written in. English days stand before their month ("29 November 2026"), as on
 * the application documents (`laufbahn-documents.tsx`): the kit is a European document, read in Europe.
 */
const dateLocale = (locale: KitLocale): string => (locale === "en" ? "en-GB" : fmtLocale(locale));

const formats = new Map<string, Intl.NumberFormat>();
/** One formatter per locale and options: a kit writes a dozen figures, a golden test thousands. */
function numberFormat(tag: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${tag} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(tag, options);
    formats.set(key, format);
  }
  return format;
}

const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
/** From here on a figure is written short ("83.1K"); below it, exactly. */
const COMPACT_FROM = 10_000;
/** The space Intl writes between a figure and its unit ("2,5 Mio."), kept for "Tsd." too: they never part. */
const NBSP = " ";

/**
 * A reach figure as parts, shaped like `Intl.NumberFormatPart[]`:
 * - below 10,000, in every language, the exact number grouped ("8,311", "8.311");
 * - from 10,000 in English and Arabic, Intl's compact notation ("83.1K", "2.5M"; "83.1 ألف", "2.5 مليون");
 * - from 10,000 in German, thousands as "Tsd." with one decimal ("83,1 Tsd.", "678 Tsd."), because German's
 *   short compact notation does not shorten thousands; once the rounded value reaches 1,000 Tsd., Intl's
 *   millions ("1 Mio.", "2,5 Mio."), so 999,950 is "1 Mio.", never "1.000 Tsd.".
 *
 * `thousands` is the page's word for the unit (`mediaKit.units.thousands`); only German reads it.
 */
export function compactParts(value: number, locale: KitLocale, thousands: string): Intl.NumberFormatPart[] {
  const tag = fmtLocale(locale);
  if (value < COMPACT_FROM) return numberFormat(tag).formatToParts(value);
  if (locale !== "de") return numberFormat(tag, COMPACT).formatToParts(value);
  // Rounded to a tenth of a thousand first, as Intl rounds (half away from zero), so the switch to
  // millions happens exactly where "1.000 Tsd." would otherwise appear.
  const inThousands = Math.round(value / 100) / 10;
  if (inThousands >= 1000) return numberFormat("de", COMPACT).formatToParts(Math.max(value, 1_000_000));
  return [...numberFormat("de", { maximumFractionDigits: 1 }).formatToParts(inThousands), { type: "literal", value: NBSP }, { type: "compact", value: thousands }];
}

/** `compactParts` as one string ("83.1K", "83,1 Tsd."): the dashboard's hint, a card's figure. */
export const compact = (value: number, locale: KitLocale, thousands: string): string =>
  compactParts(value, locale, thousands)
    .map((part) => part.value)
    .join("");

/** A run of a figure as the kit draws it: the number (never broken), its unit, or what stands between. */
export interface FigureRun {
  kind: "number" | "unit" | "literal";
  text: string;
}

const NUMBER_PARTS: ReadonlySet<string> = new Set(["integer", "group", "decimal", "fraction", "minusSign", "plusSign"]);

/**
 * A figure's parts joined into runs: the digits and their separators one number ("83.1"), the compact
 * unit ("K", "Tsd.", "ألف") its own run, anything else (the space before a unit) as it is.
 */
export function figureRuns(parts: readonly Pick<Intl.NumberFormatPart, "type" | "value">[]): FigureRun[] {
  const runs: FigureRun[] = [];
  for (const part of parts) {
    const kind: FigureRun["kind"] = NUMBER_PARTS.has(part.type) ? "number" : part.type === "compact" ? "unit" : "literal";
    const last = runs.at(-1);
    if (last?.kind === kind && kind !== "unit") last.text += part.value;
    else runs.push({ kind, text: part.value });
  }
  return runs;
}

/**
 * A share of 100 as a percentage ("42%", "42 %", "42‎%‎"), one decimal at most. Arabic's carries the
 * left-to-right marks ICU writes; the kit sets it inside `<bdi dir="ltr">`. Written as the unit "percent"
 * rather than `style: "percent"` of `share / 100`: the same text, without the division's binary error (4.85
 * would read 4.8 %).
 */
export const percent = (share: number, locale: KitLocale): string => numberFormat(fmtLocale(locale), { style: "unit", unit: "percent", maximumFractionDigits: 1 }).format(share);

/** A whole price in its currency ("€1,200", "1.200 €"), never with cents: the kit's prices are guide prices. */
export const price = (amount: number, currency: string, locale: KitLocale): string =>
  numberFormat(fmtLocale(locale), { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount);

const DATE_STYLES = {
  long: { day: "numeric", month: "long", year: "numeric" },
  monthYear: { month: "long", year: "numeric" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/**
 * A day as the kit writes it: "29 November 2026" (`long`) or "November 2026" (`monthYear`), in Berlin
 * time. Takes an ISO day ("2026-11-29", read at noon, so it is that day everywhere) or a timestamp (a
 * page's `updatedAt`); null when it is neither.
 */
export function kitDate(value: string, locale: KitLocale, style: keyof typeof DATE_STYLES): string | null {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T12:00:00Z`) : Date.parse(value);
  if (Number.isNaN(time)) return null;
  return new Intl.DateTimeFormat(dateLocale(locale), { timeZone: "Europe/Berlin", ...DATE_STYLES[style] }).format(time);
}

function displayName(code: string, locale: KitLocale, type: "region" | "language"): string {
  try {
    return new Intl.DisplayNames(fmtLocale(locale), { type, fallback: "code" }).of(code) ?? code;
  } catch {
    // A code Intl cannot read at all (the schema allows any two letters): shown as it was stored.
    return code;
  }
}

/** A country's name from its ISO 3166-1 code, in the page's language ("Belgium", "Belgien", "بلجيكا"). */
export const countryName = (code: string, locale: KitLocale): string => displayName(code, locale, "region");

/** A language's name from its ISO 639-1 code, in the page's language ("Dutch", "Niederländisch"). */
export const languageName = (code: string, locale: KitLocale): string => displayName(code, locale, "language");

/** Languages as one phrase of the page's language ("Dutch, English and French"). */
export const languageList = (codes: readonly string[], locale: KitLocale): string =>
  new Intl.ListFormat(fmtLocale(locale), { style: "long", type: "conjunction" }).format(codes.map((code) => languageName(code, locale)));

/** An age band as it is printed: "18–24" with an en dash, "55+" as it is. */
export const ageBand = (band: string): string => band.replace("-", "–");
