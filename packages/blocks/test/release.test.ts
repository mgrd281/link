import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isUpcoming, RELEASE_COUNT_MAX_DAYS, releaseDaysLeft, releasePhase, type ReleasePhase } from "../src/release";
import { berlinDay } from "../src/rules";

/**
 * The day count must not depend on the process's time zone: every boundary runs under UTC, the earliest zone on Earth
 * (UTC+14) and one of the latest that keeps daylight saving (UTC−10/−9). Node reads `TZ` again whenever it is set.
 */
const ZONES = ["UTC", "Pacific/Kiritimati", "America/Adak"] as const;
/** Minutes behind UTC on 5 February 2027 (Adak keeps standard time, UTC−10, in winter). */
const OFFSETS: Record<(typeof ZONES)[number], number> = { UTC: 0, "Pacific/Kiritimati": -840, "America/Adak": 600 };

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

const at = (instant: string): Date => new Date(instant);

/** [release date, now, days left]: the turns of the Berlin day in winter (UTC+1), in summer (UTC+2) and across both switches. */
const BOUNDARIES: readonly (readonly [string, string, number])[] = [
  // Winter: Berlin midnight is 23:00 UTC the evening before.
  ["2027-02-05", "2027-02-04T22:59:59Z", 1],
  ["2027-02-05", "2027-02-04T23:00:00Z", 0],
  // Summer: Berlin midnight is 22:00 UTC the evening before.
  ["2026-07-05", "2026-07-04T21:59:59Z", 1],
  ["2026-07-05", "2026-07-04T22:00:00Z", 0],
  // 00:30 on 28 March 2027 in Berlin, the night the clocks go forward (02:00 → 03:00).
  ["2027-03-29", "2027-03-27T23:30:00Z", 1],
  // 00:30 on 25 October 2026 in Berlin (still summer time), the night the clocks go back (03:00 → 02:00).
  ["2026-10-26", "2026-10-24T22:30:00Z", 1],
  // After the release.
  ["2027-02-05", "2027-02-06T12:00:00Z", -1],
];

// ─── The zones really change ──────────────────────────────────────────────────────────────────

describe("process time zones", () => {
  it("the three zones put local midnight of 5 February 2027 at different instants", () => {
    const offsets = ZONES.map((zone) => inZone(zone, () => new Date(2027, 1, 5).getTimezoneOffset()));
    expect(offsets).toEqual(ZONES.map((zone) => OFFSETS[zone]));
    expect(new Set(offsets).size).toBe(ZONES.length);
  });
});

// ─── releaseDaysLeft ──────────────────────────────────────────────────────────────────────────

describe("releaseDaysLeft", () => {
  it("turns at midnight in Berlin, in winter and in summer, to the second", () => {
    expect(releaseDaysLeft("2027-02-05", at("2027-02-04T22:59:59Z"))).toBe(1);
    expect(releaseDaysLeft("2027-02-05", at("2027-02-04T23:00:00Z"))).toBe(0);
    expect(releaseDaysLeft("2026-07-05", at("2026-07-04T21:59:59Z"))).toBe(1);
    expect(releaseDaysLeft("2026-07-05", at("2026-07-04T22:00:00Z"))).toBe(0);
  });

  it("counts whole days across the spring and the autumn switch (a 23- or 25-hour day counts as one)", () => {
    expect(releaseDaysLeft("2027-03-29", at("2027-03-27T23:30:00Z"))).toBe(1);
    expect(releaseDaysLeft("2026-10-26", at("2026-10-24T22:30:00Z"))).toBe(1);
    // A whole season apart: every day counts once, whatever the clocks did in between.
    expect(releaseDaysLeft("2027-07-01", at("2027-01-01T12:00:00Z"))).toBe(181);
    expect(releaseDaysLeft("2027-01-01", at("2026-07-01T12:00:00Z"))).toBe(184);
  });

  it("is 0 on release day and negative after it", () => {
    expect(releaseDaysLeft("2027-02-05", at("2027-02-05T12:00:00Z"))).toBe(0);
    expect(releaseDaysLeft("2027-02-05", at("2027-02-05T22:59:59Z"))).toBe(0);
    expect(releaseDaysLeft("2027-02-05", at("2027-02-06T12:00:00Z"))).toBe(-1);
    expect(releaseDaysLeft("2026-02-05", at("2027-02-06T12:00:00Z"))).toBe(-366);
  });

  it("counts the day of the Berlin calendar the instant falls on", () => {
    const now = at("2027-02-04T23:30:00Z");
    expect(berlinDay(now)).toBe("2027-02-05");
    expect(releaseDaysLeft(berlinDay(now), now)).toBe(0);
  });

  it("is null for no date and for anything that is not a real YYYY-MM-DD day", () => {
    const now = at("2027-02-02T09:00:00Z");
    for (const day of [undefined, "", "2027-2-5", "2027-02-30", "05.02.2027"]) expect(releaseDaysLeft(day, now), String(day)).toBeNull();
    for (const day of ["2027-02-29", "2027-13-01", "2027-02-00", "2027-02-05T00:00:00Z", " 2027-02-05", "2027-02-05 ", "27-02-05"]) {
      expect(releaseDaysLeft(day, now), day).toBeNull();
    }
  });

  it("takes 29 February only in a leap year", () => {
    const now = at("2028-02-27T12:00:00Z");
    expect(releaseDaysLeft("2028-02-29", now)).toBe(2);
    expect(releaseDaysLeft("2028-03-01", now)).toBe(3);
  });

  it("reads the clock when no instant is given", () => {
    expect(releaseDaysLeft("9999-12-31")).toBeGreaterThan(RELEASE_COUNT_MAX_DAYS);
    expect(releaseDaysLeft("2000-01-01")).toBeLessThan(0);
  });

  it.each(ZONES)("gives the same count under TZ=%s", (zone) => {
    inZone(zone, () => {
      expect(new Date(2027, 1, 5).getTimezoneOffset()).toBe(OFFSETS[zone]);
      for (const [release, now, days] of BOUNDARIES) expect(releaseDaysLeft(release, at(now)), `${release} at ${now}`).toBe(days);
      expect(releaseDaysLeft("2027-02-30", at("2027-02-02T09:00:00Z"))).toBeNull();
    });
  });
});

