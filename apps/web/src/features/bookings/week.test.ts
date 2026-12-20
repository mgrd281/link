import { describe, expect, it } from "vitest";

import { defaultWeek, isoWeekday, orderedWeekdays, presetHours, weekendOf, weekOf, weekStart, WEEK_PRESETS } from "./week";

describe("week start by locale (ADR 0110 §6: it orders the strip and the month grid)", () => {
  it("Monday for de, Saturday for ar-EG, Monday for ar-AE, Sunday for en-US", () => {
    expect(weekStart("de")).toBe(1);
    expect(weekStart("ar-EG")).toBe(6);
    expect(weekStart("ar-AE")).toBe(1);
    expect(weekStart("en-US")).toBe(7);
  });

  it("the weekdays from a start, and the seven days of a day's week", () => {
    expect(orderedWeekdays(1)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(orderedWeekdays(6)).toEqual([6, 7, 1, 2, 3, 4, 5]);
    expect(orderedWeekdays(7)).toEqual([7, 1, 2, 3, 4, 5, 6]);
    // Tuesday 2 March 2027.
    expect(isoWeekday("2027-03-02")).toBe(2);
    expect(isoWeekday("2027-03-07")).toBe(7);
    expect(weekOf("2027-03-02", 1)).toEqual(["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06", "2027-03-07"]);
    expect(weekOf("2027-03-02", 6)).toEqual(["2027-02-27", "2027-02-28", "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"]);
    expect(weekOf("2027-03-07", 7)).toEqual(["2027-03-07", "2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11", "2027-03-12", "2027-03-13"]);
    expect(weekOf("2028-02-29", 1)[6]).toBe("2028-03-05");
  });
});

describe("the default week of a new account (ADR 0110 §6: Mo–Fr, Mo–Sa, So–Do, times 9–17)", () => {
  it("the weekend of a region: Saturday and Sunday, Friday and Saturday in most Arab states, Sunday in India", () => {
    expect(weekendOf("DE")).toEqual([6, 7]);
    expect(weekendOf("SA")).toEqual([5, 6]);
    expect(weekendOf("EG")).toEqual([5, 6]);
    expect(weekendOf("AE")).toEqual([6, 7]);
    expect(weekendOf("IN")).toEqual([7]);
    expect(weekendOf("ZZ")).toEqual([6, 7]);
  });

  it("from the browser language's region first", () => {
    expect(defaultWeek({ language: "de-DE", zone: "Asia/Riyadh" })).toBe("mo-fr");
    expect(defaultWeek({ language: "ar-SA", zone: "Europe/Berlin" })).toBe("su-th");
    expect(defaultWeek({ language: "en-IN" })).toBe("mo-sa");
  });

  it("then the country of the browser's zone, else Mo–Fr", () => {
    expect(defaultWeek({ language: "ar", zone: "Asia/Riyadh" })).toBe("su-th");
    expect(defaultWeek({ language: "ar", zone: "Africa/Cairo" })).toBe("su-th");
    expect(defaultWeek({ language: "ar", zone: "Asia/Dubai" })).toBe("mo-fr");
    expect(defaultWeek({ language: "de", zone: "Europe/Berlin" })).toBe("mo-fr");
    expect(defaultWeek({ language: "en", zone: "Asia/Kolkata" })).toBe("mo-sa");
    expect(defaultWeek({ language: "ar" })).toBe("mo-fr");
    expect(defaultWeek({ zone: "Mars/Olympus_Mons" })).toBe("mo-fr");
    expect(defaultWeek({})).toBe("mo-fr");
  });

  it("each preset's hours: 9 to 17 on its days", () => {
    expect(WEEK_PRESETS["su-th"]).toEqual([7, 1, 2, 3, 4]);
    expect(presetHours("mo-fr")).toEqual([1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: 540, end: 1020 })));
    expect(presetHours("mo-sa")).toHaveLength(6);
    expect(presetHours("su-th").map((row) => row.weekday)).toEqual([7, 1, 2, 3, 4]);
  });
});
