import { describe, expect, it } from "vitest";

import { offsetMinutes } from "@/lib/time/zoned";

import zonesFixture from "./__fixtures__/zones.json";
import { canonicalZone, sameClock, ZONE_ALIASES } from "./zones";

describe("canonical zone names (ADR 0110 §6: stored names are the IANA primary ones)", () => {
  it.each([
    ["Europe/Kiev", "Europe/Kyiv"],
    ["Europe/Kyiv", "Europe/Kyiv"],
    ["Asia/Calcutta", "Asia/Kolkata"],
    ["Asia/Kolkata", "Asia/Kolkata"],
    ["America/Godthab", "America/Nuuk"],
    ["America/Nuuk", "America/Nuuk"],
    ["Pacific/Enderbury", "Pacific/Kanton"],
    ["Pacific/Kanton", "Pacific/Kanton"],
    ["Asia/Saigon", "Asia/Ho_Chi_Minh"],
    ["Asia/Katmandu", "Asia/Kathmandu"],
    ["Asia/Rangoon", "Asia/Yangon"],
    ["America/Buenos_Aires", "America/Argentina/Buenos_Aires"],
    ["Atlantic/Faeroe", "Atlantic/Faroe"],
    ["europe/berlin", "Europe/Berlin"],
    [" Europe/Berlin ", "Europe/Berlin"],
    ["Etc/UTC", "UTC"],
    ["UTC", "UTC"],
  ])("%s → %s", (name, canonical) => {
    expect(canonicalZone(name)).toBe(canonical);
  });

  it("anything that is not a zone becomes null, so an invalid visitor zone is stored as null (EG15)", () => {
    for (const name of ["Mars/Olympus_Mons", "+01:00", "-0500", "", "   ", "Europe/Berlin\u0000", "a".repeat(65), null, undefined, 42, {}, ["Europe/Berlin"]])
      expect(canonicalZone(name), JSON.stringify(name)).toBeNull();
  });

  it("every alias names a zone this platform knows and maps onto itself once canonical", () => {
    for (const [legacy, primary] of Object.entries(ZONE_ALIASES)) {
      expect(canonicalZone(legacy), legacy).toBe(primary);
      expect(canonicalZone(primary), primary).toBe(primary);
    }
  });

  it("the fixture's aliases are in the table", () => {
    for (const [legacy, primary] of zonesFixture.aliases) expect(ZONE_ALIASES[legacy ?? ""], legacy).toBe(primary);
  });
});

describe("Node's offsets against the fixture (the same rows pgTAP checks in SQL)", () => {
  it.each(zonesFixture.offsets.map((row) => [row.zone, row.at, row.offset] as const))("%s at %s: %i minutes", (zone, at, offset) => {
    expect(offsetMinutes(zone, new Date(at))).toBe(offset);
  });
});

describe("comparisons use offsets, never names", () => {
  const winter = new Date("2027-01-15T12:00:00Z");
  const summer = new Date("2027-07-15T12:00:00Z");
  it("Berlin and Paris show the same clock; Berlin and London do not", () => {
    expect(sameClock("Europe/Berlin", "Europe/Paris", [winter, summer])).toBe(true);
    expect(sameClock("Europe/Berlin", "Europe/London", [winter])).toBe(false);
  });
  it("Kyiv under both names is one clock", () => {
    expect(sameClock("Europe/Kiev", "Europe/Kyiv", [winter, summer])).toBe(true);
  });
  it("Dubai and Muscat agree; São Paulo (−3) and New York (−4 in summer) do not", () => {
    expect(sameClock("Asia/Dubai", "Asia/Muscat", [winter, summer])).toBe(true);
    expect(sameClock("America/Sao_Paulo", "America/New_York", [summer])).toBe(false);
  });
  it("an unknown zone never shows the same clock", () => {
    expect(sameClock("Europe/Berlin", "Mars/Olympus_Mons", [winter])).toBe(false);
  });
});
