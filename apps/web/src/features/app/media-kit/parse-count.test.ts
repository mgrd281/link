import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { parseAmount, parseCount, parseShare, parseYear } from "./parse-count";

describe("parseCount (ADR 0095)", () => {
  it("reads a count written with any group separator", () => {
    for (const typed of ["83117", "83,117", "83.117", "83 117", "83'117", "83\u00a0117", "83\u202f117", "83’117", " 83117 "]) expect(parseCount(typed), typed).toBe(83117);
    expect(parseCount("2.500.000")).toBe(2_500_000);
    expect(parseCount("2,500,000")).toBe(2_500_000);
    expect(parseCount("0")).toBe(0);
    expect(parseCount("999")).toBe(999);
  });

  it("reads K and M with one decimal sign, either way round", () => {
    expect(parseCount("83.1K")).toBe(83_100);
    expect(parseCount("83,1k")).toBe(83_100);
    expect(parseCount("83.1 K")).toBe(83_100);
    expect(parseCount("678K")).toBe(678_000);
    expect(parseCount("2,5M")).toBe(2_500_000);
    expect(parseCount("2.5m")).toBe(2_500_000);
    expect(parseCount("1M")).toBe(1_000_000);
    expect(parseCount("1.25M")).toBe(1_250_000);
  });

  it("reads a figure typed the way the kit writes it in German and Arabic", () => {
    expect(parseCount("83,1 Tsd.")).toBe(83_100);
    expect(parseCount("678 Tsd")).toBe(678_000);
    expect(parseCount("2,5 Mio.")).toBe(2_500_000);
    expect(parseCount("83.1 ألف")).toBe(83_100);
    expect(parseCount("2.5 مليون")).toBe(2_500_000);
  });

  it("never guesses: a decimal without a unit, or a group that is not three digits, is refused", () => {
    expect(parseCount("83.1")).toBeNull();
    expect(parseCount("8,31")).toBeNull();
    expect(parseCount("83.11")).toBeNull();
    expect(parseCount("1,234.567")).toBeNull();
    expect(parseCount("1.234,5")).toBeNull();
    expect(parseCount("83..117")).toBeNull();
    // With a unit, a fraction of three digits could be a group of thousands ("1.500 Tsd." is 1.5 million in German).
    for (const typed of ["1.500 Tsd.", "1,200K", "1.234K", "1.234M", "١٬٥٠٠ ألف"]) expect(parseCount(typed), typed).toBeNull();
    expect(parseAmount("1.500K")).toBeNull();
  });

  it("reads Arabic-Indic digits and the Arabic separators", () => {
    expect(parseCount("٨٣٬١١٧")).toBe(83_117);
    expect(parseCount("٨٣١١٧")).toBe(83_117);
    expect(parseCount("٨٣٫١K")).toBe(83_100);
    expect(parseCount("۸۳۱۱۷")).toBe(83_117);
    expect(parseCount("٨٣٫١")).toBeNull();
  });

  it("refuses anything else, and anything above the cap", () => {
    for (const typed of ["", "   ", "abc", "-5", "83K followers", "1e6", "K", "12KM", "1.5.5K", "١٢x"]) expect(parseCount(typed), typed).toBeNull();
    expect(parseCount(String(MEDIA_KIT_LIMITS.count))).toBe(MEDIA_KIT_LIMITS.count);
    expect(parseCount(String(MEDIA_KIT_LIMITS.count + 1))).toBeNull();
    expect(parseCount("10001M")).toBeNull();
  });
});

describe("parseAmount, parseShare and parseYear (ADR 0095, P7)", () => {
  it("reads a service's price in whole units, with or without its currency, never a guessed decimal", () => {
    for (const typed of ["1200", "1.200", "1,200", "1 200", "€1,200", "1.200 €", "CHF 1'200", "1,2K", "١٢٠٠", "USD 1200"]) expect(parseAmount(typed), typed).toBe(1200);
    expect(parseAmount("0")).toBe(0);
    expect(parseAmount(String(MEDIA_KIT_LIMITS.amount))).toBe(MEDIA_KIT_LIMITS.amount);
    for (const typed of ["", "1.2", "1200.50", "12,5", "free", String(MEDIA_KIT_LIMITS.amount + 1), "2M"]) expect(parseAmount(typed), typed).toBeNull();
  });

  it("reads a share in percent as the platforms show it, kept in tenths, from 0 to 100", () => {
    expect(parseShare("42")).toBe(42);
    expect(parseShare("42.5")).toBe(42.5);
    expect(parseShare("42,5 %")).toBe(42.5);
    expect(parseShare("٤٢٫٥٪")).toBe(42.5);
    expect(parseShare("‎42%‎")).toBe(42);
    expect(parseShare("33.33")).toBe(33.3);
    expect(parseShare("0")).toBe(0);
    expect(parseShare("100")).toBe(100);
    for (const typed of ["", "100.1", "101", "-3", "4 2", "half", "42%%", "1e2"]) expect(parseShare(typed), typed).toBeNull();
  });

  it("reads a year of four digits from 1950 to 2100, Arabic digits too", () => {
    expect(parseYear("2025")).toBe(2025);
    expect(parseYear(" ٢٠٢٦ ")).toBe(2026);
    expect(parseYear("1950")).toBe(1950);
    expect(parseYear("2100")).toBe(2100);
    for (const typed of ["", "25", "1949", "2101", "2025.5", "20x5", "two thousand"]) expect(parseYear(typed), typed).toBeNull();
  });
});
