import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { COUNTRY_CODES, isCountryCode } from "./countries";
import { ageBand, compact, compactParts, countryName, figureRuns, fmtLocale, kitDate, languageList, languageName, percent, price, type KitLocale } from "./format";
import { isLanguageCode, LANGUAGE_CODES } from "./languages";

const THOUSANDS: Record<KitLocale, string> = { en: en.mediaKit.units.thousands, de: de.mediaKit.units.thousands, ar: ar.mediaKit.units.thousands };
const NBSP = " ";
/** The marks ICU writes around Arabic percentages and currencies: compared without them. */
const marks = /[‎‏]/g;

const figure = (value: number, locale: KitLocale) => compact(value, locale, THOUSANDS[locale]);

describe("fmtLocale", () => {
  it("writes Arabic with Latin digits and leaves German and English as they are", () => {
    expect(fmtLocale("ar")).toBe("ar-u-nu-latn");
    expect(fmtLocale("de")).toBe("de");
    expect(fmtLocale("en")).toBe("en");
  });
});

describe("compactParts", () => {
  const VALUES = [999, 8_311, 10_000, 83_117, 68_000, 102_700, 678_000, 999_950, 2_500_000, 1.2e9] as const;

  it("writes every figure of the spec in English", () => {
    expect(VALUES.map((value) => figure(value, "en"))).toEqual(["999", "8,311", "10K", "83.1K", "68K", "102.7K", "678K", "1M", "2.5M", "1.2B"]);
  });

  it("writes thousands as Tsd. in German, and millions from the rounded thousand on", () => {
    expect(VALUES.map((value) => figure(value, "de"))).toEqual([
      "999",
      "8.311",
      `10${NBSP}Tsd.`,
      `83,1${NBSP}Tsd.`,
      `68${NBSP}Tsd.`,
      `102,7${NBSP}Tsd.`,
      `678${NBSP}Tsd.`,
      // 999,950 rounds to 1,000.0 thousand: never "1.000 Tsd.".
      `1${NBSP}Mio.`,
      `2,5${NBSP}Mio.`,
      `1,2${NBSP}Mrd.`,
    ]);
    expect(figure(999_949, "de")).toBe(`999,9${NBSP}Tsd.`);
    expect(figure(999_999, "de")).toBe(`1${NBSP}Mio.`);
    expect(figure(9_999, "de")).toBe("9.999");
  });

  it("writes Arabic's compact units with Latin digits", () => {
    expect(VALUES.map((value) => figure(value, "ar"))).toEqual([
      "999",
      "8,311",
      `10${NBSP}ألف`,
      `83.1${NBSP}ألف`,
      `68${NBSP}ألف`,
      `102.7${NBSP}ألف`,
      `678${NBSP}ألف`,
      `1${NBSP}مليون`,
      `2.5${NBSP}مليون`,
      `1.2${NBSP}مليار`,
    ]);
    for (const value of VALUES) expect(figure(value, "ar")).not.toMatch(/[٠-٩۰-۹٫٬]/);
  });

  it("shows an exact number below 10,000 in every language", () => {
    for (const locale of ["en", "de", "ar"] as const) expect(compactParts(9_999, locale, THOUSANDS[locale]).some((part) => part.type === "compact")).toBe(false);
  });

  it("reads only German's word for thousands", () => {
    expect(compact(83_117, "en", "Tsd.")).toBe("83.1K");
    expect(compact(83_117, "de", "x")).toBe(`83,1${NBSP}x`);
  });
});

describe("figureRuns", () => {
  it("joins the digits into one number and keeps the unit apart", () => {
    expect(figureRuns(compactParts(83_117, "ar", THOUSANDS.ar))).toEqual([
      { kind: "number", text: "83.1" },
      { kind: "literal", text: NBSP },
      { kind: "unit", text: "ألف" },
    ]);
    expect(figureRuns(compactParts(83_117, "en", THOUSANDS.en))).toEqual([
      { kind: "number", text: "83.1" },
      { kind: "unit", text: "K" },
    ]);
    expect(figureRuns(compactParts(83_117, "de", THOUSANDS.de))).toEqual([
      { kind: "number", text: "83,1" },
      { kind: "literal", text: NBSP },
      { kind: "unit", text: "Tsd." },
    ]);
    expect(figureRuns(compactParts(8_311, "de", THOUSANDS.de))).toEqual([{ kind: "number", text: "8.311" }]);
  });
});

