import { describe, expect, it } from "vitest";

import { timeGroups } from "./time-groups";

/** Hourly times of a Berlin coach on Monday 21 December 2026 (UTC+1), 09:00 to 17:00, as the slot engine gives them. */
const berlinMonday = Array.from({ length: 9 }, (_, index) => ({ start: new Date(Date.UTC(2026, 11, 21, 8 + index)).toISOString(), repeated: false }));

const shape = (groups: ReturnType<typeof timeGroups>) => groups.map((group) => `${group.day} ${group.period}: ${group.slots.map((slot) => slot.label).join(" ")}`);

describe("timeGroups: step 2's times in the zone shown (review of B4: tz=visitor)", () => {
  it("in the creator's zone: the chosen day's morning, afternoon and evening, in that order", () => {
    expect(shape(timeGroups(berlinMonday, "Europe/Berlin", "de-DE"))).toEqual([
      "2026-12-21 morning: 09:00 10:00 11:00",
      "2026-12-21 afternoon: 12:00 13:00 14:00 15:00 16:00",
      "2026-12-21 evening: 17:00",
    ]);
  });

  it("in Tokyo (UTC+9): the Berlin afternoon is that evening, and 16:00 and 17:00 Berlin are the next morning there, last", () => {
    const groups = timeGroups(berlinMonday, "Asia/Tokyo", "de-DE");
    expect(shape(groups)).toEqual(["2026-12-21 evening: 17:00 18:00 19:00 20:00 21:00 22:00 23:00", "2026-12-22 morning: 00:00 01:00"]);
    // The values stay the instants, in the order they happen.
    expect(groups.flatMap((group) => group.slots.map((slot) => slot.value))).toEqual(berlinMonday.map((time) => time.start));
  });

  it("in New York (UTC−5): the nine times stay on the same date, all in its morning", () => {
    expect(shape(timeGroups(berlinMonday, "America/New_York", "de-DE"))).toEqual(["2026-12-21 morning: 03:00 04:00 05:00 06:00 07:00 08:00 09:00 10:00 11:00"]);
  });

  it("the repeated hour of the night the clocks go back carries its offset", () => {
    const night = ["2026-10-25T00:00:00Z", "2026-10-25T00:30:00Z", "2026-10-25T01:00:00Z", "2026-10-25T01:30:00Z"].map((start, index) => ({ start, repeated: index >= 2 }));
    expect(shape(timeGroups(night, "Europe/Berlin", "de-DE"))).toEqual(["2026-10-25 morning: 02:00 02:30 02:00 (UTC+1) 02:30 (UTC+1)"]);
  });
});
