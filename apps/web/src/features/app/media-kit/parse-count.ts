import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";

/*
 * A follower count as people type it (ADR 0095): "83117", "83,117", "83.117", "83 117", "83'117", "83.1K",
 * "2,5M", in Arabic-Indic digits too ("٨٣٬١١٧", "٨٣٫١K"). Never guessed: "83.1" could be 83.1 thousand or a
 * mistyped 831, so it is refused, and the form asks again in words.
 */

/** Arabic-Indic (U+0660…) and Persian (U+06F0…) digits as Latin ones; the Arabic decimal and thousands signs as such. */
function latin(text: string): string {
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
 * The whole number a count field holds, or null. With a unit (K, M, Tsd., Mio., ألف, مليون) one "." or "," is a
 * decimal sign ("83.1K" is 83,100, "2,5M" 2,500,000). Without one, separators may only stand between groups of
 * exactly three digits, and all of the same kind ("83.117" is 83,117; "83.1" and "8,31" are refused). Anything
 * else, and anything above `MEDIA_KIT_LIMITS.count`, is null.
 */
export function parseCount(text: string): number | null {
  const typed = latin(text).trim();
  if (typed === "") return null;
  for (const [pattern, factor] of UNITS) {
    const match = pattern.exec(typed);
    if (!match) continue;
    const number = (match[1] ?? "").trim();
    if (!/^\d+(?:[.,]\d+)?$/.test(number)) return null;
    return within(Math.round(Number(number.replace(",", ".")) * factor));
  }
  if (/^\d+$/.test(typed)) return within(Number(typed));
  if (!GROUPED.test(typed)) return null;
  return within(Number(typed.replace(/\D/g, "")));
}

const within = (value: number): number | null => (Number.isSafeInteger(value) && value >= 0 && value <= MEDIA_KIT_LIMITS.count ? value : null);
