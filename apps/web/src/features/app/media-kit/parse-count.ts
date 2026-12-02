import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";

import { yearOf } from "../year";

/*
 * A follower count as people type it (ADR 0095): "83117", "83,117", "83.117", "83 117", "83'117", "83.1K",
 * "2,5M", in Arabic-Indic digits too ("٨٣٬١١٧", "٨٣٫١K"). Never guessed: "83.1" could be 83.1 thousand or a
 * mistyped 831, and "1.500 Tsd." 1.5 million or 1,500 thousand, so they are refused, and the form asks again in
 * words.
 */

/** Arabic-Indic (U+0660…) and Persian (U+06F0…) digits as Latin ones; the Arabic decimal and thousands signs as such. */
export function latin(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, ".")
    .replace(/\u066c/g, ",");
}

/**
 * The words that multiply: K and M as everyone writes them, and the kit's own units in German and Arabic, so a
 * number typed the way the kit shows it ("83,1 Tsd.", "2,5 Mio.", "83.1 ألف") reads back as the same number.
 */
const UNITS: readonly (readonly [RegExp, number])[] = [
  [/^(.*?)\s*(?:k|tsd\.?|ألف)$/iu, 1_000],
  [/^(.*?)\s*(?:m|mio\.?|مليون)$/iu, 1_000_000],
];

/** Separators between groups of three digits: spaces (plain, no-break, narrow), dots, commas, apostrophes. */
const GROUPED = /^\d{1,3}(?:([\s\u00a0\u202f.,'\u2019])\d{3})?(?:\1\d{3})*$/u;

/**
 * The whole number a count field holds, or null. With a unit (K, M, Tsd., Mio., ألف, مليون) one "." or "," followed
 * by one or two digits is a decimal sign ("83.1K" is 83,100, "2,5M" 2,500,000, "1.25M" 1,250,000); three digits could
 * be a group of thousands ("1.500 Tsd.", "1,200K": 1.5 or 1.2 million, or 1,500 and 1,200), so they are refused.
 * Without a unit, separators may only stand between groups of exactly three digits, and all of the same kind
 * ("83.117" is 83,117; "83.1" and "8,31" are refused). Anything else, and anything above `MEDIA_KIT_LIMITS.count`,
 * is null.
 */
export function parseCount(text: string): number | null {
  const typed = latin(text).trim();
  if (typed === "") return null;
  for (const [pattern, factor] of UNITS) {
    const match = pattern.exec(typed);
    if (!match) continue;
    const number = (match[1] ?? "").trim();
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(number)) return null;
    return within(Math.round(Number(number.replace(",", ".")) * factor));
  }
  if (/^\d+$/.test(typed)) return within(Number(typed));
  if (!GROUPED.test(typed)) return null;
  return within(Number(typed.replace(/\D/g, "")));
}

const within = (value: number): number | null => (Number.isSafeInteger(value) && value >= 0 && value <= MEDIA_KIT_LIMITS.count ? value : null);

/** Currency words and signs a price may be typed with: the amount is what counts, the kit's currency is chosen apart. */
const CURRENCY = /[€$£]|\b(?:eur|usd|gbp|chf)\b|fr\./giu;

/**
 * A service's price in whole units as people type it: "1200", "1.200", "1 200", "€1,200", "1,2K", Arabic digits
 * too (`parseCount`'s rules, so "1.2" is refused), at most `MEDIA_KIT_LIMITS.amount`. Null when it is none.
 */
export function parseAmount(text: string): number | null {
  const value = parseCount(text.replace(CURRENCY, ""));
  return value !== null && value <= MEDIA_KIT_LIMITS.amount ? value : null;
}

/**
 * An audience share in percent as people type it: "42", "42.5", "42,5 %", "٤٢٫٥٪", from 0 to 100, kept in tenths
 * (the platforms' own statistics show one decimal at most). Null when it is none.
 */
export function parseShare(text: string): number | null {
  // The sign after the number (and the direction marks Intl writes around it in Arabic) is not part of it.
  const typed = latin(text)
    .replace(/[‎‏]/gu, "")
    .trim()
    .replace(/\s*[%٪]$/u, "")
    .replace(",", ".");
  if (!/^\d{1,3}(?:\.\d+)?$/.test(typed)) return null;
  const value = Math.round(Number(typed) * 10) / 10;
  return value <= 100 ? value : null;
}

/** The years a collaboration may name: the schema's (`year`, 1950 to 2100). */
const YEAR_MIN = 1950;
const YEAR_MAX = 2100;

/** A year as people type it ("2025", "٢٠٢٥"): four digits from 1950 to 2100. Null when it is none. */
export function parseYear(text: string): number | null {
  const typed = latin(text).trim();
  if (!/^\d{4}$/.test(typed)) return null;
  const value = yearOf(typed);
  return value !== undefined && value >= YEAR_MIN && value <= YEAR_MAX ? value : null;
}
