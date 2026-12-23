import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { date, dateTime } from "./format";

/** The console writes a time on the member's clock and says which clock that is: a colleague abroad reads another one. */
describe("dates and times of the console", () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Europe/Berlin";
  });
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  /** Intl's narrow and no-break spaces as plain ones. */
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

  it.each([
    ["de", "23. Dez. 2026, 14:05 MEZ"],
    ["en", "Dec 23, 2026, 02:05 PM GMT+1"],
    ["ar", "23 ديسمبر 2026، 02:05 م غرينتش+1"],
  ])("a time carries its time zone (%s)", (locale, words) => {
    expect(plain(dateTime("2026-12-23T13:05:00Z", locale))).toBe(words);
  });

  it("the zone is the one of that day, in summer another one", () => {
    expect(plain(dateTime("2026-07-01T12:00:00Z", "de"))).toBe("1. Juli 2026, 14:00 MESZ");
  });

  it.each([
    ["de", "23. Dez. 2026"],
    ["en", "Dec 23, 2026"],
    ["ar", "23 ديسمبر 2026"],
  ])("a day needs none (%s)", (locale, words) => {
    expect(plain(date("2026-12-23T13:05:00Z", locale))).toBe(words);
  });
});
