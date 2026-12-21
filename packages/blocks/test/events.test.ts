import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  blocksShownNow,
  endedShowCount,
  EVENT_END_HOURS,
  eventDayEnd,
  eventEnded,
  firstOpenDay,
  upcomingShows,
  withUpcomingShows,
} from "../src/events";
import type { Block, BlockOf } from "../src/schema";

type Events = BlockOf<"events">;
type Show = Events["items"][number];

/**
 * The rule must not depend on the process's time zone: every case runs under UTC, the earliest zone on Earth
 * (UTC+14) and one of the latest that keeps daylight saving (UTC−10/−9). Node reads `TZ` again whenever it is set.
 */
const ZONES = ["UTC", "Pacific/Kiritimati", "America/Adak"] as const;
/** Minutes behind UTC on 5 December 2026 (Adak keeps standard time, UTC−10, in winter). */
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

// ─── Fixtures ─────────────────────────────────────────────────────────────────────────────────

/** 7 December 2026, 00:00 UTC: shows on 5 December have ended (6 December, 12:00 UTC), later ones have not. */
const NOW = new Date("2026-12-07T00:00:00.000Z");
const PAST = "2026-12-05";
const DEC = "2026-12-20";
const JAN = "2027-01-10";

const show = (date: string, city = "Leipzig"): Show => ({ date, city, venue: "Werk 2", url: "https://tickets.example/show", status: "onsale" });

const events = (id: string, dates: readonly string[], title?: string): Events => ({
  id,
  type: "events",
  visible: true,
  highlight: false,
  items: dates.map((date) => show(date)),
  ...(title === undefined ? {} : { title }),
});

const header = (id: string, action?: { label: string; url: string }): BlockOf<"header"> => ({
  id,
  type: "header",
  visible: true,
  highlight: false,
  title: "Tour",
  ...(action ? { action } : {}),
});

const link = (id: string): BlockOf<"link"> => ({ id, type: "link", visible: true, highlight: false, title: "Shop", url: "https://shop.example" });

const socials = (id: string): BlockOf<"socials"> => ({
  id,
  type: "socials",
  visible: true,
  highlight: false,
  items: [{ platform: "instagram", url: "https://instagram.com/example" }],
});

const contact = (id: string): BlockOf<"contact"> => ({
  id,
  type: "contact",
  visible: true,
  highlight: false,
  title: "Booking",
  primary: { label: "Write", url: "mailto:booking@example.com" },
});

const ids = (blocks: readonly Block[]): string[] => blocks.map((block) => block.id);

// ─── The zones really change ──────────────────────────────────────────────────────────────────

describe("process time zones", () => {
  it("the three zones put local midnight of 5 December 2026 at different instants", () => {
    const offsets = ZONES.map((zone) => inZone(zone, () => new Date(2026, 11, 5).getTimezoneOffset()));
    expect(offsets).toEqual(ZONES.map((zone) => OFFSETS[zone]));
    expect(new Set(offsets).size).toBe(ZONES.length);
  });
});

