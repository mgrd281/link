import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { easterSunday, HOLIDAY_REGIONS, holidayClosed, holidaysBetween, isHolidayRegion, type Holiday } from "./holidays";

const FIXTURE = path.resolve(import.meta.dirname, "__fixtures__/holidays.json");

interface HolidayFixture {
  from: string;
  to: string;
  regions: Record<string, [day: string, name: string, partial: boolean][]>;
}

const rows = (list: readonly Holiday[]) => list.map((holiday) => `${holiday.day} ${holiday.name}${holiday.partial ? " (partial)" : ""}`);

describe("Easter Sunday (the anonymous Gregorian computus)", () => {
  it.each([
    [2000, "2000-04-23"],
    [2019, "2019-04-21"],
    [2026, "2026-04-05"],
    [2027, "2027-03-28"],
    [2028, "2028-04-16"],
    [2030, "2030-04-21"],
    [2035, "2035-03-25"],
    [2038, "2038-04-25"],
    [2285, "2285-03-22"],
  ])("%i: %s", (year, day) => {
    expect(easterSunday(year)).toBe(day);
  });
});

describe("German public holidays, computed for any year (ADR 0110 §6)", () => {
  it("Berlin 2027: the ten statewide holidays, the same list pgTAP checks in SQL", () => {
    expect(rows(holidaysBetween("DE-BE", "2027-01-01", "2027-12-31"))).toEqual([
      "2027-01-01 neujahr",
      "2027-03-08 frauentag",
      "2027-03-26 karfreitag",
      "2027-03-29 ostermontag",
      "2027-05-01 tag_der_arbeit",
      "2027-05-06 christi_himmelfahrt",
      "2027-05-17 pfingstmontag",
      "2027-10-03 tag_der_deutschen_einheit",
      "2027-12-25 erster_weihnachtstag",
      "2027-12-26 zweiter_weihnachtstag",
    ]);
  });

  it("Bavaria marks the Augsburg peace festival and the Assumption as partial (open unless the creator closes them)", () => {
    const bavaria = holidaysBetween("DE-BY", "2027-01-01", "2027-12-31");
    expect(rows(bavaria.filter((holiday) => holiday.partial))).toEqual([
      "2027-08-08 augsburger_friedensfest (partial)",
      "2027-08-15 mariae_himmelfahrt (partial)",
    ]);
    expect(rows(bavaria.filter((holiday) => !holiday.partial))).toEqual([
      "2027-01-01 neujahr",
      "2027-01-06 heilige_drei_koenige",
      "2027-03-26 karfreitag",
      "2027-03-29 ostermontag",
      "2027-05-01 tag_der_arbeit",
      "2027-05-06 christi_himmelfahrt",
      "2027-05-17 pfingstmontag",
      "2027-05-27 fronleichnam",
      "2027-10-03 tag_der_deutschen_einheit",
      "2027-11-01 allerheiligen",
      "2027-12-25 erster_weihnachtstag",
      "2027-12-26 zweiter_weihnachtstag",
    ]);
  });

  it("Saxony: Buß- und Bettag is the Wednesday before 23 November; Fronleichnam only in parts", () => {
    const saxony = holidaysBetween("DE-SN", "2026-01-01", "2028-12-31");
    expect(rows(saxony.filter((holiday) => holiday.name === "buss_und_bettag"))).toEqual([
      "2026-11-18 buss_und_bettag",
      "2027-11-17 buss_und_bettag",
      "2028-11-22 buss_und_bettag",
    ]);
    expect(rows(saxony.filter((holiday) => holiday.name === "fronleichnam"))).toEqual([
      "2026-06-04 fronleichnam (partial)",
      "2027-05-27 fronleichnam (partial)",
      "2028-06-15 fronleichnam (partial)",
    ]);
  });

  it("Brandenburg keeps Easter and Whit Sunday; Thuringia the children's day; Mecklenburg the women's day since 2023", () => {
    expect(rows(holidaysBetween("DE-BB", "2027-03-28", "2027-03-28"))).toEqual(["2027-03-28 ostersonntag"]);
    expect(rows(holidaysBetween("DE-BB", "2027-05-16", "2027-05-16"))).toEqual(["2027-05-16 pfingstsonntag"]);
    expect(rows(holidaysBetween("DE-TH", "2027-09-20", "2027-09-20"))).toEqual(["2027-09-20 weltkindertag"]);
    expect(rows(holidaysBetween("DE-MV", "2022-03-08", "2022-03-08"))).toEqual([]);
    expect(rows(holidaysBetween("DE-MV", "2023-03-08", "2023-03-08"))).toEqual(["2023-03-08 frauentag"]);
  });

  it("the Reformation Day: always in the east, in the north since 2018, everywhere in 2017 only", () => {
    expect(rows(holidaysBetween("DE-HH", "2017-10-31", "2017-10-31"))).toEqual([]);
    expect(rows(holidaysBetween("DE-HH", "2018-10-31", "2018-10-31"))).toEqual(["2018-10-31 reformationstag"]);
    expect(rows(holidaysBetween("DE-BY", "2017-10-31", "2017-10-31"))).toEqual(["2017-10-31 reformationstag"]);
    expect(rows(holidaysBetween("DE-BY", "2027-10-31", "2027-10-31"))).toEqual([]);
    expect(rows(holidaysBetween("DE-SN", "2027-10-31", "2027-10-31"))).toEqual(["2027-10-31 reformationstag"]);
  });

  it("Berlin's Liberation Day only in 2020 and 2025", () => {
    expect(holidaysBetween("DE-BE", "2019-01-01", "2030-12-31").filter((holiday) => holiday.name === "tag_der_befreiung").map((holiday) => holiday.day)).toEqual([
      "2020-05-08",
      "2025-05-08",
    ]);
  });

  it("next year's holidays come by themselves (a range across the year boundary)", () => {
    expect(rows(holidaysBetween("DE-NW", "2027-12-20", "2028-01-10"))).toEqual(["2027-12-25 erster_weihnachtstag", "2027-12-26 zweiter_weihnachtstag", "2028-01-01 neujahr"]);
  });

  it("no region, an unknown region or an empty range: none (Austria and Switzerland come later; time off covers them)", () => {
    expect(holidaysBetween(null, "2027-01-01", "2027-12-31")).toEqual([]);
    expect(holidaysBetween("AT-9", "2027-01-01", "2027-12-31")).toEqual([]);
    expect(holidaysBetween("DE-BE", "2027-12-31", "2027-01-01")).toEqual([]);
    expect(isHolidayRegion("DE-BE")).toBe(true);
    expect(isHolidayRegion("de-be")).toBe(false);
    expect(HOLIDAY_REGIONS).toHaveLength(16);
  });

  it("closed or open: a statewide holiday is closed unless opened, a partial one open unless closed", () => {
    const statewide: Holiday = { day: "2027-12-25", name: "erster_weihnachtstag", partial: false };
    const partial: Holiday = { day: "2027-08-15", name: "mariae_himmelfahrt", partial: true };
    expect(holidayClosed(statewide, undefined)).toBe(true);
    expect(holidayClosed(statewide, true)).toBe(false);
    expect(holidayClosed(statewide, false)).toBe(true);
    expect(holidayClosed(partial, undefined)).toBe(false);
    expect(holidayClosed(partial, true)).toBe(false);
    expect(holidayClosed(partial, false)).toBe(true);
  });
});