// ─── releasePhase and isUpcoming ─────────────────────────────────────────────────────────────

describe("releasePhase", () => {
  it("counts up to 99 days and shows only the date further out", () => {
    expect(RELEASE_COUNT_MAX_DAYS).toBe(99);
  });

  it("names the phase for each count", () => {
    expect(releasePhase(null)).toBeNull();
    expect(releasePhase(-5)).toBe("out");
    expect(releasePhase(-1)).toBe("out");
    expect(releasePhase(0)).toBe("today");
    expect(releasePhase(1)).toBe("tomorrow");
    expect(releasePhase(2)).toBe("soon");
    expect(releasePhase(99)).toBe("soon");
    expect(releasePhase(RELEASE_COUNT_MAX_DAYS)).toBe("soon");
    expect(releasePhase(100)).toBe("later");
    expect(releasePhase(RELEASE_COUNT_MAX_DAYS + 1)).toBe("later");
  });

  it("follows the day count across a Berlin midnight", () => {
    expect(releasePhase(releaseDaysLeft("2027-02-05", at("2027-02-03T22:59:59Z")))).toBe("soon");
    expect(releasePhase(releaseDaysLeft("2027-02-05", at("2027-02-03T23:00:00Z")))).toBe("tomorrow");
    expect(releasePhase(releaseDaysLeft("2027-02-05", at("2027-02-04T23:00:00Z")))).toBe("today");
    expect(releasePhase(releaseDaysLeft("2027-02-05", at("2027-02-05T23:00:00Z")))).toBe("out");
    expect(releasePhase(releaseDaysLeft(undefined, at("2027-02-05T23:00:00Z")))).toBeNull();
  });
});

describe("isUpcoming", () => {
  it("is true only while the release is not out yet: tomorrow, counted or only dated", () => {
    const upcoming: readonly (ReleasePhase | null)[] = ["tomorrow", "soon", "later"];
    const notYet: readonly (ReleasePhase | null)[] = ["today", "out", null];
    for (const phase of upcoming) expect(isUpcoming(phase), String(phase)).toBe(true);
    for (const phase of notYet) expect(isUpcoming(phase), String(phase)).toBe(false);
  });
});

// ─── The module stays small and on its own ──────────────────────────────────────────────────

describe("release.ts", () => {
  const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

  it("uses no local-time API, so no result depends on the process's time zone", () => {
    expect(read("../src/release.ts")).not.toMatch(/getDate|getMonth|getFullYear|getHours|setHours|setDate|getTimezoneOffset|new Date\([^)]*,/);
  });

  it("imports no Zod, no React and nothing but the Berlin day from the rules", () => {
    const imports = [...read("../src/release.ts").matchAll(/^import .*$/gm)].map((match) => match[0]);
    expect(imports).toEqual(['import { berlinDay } from "./rules";']);
  });

  it("is published as its own subpath and never from the package's index", () => {
    const pkg = JSON.parse(read("../package.json")) as { exports: Record<string, string> };
    expect(pkg.exports["./release"]).toBe("./src/release.ts");
    expect(read("../src/index.ts")).not.toMatch(/release/);
  });
});
