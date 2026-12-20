import { filterCommands } from "@linkyo/ui";
import { describe, expect, it } from "vitest";

import { canonicalZone } from "./zones";
import { ZONE_NAMES, zoneCity, zoneCountry, zoneOptions } from "./zone-names";

const winter = new Date("2027-01-15T12:00:00Z");
const ARABIC = /[\u0600-\u06FF]/;

describe("zone names (ADR 0110 §6: Intl has no display names for zones)", () => {
  it("about 80 common zones, each once, each by its IANA primary name", () => {
    expect(ZONE_NAMES.length).toBeGreaterThanOrEqual(75);
    expect(ZONE_NAMES.length).toBeLessThanOrEqual(110);
    const ids = ZONE_NAMES.map((zone) => zone.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(canonicalZone(id), id).toBe(id);
  });

  it("every zone has a city in German, English and Arabic and a country code (none for UTC)", () => {
    for (const zone of ZONE_NAMES) {
      expect(zone.de.trim(), zone.id).not.toBe("");
      expect(zone.en.trim(), zone.id).not.toBe("");
      expect(zone.ar, zone.id).toMatch(ARABIC);
      if (zone.id === "UTC") expect(zone.country).toBeNull();
      else expect(zone.country, zone.id).toMatch(/^[A-Z]{2}$/);
    }
  });

  it("the zones the fixtures and the default need are named", () => {
    for (const id of ["Europe/Berlin", "Europe/Vienna", "Europe/Zurich", "Asia/Dubai", "Africa/Cairo", "America/New_York", "Asia/Kolkata", "America/Sao_Paulo", "America/Nuuk", "Asia/Almaty", "Europe/Kyiv", "Australia/Lord_Howe", "UTC"])
      expect(ZONE_NAMES.some((zone) => zone.id === id), id).toBe(true);
  });

  it("city and country by id; legacy ids find the zone; unknown ids nothing", () => {
    expect(zoneCity("Asia/Dubai", "de")).toBe("Dubai");
    expect(zoneCity("Asia/Dubai", "en")).toBe("Dubai");
    expect(zoneCity("Asia/Dubai", "ar")).toBe("دبي");
    expect(zoneCity("Europe/Kiev", "de")).toBe("Kyjiw");
    expect(zoneCountry("Asia/Dubai")).toBe("AE");
    expect(zoneCountry("Asia/Calcutta")).toBe("IN");
    expect(zoneCountry("Europe/Berlin")).toBe("DE");
    expect(zoneCity("Mars/Olympus_Mons", "de")).toBeNull();
    expect(zoneCountry("America/Boise")).toBeNull();
  });
});

describe("the zone search (the Combobox: filterCommands and normalizeQuery with Arabic folding)", () => {
  const first = (lang: "de" | "en" | "ar", query: string) => filterCommands(zoneOptions(lang, winter), query)[0]?.value;
  const found = (lang: "de" | "en" | "ar", query: string) => filterCommands(zoneOptions(lang, winter), query).map((option) => option.value);

  it("دبي finds Asia/Dubai", () => {
    expect(first("ar", "دبي")).toBe("Asia/Dubai");
  });

  it("Mitteleuropäische Zeit finds Europe/Berlin", () => {
    expect(found("de", "Mitteleuropäische Zeit")).toContain("Europe/Berlin");
    expect(found("de", "mitteleuropaische")).toContain("Europe/Berlin");
  });

  it("by city in any of the three languages, by country, by id", () => {
    expect(first("de", "Wien")).toBe("Europe/Vienna");
    expect(first("de", "Vienna")).toBe("Europe/Vienna");
    expect(first("en", "فيينا")).toBe("Europe/Vienna");
    expect(found("de", "Ägypten")).toContain("Africa/Cairo");
    expect(found("en", "Egypt")).toContain("Africa/Cairo");
    expect(found("ar", "مصر")).toContain("Africa/Cairo");
    expect(first("en", "Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(first("en", "Kiev")).toBe("Europe/Kyiv");
  });

  it("Arabic spellings with and without hamza find the same city", () => {
    expect(first("ar", "اسطنبول")).toBe("Europe/Istanbul");
    expect(first("ar", "إسطنبول")).toBe("Europe/Istanbul");
  });

  it("each option's label is the city in the reader's language and its hint the offset", () => {
    const dubai = zoneOptions("ar", winter).find((option) => option.value === "Asia/Dubai");
    expect(dubai).toMatchObject({ label: "دبي", hint: "UTC+4" });
    const kolkata = zoneOptions("de", winter).find((option) => option.value === "Asia/Kolkata");
    expect(kolkata).toMatchObject({ label: "Kolkata", hint: "UTC+5:30" });
  });
});
