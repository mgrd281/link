import { describe, expect, it } from "vitest";

import { lapsingMoment, lapsingRequest } from "./lapsing";
import type { BookingRow } from "./types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2027-05-10T07:20:00.000Z");
const iso = (time: number) => new Date(time).toISOString();

const row = (id: string, lapsesIn: number | null, over: Partial<BookingRow> = {}): BookingRow => ({
  id,
  reference: `LY-${id}`,
  status: "requested",
  source: "visitor",
  startsAt: iso(NOW + 48 * HOUR),
  endsAt: iso(NOW + 49 * HOUR),
  minutes: 60,
  serviceTitle: "Beratung",
  placeKind: "studio",
  placeLabel: "Studio",
  priceMode: "free",
  priceCents: null,
  currency: "EUR",
  visitorName: `Gast ${id}`,
  visitorEmail: null,
  visitorPhone: null,
  flagged: false,
  expiresAt: lapsesIn === null ? null : iso(NOW + lapsesIn),
  createdAt: iso(NOW - HOUR),
  ...over,
});

describe("the request that lapses first", () => {
  it.each([
    ["in ten minutes", 10 * MINUTE, true],
    ["in exactly two hours", 2 * HOUR, true],
    ["a millisecond later than that", 2 * HOUR + 1, false],
    ["right now", 0, false],
    ["a minute ago", -MINUTE, false],
  ] as const)("lapses %s", (_name, lapsesIn, shown) => {
    const found = lapsingRequest([row("a", lapsesIn)], NOW);
    expect(found).toEqual(shown ? { id: "a", name: "Gast a", expiresAt: iso(NOW + lapsesIn) } : null);
  });

  it("is the soonest of several, not the first of the list, and never one that has lapsed", () => {
    expect(lapsingRequest([row("later", 90 * MINUTE), row("gone", -MINUTE), row("soon", 20 * MINUTE), row("tomorrow", 20 * HOUR)], NOW)?.id).toBe("soon");
  });

  it("is none without a request, without a time to lapse, or once it is decided", () => {
    expect(lapsingRequest([], NOW)).toBeNull();
    expect(lapsingRequest([row("a", null)], NOW)).toBeNull();
    expect(lapsingRequest([row("a", 10 * MINUTE, { status: "confirmed" })], NOW)).toBeNull();
    expect(lapsingRequest([row("a", 10 * MINUTE, { expiresAt: "soon" })], NOW)).toBeNull();
  });

  it("keeps a missing name missing", () => {
    expect(lapsingRequest([row("a", 10 * MINUTE, { visitorName: null })], NOW)?.name).toBeNull();
    expect(lapsingRequest([row("a", 10 * MINUTE, { visitorName: "  " })], NOW)?.name).toBeNull();
  });
});

describe("the next moment that changes the answer", () => {
  it("is two hours before a request lapses, then the lapse itself", () => {
    expect(lapsingMoment([row("a", 5 * HOUR)], NOW)).toBe(NOW + 3 * HOUR);
    expect(lapsingMoment([row("a", 2 * HOUR)], NOW)).toBe(NOW + 2 * HOUR);
    expect(lapsingMoment([row("a", 10 * MINUTE)], NOW)).toBe(NOW + 10 * MINUTE);
  });

  it("is the earliest of all of them", () => {
    expect(lapsingMoment([row("a", 90 * MINUTE), row("b", 130 * MINUTE)], NOW)).toBe(NOW + 10 * MINUTE);
  });

  it("is none once nothing is open", () => {
    expect(lapsingMoment([], NOW)).toBeNull();
    expect(lapsingMoment([row("a", -MINUTE), row("b", null), row("c", HOUR, { status: "declined" })], NOW)).toBeNull();
  });
});