describe("percent, price, dates and names", () => {
  it("writes a share as a percentage, one decimal at most", () => {
    expect(percent(42, "en")).toBe("42%");
    expect(percent(42, "de")).toBe(`42${NBSP}%`);
    expect(percent(42, "ar").replace(marks, "")).toBe("42%");
    expect(percent(4.85, "en")).toBe("4.9%");
    expect(percent(38.5, "de")).toBe(`38,5${NBSP}%`);
    expect(percent(38.5, "ar")).not.toMatch(/[٠-٩٪]/);
  });

  it("writes a whole price in its currency, never with cents", () => {
    expect(price(1200, "EUR", "en")).toBe("€1,200");
    expect(price(1200, "EUR", "de")).toBe(`1.200${NBSP}€`);
    expect(price(1200, "USD", "ar").replace(marks, "")).toBe(`1,200${NBSP}US$`);
    expect(price(2400, "CHF", "de")).toMatch(/^2.400\sCHF$/);
    expect(price(800, "GBP", "en")).toBe("£800");
  });

  it("writes a day long or as month and year, in Berlin, English with the day first", () => {
    expect(kitDate("2026-11-29", "en", "long")).toBe("29 November 2026");
    expect(kitDate("2026-11-29", "de", "long")).toBe("29. November 2026");
    expect(kitDate("2026-11-29", "ar", "long")).toBe("29 نوفمبر 2026");
    expect(kitDate("2026-11-29", "en", "monthYear")).toBe("November 2026");
    expect(kitDate("2026-11-29", "de", "monthYear")).toBe("November 2026");
    expect(kitDate("2026-11-29", "ar", "monthYear")).toBe("نوفمبر 2026");
    // A page's last change (a timestamp): late on the 30th in UTC is already 1 December in Berlin.
    expect(kitDate("2026-11-30T23:30:00Z", "en", "long")).toBe("1 December 2026");
    expect(kitDate("not a day", "en", "long")).toBeNull();
  });

  it("names countries and languages in the page's language", () => {
    expect(countryName("BE", "en")).toBe("Belgium");
    expect(countryName("BE", "de")).toBe("Belgien");
    expect(countryName("BE", "ar")).toBe("بلجيكا");
    expect(languageName("nl", "en")).toBe("Dutch");
    expect(languageName("nl", "de")).toBe("Niederländisch");
    expect(languageName("nl", "ar")).toBe("الهولندية");
    expect(languageList(["nl", "en", "fr"], "en")).toBe("Dutch, English, and French");
    expect(languageList(["nl", "en", "fr"], "de")).toBe("Niederländisch, Englisch und Französisch");
    // A code Intl cannot read is shown as it was stored.
    expect(countryName("1X", "en")).toBe("1X");
  });

  it("prints an age band with an en dash", () => {
    expect(ageBand("18-24")).toBe("18–24");
    expect(ageBand("55+")).toBe("55+");
  });
});

describe("the editor's lists", () => {
  it("hold every ISO 3166-1 country and ISO 639-1 language once, in code order", () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(LANGUAGE_CODES).toHaveLength(183);
    expect([...COUNTRY_CODES].sort()).toEqual([...COUNTRY_CODES]);
    expect([...LANGUAGE_CODES].sort()).toEqual([...LANGUAGE_CODES]);
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    expect(new Set(LANGUAGE_CODES).size).toBe(LANGUAGE_CODES.length);
    expect(COUNTRY_CODES.every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
    expect(LANGUAGE_CODES.every((code) => /^[a-z]{2}$/.test(code))).toBe(true);
    expect(isCountryCode("BE")).toBe(true);
    expect(isCountryCode("XX")).toBe(false);
    expect(isLanguageCode("nl")).toBe(true);
    expect(isLanguageCode("xx")).toBe(false);
  });

  it("name every code in all three languages", () => {
    for (const locale of ["en", "de", "ar"] as const) {
      expect(COUNTRY_CODES.filter((code) => countryName(code, locale) === code), locale).toEqual([]);
      expect(LANGUAGE_CODES.filter((code) => languageName(code, locale) === code), locale).toEqual([]);
    }
  });
});
