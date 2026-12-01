import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { parseCount } from "./parse-count";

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
