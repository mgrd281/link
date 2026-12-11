import { describe, expect, it } from "vitest";

import {
  EARLIEST_END_HOURS,
  feedShowEnd,
  feedShowEnded,
  VENUE_ZONE_PATTERN,
  venueDayEnd,
  venueZone,
} from "../src/event-feeds";
import { EVENT_END_HOURS, eventDayEnd } from "../src/events";

/**
 * A synced show's own time zone (ADR 0104, follow-up): a show a ticket provider lists with its venue's IANA zone ends
 * at local midnight after its date there, clamped to [eventDayEnd − 26 h, eventDayEnd]; without a zone the rule trusts
 * it ends as a typed show (ADR 0097, 36 hours). Postgres resolves the same instants (public.feed_show_end; its pgTAP
 * cases run through feedShowEnd in apps/web/src/features/creator/feed-end-sql.test.ts).
 *
 * The rule must not depend on the process's own time zone or language: every case runs under UTC, the earliest zone
 * on Earth (UTC+14) and one of the latest that keeps daylight saving (UTC−10/−9), and vitest.config.ts runs this file
 * again with Arabic (Egypt) and Persian (Iran) as the default language, whose dates Intl writes with other digits and,
 * for Persian, in another calendar. The literal cases are in the past, so a newer time-zone database cannot move them.
 */

const HOUR = 3_600_000;
const ZONES = ["UTC", "Pacific/Kiritimati", "America/Adak"] as const;