describe("the 2026–2035 fixture (pgTAP compares booking_holidays with it, scripts/bookings-fixtures.mjs)", () => {
  const computed: HolidayFixture = {
    from: "2026-01-01",
    to: "2035-12-31",
    regions: Object.fromEntries(
      HOLIDAY_REGIONS.map((region) => [region, holidaysBetween(region, "2026-01-01", "2035-12-31").map((holiday): [string, string, boolean] => [holiday.day, holiday.name, holiday.partial])]),
    ),
  };
  // UPDATE_BOOKING_FIXTURES=1 writes the file from this side; then `prettier --write` it and run
  // scripts/bookings-fixtures.mjs for the SQL rows.
  if (process.env.UPDATE_BOOKING_FIXTURES === "1") writeFileSync(FIXTURE, `${JSON.stringify(computed, null, 2)}\n`);

  it("holidays.json is what holidays.ts computes, for all 16 states", () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as HolidayFixture;
    expect(Object.keys(fixture.regions)).toEqual([...HOLIDAY_REGIONS]);
    expect(fixture).toEqual(computed);
  });

  it("every state has between 9 and 14 holidays a year", () => {
    for (const region of HOLIDAY_REGIONS)
      for (let year = 2026; year <= 2035; year++) {
        const count = holidaysBetween(region, `${String(year)}-01-01`, `${String(year)}-12-31`).length;
        expect(count, `${region} ${String(year)}`).toBeGreaterThanOrEqual(9);
        expect(count, `${region} ${String(year)}`).toBeLessThanOrEqual(14);
      }
  });
});