describe.each(ZONES)("under TZ=%s", (zone) => {
  let before: string | undefined;
  beforeAll(() => {
    before = process.env.TZ;
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it("runs in that zone", () => {
    expect(new Date(2026, 11, 5).getTimezoneOffset()).toBe(OFFSETS[zone]);
  });

  // ─── The rule ───────────────────────────────────────────────────────────────────────────────

  describe("eventDayEnd", () => {
    it("is the next day at 12:00 UTC, 36 hours after the date's UTC midnight", () => {
      expect(EVENT_END_HOURS).toBe(36);
      expect(eventDayEnd("2026-12-05")).toBe(Date.UTC(2026, 11, 6, 12));
      expect(eventDayEnd("2026-12-31")).toBe(Date.UTC(2027, 0, 1, 12));
    });

    it("is null for anything that is not a real YYYY-MM-DD day", () => {
      for (const day of ["2027-02-30", "2027-5-1", "", "2026-13-01", "2026-12-00", "2026-12-05T00:00:00Z", " 2026-12-05", "05.12.2026"]) {
        expect(eventDayEnd(day), day).toBeNull();
      }
    });

    it("takes 29 February only in a leap year", () => {
      expect(eventDayEnd("2028-02-29")).toBe(Date.UTC(2028, 2, 1, 12));
      expect(eventDayEnd("2027-02-29")).toBeNull();
    });
  });

  describe("eventEnded", () => {
    it("turns at 12:00:00.000 UTC on the next day, to the millisecond", () => {
      expect(eventEnded({ date: PAST }, new Date("2026-12-06T11:59:59.999Z"))).toBe(false);
      expect(eventEnded({ date: PAST }, new Date("2026-12-06T12:00:00.000Z"))).toBe(true);
    });

    it("keeps a show on its own day wherever it takes place", () => {
      // Evening of 5 December in Honolulu (UTC−10) is already 6 December in UTC.
      expect(eventEnded({ date: PAST }, new Date("2026-12-06T07:00:00.000Z"))).toBe(false);
      expect(eventEnded({ date: PAST }, new Date("2026-12-05T00:00:00.000Z"))).toBe(false);
    });

    it("never ends a day that is not real", () => {
      expect(eventEnded({ date: "" }, NOW)).toBe(false);
      expect(eventEnded({ date: "2026-02-30" }, NOW)).toBe(false);
    });

    it("reads the clock when no instant is given", () => {
      expect(eventEnded({ date: "2000-01-01" })).toBe(true);
      expect(eventEnded({ date: "9999-12-31" })).toBe(false);
    });
  });

  describe("firstOpenDay", () => {
    it("is the UTC date of now − 12 h, on both sides of 12:00 UTC", () => {
      expect(firstOpenDay(new Date("2026-12-06T11:59:00.000Z"))).toBe("2026-12-05");
      expect(firstOpenDay(new Date("2026-12-06T11:59:59.999Z"))).toBe("2026-12-05");
      expect(firstOpenDay(new Date("2026-12-06T12:00:00.000Z"))).toBe("2026-12-06");
      expect(firstOpenDay(new Date("2027-01-01T06:00:00.000Z"))).toBe("2026-12-31");
    });

    it("agrees with eventEnded: the day before it has ended, the day itself has not", () => {
      for (const at of ["2026-12-06T11:59:59.999Z", "2026-12-06T12:00:00.000Z", "2026-12-06T23:30:00.000Z", "2028-03-01T03:00:00.000Z"]) {
        const now = new Date(at);
        const open = firstOpenDay(now);
        const before = new Date(Date.parse(`${open}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
        expect(eventEnded({ date: open }, now), at).toBe(false);
        expect(eventEnded({ date: before }, now), at).toBe(true);
      }
    });
  });

  describe("upcomingShows and endedShowCount", () => {
    it("keep the shows that have not ended, in their stored order, and count the others", () => {
      const shows = [show(JAN, "Wien"), show(PAST, "Berlin"), show(DEC, "Leipzig"), show("", "Köln")];
      expect(upcomingShows(shows, NOW).map((item) => item.city)).toEqual(["Wien", "Leipzig", "Köln"]);
      expect(endedShowCount(shows, NOW)).toBe(1);
      expect(endedShowCount([], NOW)).toBe(0);
    });

    it("keep the item type they are given", () => {
      const drafts = [{ date: PAST, key: "a" }, { date: DEC, key: "b" }];
      expect(upcomingShows(drafts, NOW).map((item) => item.key)).toEqual(["b"]);
    });
  });

  describe("withUpcomingShows", () => {
    it("returns the very same block when nothing ended", () => {
      const block = events("e", [DEC, JAN]);
      expect(withUpcomingShows(block, NOW)).toBe(block);
    });

    it("returns a trimmed copy when some shows ended, and leaves the block as it was", () => {
      const block = events("e", [PAST, DEC, JAN], "Tour");
      const trimmed = withUpcomingShows(block, NOW);
      expect(trimmed).not.toBe(block);
      expect(trimmed).toEqual({ ...block, items: [show(DEC), show(JAN)] });
      expect(block.items).toHaveLength(3);
    });

    it("returns null when every show ended", () => {
      expect(withUpcomingShows(events("e", [PAST, "2026-11-28"]), NOW)).toBeNull();
    });

    it("returns null for a block with no show at all (a draft may hold one): nothing is left to show", () => {
      expect(withUpcomingShows(events("e", []), NOW)).toBeNull();
    });

    it("returns every other block as it is", () => {
      const block = link("l");
      expect(withUpcomingShows(block, NOW)).toBe(block);
    });
  });

  // ─── What a visitor sees ────────────────────────────────────────────────────────────────────

  describe("blocksShownNow", () => {
    it("drops switched-off blocks and blocks outside their schedule", () => {
      const blocks: Block[] = [
        { ...link("off"), visible: false },
        { ...link("over"), schedule: { until: "2026-12-06T00:00:00.000Z" } },
        { ...link("later"), schedule: { from: "2026-12-08T00:00:00.000Z" } },
        { ...link("started"), schedule: { from: "2026-12-01T00:00:00.000Z", until: "2026-12-31T00:00:00.000Z" } },
        link("on"),
      ];
      expect(ids(blocksShownNow(blocks, NOW))).toEqual(["started", "on"]);
    });

    it("trims events blocks to their upcoming shows and keeps the stored order", () => {
      const shown = blocksShownNow([link("a"), events("e", [PAST, DEC]), link("b")], NOW);
      expect(ids(shown)).toEqual(["a", "e", "b"]);
      expect(shown[1]).toEqual(events("e", [DEC]));
    });

    it("drops a header whose section held only untitled events that all ended", () => {
      expect(ids(blocksShownNow([link("a"), header("h"), events("e", [PAST])], NOW))).toEqual(["a"]);
      expect(ids(blocksShownNow([header("h"), events("e1", [PAST]), events("e2", ["2026-11-28"]), header("h2"), link("b")], NOW))).toEqual(["h2", "b"]);
    });

    it("keeps a header whose section still holds something else", () => {
      expect(ids(blocksShownNow([header("h"), events("e", [PAST]), link("l")], NOW))).toEqual(["h", "l"]);
      expect(ids(blocksShownNow([header("h"), link("l"), events("e", [PAST])], NOW))).toEqual(["h", "l"]);
      expect(ids(blocksShownNow([header("h"), events("e1", [PAST]), events("e2", [PAST, DEC])], NOW))).toEqual(["h", "e2"]);
    });

    it("keeps a header with its own section action when every show under it ended", () => {
      const withAction = header("h", { label: "All dates", url: "https://tickets.example" });
      const shown = blocksShownNow([withAction, events("e", [PAST])], NOW);
      expect(shown).toEqual([withAction]);
      expect(shown[0]).toBe(withAction);
    });

    it("counts an action with blank words or a blank address as no action", () => {
      expect(blocksShownNow([header("h", { label: "   ", url: "https://tickets.example" }), events("e", [PAST])], NOW)).toEqual([]);
      expect(blocksShownNow([header("h", { label: "All dates", url: " " }), events("e", [PAST])], NOW)).toEqual([]);
    });

    it("keeps a header its owner left empty", () => {
      expect(ids(blocksShownNow([header("h")], NOW))).toEqual(["h"]);
      expect(ids(blocksShownNow([header("h"), header("h2"), link("l")], NOW))).toEqual(["h", "h2", "l"]);
    });

    it("drops a titled events block that ended and leaves the header before it alone", () => {
      expect(ids(blocksShownNow([header("h"), events("e", [PAST], "Live")], NOW))).toEqual(["h"]);
      expect(ids(blocksShownNow([header("h"), link("l"), events("e", [PAST], "Live"), events("u", [PAST])], NOW))).toEqual(["h", "l"]);
    });

    it("counts a titled block with upcoming shows as a section of its own, not as the header's content", () => {
      expect(ids(blocksShownNow([header("h"), events("e", [PAST]), events("t", [DEC], "Live")], NOW))).toEqual(["t"]);
    });

    it("ends a header's section at the contact band", () => {
      expect(ids(blocksShownNow([header("h"), events("e", [PAST]), contact("c")], NOW))).toEqual(["c"]);
      expect(ids(blocksShownNow([header("h"), contact("c"), events("e", [PAST])], NOW))).toEqual(["h", "c"]);
    });

    it("never counts social icons, which live in the hero", () => {
      expect(ids(blocksShownNow([header("h"), socials("s"), events("e", [PAST])], NOW))).toEqual(["s"]);
      expect(ids(blocksShownNow([header("h"), socials("s")], NOW))).toEqual(["h", "s"]);
    });

    it("does not count a switched-off block as content, nor a switched-off header as a section", () => {
      expect(ids(blocksShownNow([header("h"), { ...link("off"), visible: false }, events("e", [PAST])], NOW))).toEqual([]);
      expect(ids(blocksShownNow([link("a"), { ...header("off"), visible: false }, events("e", [PAST])], NOW))).toEqual(["a"]);
    });

    it("is idempotent by value and leaves its input untouched", () => {
      const page: Block[] = [
        socials("s"),
        header("h1"),
        events("e1", [PAST]),
        header("h2", { label: "All dates", url: "https://tickets.example" }),
        events("e2", [PAST]),
        header("h3"),
        events("e3", [PAST, DEC, JAN]),
        link("l"),
        header("h4"),
        events("e4", [PAST], "Live"),
        events("e5", [DEC], "Next"),
        { ...link("off"), visible: false },
        contact("c"),
        header("h5"),
      ];
      const copy = structuredClone(page);
      const once = blocksShownNow(page, NOW);
      expect(ids(once)).toEqual(["s", "h2", "h3", "e3", "l", "h4", "e5", "c", "h5"]);
      expect(blocksShownNow(once, NOW)).toEqual(once);
      expect(page).toEqual(copy);
    });

    it("reads the clock once when no instant is given", () => {
      expect(ids(blocksShownNow([header("h"), events("old", ["2000-01-01"]), events("far", ["9999-12-31"])]))).toEqual(["h", "far"]);
    });
  });
});

// ─── No local time ────────────────────────────────────────────────────────────────────────────

describe("events.ts", () => {
  it("uses no local-time API, so no result depends on the process's time zone", () => {
    const source = readFileSync(new URL("../src/events.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/getDate|getMonth|getFullYear|getHours|setHours|setDate|new Date\([^)]*,/);
  });

  it("imports no Zod and nothing but the booking view, the project rules and the schema's types", () => {
    const source = readFileSync(new URL("../src/events.ts", import.meta.url), "utf8");
    const imports = [...source.matchAll(/^import .*$/gm)].map((match) => match[0]);
    // ./booking is Zod-free as well (test/booking.test.ts holds it to that).
    expect(imports).toEqual(['import { bookingView } from "./booking";', 'import { blockActive, selfTitle } from "./project";', 'import type { Block, BlockOf } from "./schema";']);
  });
});