function inZone<T>(zone: string, run: () => T): T {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

const end = (date: string, timezone?: string): string | null => {
  const at = feedShowEnd({ date, timezone });
  return at === null ? null : new Date(at).toISOString();
};

/** [day, the venue's zone, the instant the show ends]. */
const CASES: readonly (readonly [string, string, string])[] = [
  // Berlin in winter and in summer: 00:00 there is 23:00 or 22:00 UTC.
  ["2025-12-05", "Europe/Berlin", "2025-12-05T23:00:00.000Z"],
  ["2025-07-05", "Europe/Berlin", "2025-07-05T22:00:00.000Z"],
  // The earliest end: the day is over in UTC+14 at 10:00 UTC on the day itself (eventDayEnd − 26 h).
  ["2025-12-05", "Pacific/Kiritimati", "2025-12-05T10:00:00.000Z"],
  ["2025-12-05", "Etc/GMT-14", "2025-12-05T10:00:00.000Z"],
  // The latest: UTC−12, 12:00 UTC the next day, which is eventDayEnd itself.
  ["2025-12-05", "Etc/GMT+12", "2025-12-06T12:00:00.000Z"],
  ["2025-12-05", "Pacific/Pago_Pago", "2025-12-06T11:00:00.000Z"],
  ["2025-12-05", "America/New_York", "2025-12-06T05:00:00.000Z"],
  ["2025-12-05", "America/Los_Angeles", "2025-12-06T08:00:00.000Z"],
  ["2025-12-05", "Asia/Kolkata", "2025-12-05T18:30:00.000Z"],
  ["2025-12-05", "Asia/Kathmandu", "2025-12-05T18:15:00.000Z"],
  ["2025-12-05", "America/Argentina/Buenos_Aires", "2025-12-06T03:00:00.000Z"],
  ["2025-12-05", "Etc/GMT-0", "2025-12-06T00:00:00.000Z"],
  ["2025-12-05", "Etc/GMT+5", "2025-12-06T05:00:00.000Z"],
  // A midnight the clock skips: the moment of the change, as Postgres resolves it.
  ["2025-09-06", "America/Santiago", "2025-09-07T04:00:00.000Z"],
  ["2025-03-29", "Atlantic/Azores", "2025-03-30T01:00:00.000Z"],
  ["2025-03-08", "America/Havana", "2025-03-09T05:00:00.000Z"],
  // Samoa skipped 30 December 2011: the 29th ended when the 31st began there.
  ["2011-12-29", "Pacific/Apia", "2011-12-30T10:00:00.000Z"],
  // A midnight the clock shows twice: the later instant, as Postgres resolves it.
  ["2025-04-05", "America/Santiago", "2025-04-06T04:00:00.000Z"],
  ["2025-11-01", "America/Havana", "2025-11-02T05:00:00.000Z"],
  ["2025-10-25", "Atlantic/Azores", "2025-10-26T01:00:00.000Z"],
];

/** Zones the rule does not trust, or that this runtime does not know: the show ends as a typed show. */
const UNUSABLE = [
  undefined,
  "",
  "UTC",
  // Intl reads it as Los Angeles with its summer time, Postgres as a fixed UTC−8.
  "PST",
  "EST5EDT",
  "Mars/Olympus_Mons",
  // Digits outside Etc/GMT: Postgres would read it as a POSIX offset string.
  "Foo/ABC+15",
  // No such zones in tzdata: Etc/GMT stops at +12 and −14.
  "Etc/GMT+13",
  "Etc/GMT-15",
  "Etc/GMT+012",
  "Europe/Berlin; drop",
  "Europe/Berlin ",
  "/Europe/Berlin",
  "Europe//Berlin",
  "A/B/C/D",
  `${"A".repeat(33)}/${"b".repeat(31)}`,
];

describe("feedShowEnd", () => {
  it.each(ZONES)("ends a show at local midnight after its date at the venue (process in %s)", (zone) => {
    inZone(zone, () => {
      for (const [day, timezone, instant] of CASES)
        expect(end(day, timezone), `${day} ${timezone}`).toBe(instant);
    });
  });

  it.each(ZONES)(
    "ends a show without a zone it trusts as a typed show, 36 hours after its date's UTC midnight (process in %s)",
    (zone) => {
      inZone(zone, () => {
        expect(UNUSABLE.at(-1)).toHaveLength(65);
        for (const timezone of UNUSABLE) {
          expect(feedShowEnd({ date: "2025-12-05", timezone }), String(timezone)).toBe(
            eventDayEnd("2025-12-05"),
          );
          expect(venueDayEnd("2025-12-05", timezone), String(timezone)).toBeNull();
        }
      });
    },
  );

  it("has no end for anything that is not a real day, with or without a zone", () => {
    for (const date of ["2027-02-30", "x", "", "2027-5-1"]) {
      expect(feedShowEnd({ date, timezone: "Europe/Berlin" }), date).toBeNull();
      expect(feedShowEnd({ date }), date).toBeNull();
      expect(venueDayEnd(date, "Europe/Berlin"), date).toBeNull();
      expect(feedShowEnded({ date, timezone: "Europe/Berlin" }, new Date("2099-01-01T00:00:00Z")), date).toBe(
        false,
      );
    }
  });

  it("reads a zone's name in any letter case, as Intl and Postgres do", () => {
    expect(end("2025-12-05", "europe/berlin")).toBe("2025-12-05T23:00:00.000Z");
  });

  it("clamps an end outside [eventDayEnd − 26 h, eventDayEnd]: local mean time before standard time", () => {
    // Manila kept UTC−15:56 until the end of 1844, Metlakatla UTC+15:13 until Alaska was sold in 1867.
    const manila = eventDayEnd("1844-12-29") ?? 0;
    expect(venueDayEnd("1844-12-29", "Asia/Manila")).toBeGreaterThan(manila);
    expect(feedShowEnd({ date: "1844-12-29", timezone: "Asia/Manila" })).toBe(manila);
    const metlakatla = eventDayEnd("1860-01-01") ?? 0;
    expect(venueDayEnd("1860-01-01", "America/Metlakatla")).toBeLessThan(metlakatla - 26 * HOUR);
    expect(feedShowEnd({ date: "1860-01-01", timezone: "America/Metlakatla" })).toBe(metlakatla - 26 * HOUR);
    expect(EVENT_END_HOURS - EARLIEST_END_HOURS).toBe(26);
  });
});

describe("feedShowEnded", () => {
  it.each(ZONES)("is false 1 ms before the end and true from it on (process in %s)", (zone) => {
    inZone(zone, () => {
      for (const [date, timezone, instant] of CASES) {
        const at = Date.parse(instant);
        expect(feedShowEnded({ date, timezone }, new Date(at - 1)), `${date} ${timezone}`).toBe(false);
        expect(feedShowEnded({ date, timezone }, new Date(at)), `${date} ${timezone}`).toBe(true);
      }
      // Without a zone: ADR 0097's 36 hours.
      expect(feedShowEnded({ date: "2025-12-05" }, new Date("2025-12-06T11:59:59.999Z"))).toBe(false);
      expect(feedShowEnded({ date: "2025-12-05" }, new Date("2025-12-06T12:00:00.000Z"))).toBe(true);
    });
  });
});

describe("venueZone", () => {
  it("trusts every zone this runtime lists, legacy names it knows, and Etc/GMT+12 to Etc/GMT-14", () => {
    const listed = Intl.supportedValuesOf("timeZone");
    expect(listed.length).toBeGreaterThan(400);
    for (const zone of listed) expect(venueZone(zone), zone).toBe(zone);
    for (const zone of [
      "Asia/Calcutta",
      "Europe/Kiev",
      "America/Buenos_Aires",
      "Etc/GMT+12",
      "Etc/GMT-14",
      "Etc/GMT+0",
      "Etc/GMT-0",
    ]) {
      expect(venueZone(zone), zone).toBe(zone);
    }
  });

  it("refuses names of another shape, and names this runtime does not know", () => {
    for (const zone of UNUSABLE) expect(venueZone(zone), String(zone)).toBeNull();
  });

  it("is one pattern for JavaScript and Postgres: no flag, no lookaround, no shorthand class", () => {
    expect(VENUE_ZONE_PATTERN.startsWith("^") && VENUE_ZONE_PATTERN.endsWith("$")).toBe(true);
    expect(VENUE_ZONE_PATTERN).not.toMatch(/\\[dswDSWb]|\(\?|'/);
  });
});

describe("every zone, every day of 2027", () => {
  it(
    "ends inside [eventDayEnd − 26 h, eventDayEnd] by itself, before any clamp, so the clamp guards odd inputs only",
    { timeout: 120_000 },
    () => {
      const outside: string[] = [];
      let checked = 0;
      for (const zone of Intl.supportedValuesOf("timeZone")) {
        for (let day = Date.UTC(2027, 0, 1); day <= Date.UTC(2027, 11, 31); day += 24 * HOUR) {
          const date = new Date(day).toISOString().slice(0, 10);
          const latest = eventDayEnd(date) ?? Number.NaN;
          const local = venueDayEnd(date, zone);
          checked += 1;
          if (
            local === null ||
            !(local >= latest - (EVENT_END_HOURS - EARLIEST_END_HOURS) * HOUR && local <= latest)
          )
            outside.push(`${zone} ${date}`);
          else if (feedShowEnd({ date, timezone: zone }) !== local) outside.push(`${zone} ${date} clamped`);
        }
      }
      expect(outside).toEqual([]);
      expect(checked).toBeGreaterThan(400 * 365);
    },
  );
});

describe("the process's default language", () => {
  const expected = process.env.LINKYO_TEST_LOCALE;

  it("is the one this run was started with (vitest.config.ts), with its own digits or calendar", () => {
    const options = new Intl.DateTimeFormat().resolvedOptions();
    if (expected === undefined) return;
    expect(options.locale).toBe(expected);
    // So a formatter left to the default would write "٢٠٢٥" (Arabic-Indic digits) or "۱۴۰۴" (a Persian year).
    expect(`${options.numberingSystem} ${options.calendar}`).not.toBe("latn gregory");
  });

  it("changes no end: the zone's clock is read in en-US, Latin digits, the Gregorian calendar", () => {
    for (const [day, timezone, instant] of CASES)
      expect(end(day, timezone), `${day} ${timezone} (${expected ?? "default"})`).toBe(instant);
    for (const zone of Intl.supportedValuesOf("timeZone")) {
      const at = feedShowEnd({ date: "2025-06-15", timezone: zone });
      expect(Number.isFinite(at), zone).toBe(true);
    }
  });
});
