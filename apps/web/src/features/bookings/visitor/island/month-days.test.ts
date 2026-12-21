import { describe, expect, it } from "vitest";

import { bookingLocale } from "@/features/bookings/format";
import { weekOf } from "@/features/bookings/week";
import { addDays, type IsoWeekday } from "@/lib/time/zoned-core";

import { shiftMonthOf, weekDays, weekdayHeads, weekdayNames } from "./month-days";

describe("the island's own month and week helpers", () => {
  it("finds the same seven days as features/bookings/week.ts, for every first weekday, across two years", () => {
    const starts: IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];
    for (let offset = 0; offset < 730; offset += 1) {
      const day = addDays("2026-01-01", offset);
      for (const start of starts) expect(weekDays(day, start)).toEqual(weekOf(day, start));
    }
  });

  it("steps months across the year's end in both directions", () => {
    expect(shiftMonthOf("2026-12", 1)).toBe("2027-01");
    expect(shiftMonthOf("2027-01", -1)).toBe("2026-12");
    expect(shiftMonthOf("2026-12", 2)).toBe("2027-02");
    expect(shiftMonthOf("2026-03", -15)).toBe("2024-12");
  });

  it("heads the columns Monday first, short in German, narrow in Arabic, with the full names for screen readers", () => {
    expect(weekdayHeads(bookingLocale("de"))[0]).toMatch(/^Mo/);
    expect(weekdayHeads(bookingLocale("ar")).every((head) => head.length <= 2)).toBe(true);
    expect(weekdayNames(bookingLocale("de"))).toEqual(["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]);
  });
});
