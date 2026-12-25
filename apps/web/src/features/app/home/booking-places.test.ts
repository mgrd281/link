import type { Block } from "@linkyo/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KINDS, starterFields, type CreatorKind } from "../kinds";

import { bookingsOffered, expectedPlaces, NOTHING, placesKey, recalledPlaces, rememberPlaces, type BookingPlaces } from "./booking-places";

/** The places Buchungen's step, notice and card have on Home before their answer is there (H1). */
const NOW = Date.parse("2026-12-24T10:00:00Z");
const PLACES: BookingPlaces = { step: "waiting", done: true, notice: 92, card: 140, until: NOW + 60_000 };

const stored = new Map<string, string>();
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
};

beforeEach(() => {
  stored.clear();
  vi.stubGlobal("window", { localStorage: storage });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what this device knows from the last visit", () => {
  it("is kept per account, and comes back as it was", () => {
    rememberPlaces("a1", PLACES, NOTHING);
    expect(recalledPlaces("a1", NOW)).toEqual(PLACES);
    expect(recalledPlaces("a2", NOW)).toBeNull();
  });

  it("holds a shape alone: a step, two heights, a time", () => {
    rememberPlaces("a1", PLACES, NOTHING);
    expect([...stored.keys()]).toEqual([placesKey("a1")]);
    expect(Object.keys(JSON.parse(stored.get(placesKey("a1")) ?? "{}") as object).sort()).toEqual(["card", "done", "notice", "step", "until"]);
  });

  it("expects no notice any more once its request has lapsed", () => {
    rememberPlaces("a1", PLACES, NOTHING);
    expect(recalledPlaces("a1", PLACES.until)).toEqual({ ...PLACES, notice: 0 });
  });

  it("is forgotten when there are no bookings any more", () => {
    rememberPlaces("a1", PLACES, NOTHING);
    rememberPlaces("a1", NOTHING, NOTHING);
    expect(stored.size).toBe(0);
    expect(recalledPlaces("a1", NOW)).toBeNull();
  });

  it("is nothing to keep when it is what one would expect: neither without bookings nor where the setup is offered", () => {
    for (const kind of [undefined, "music", "coach"] as const) {
      const expected = expectedPlaces(kind, []);
      rememberPlaces("a1", { ...expected }, expected);
      expect(stored.size).toBe(0);
    }
  });

  it("keeps the nothing of a page with its times on it that was never set up, or could not be read: the guess is wrong only once", () => {
    const expected = expectedPlaces("coach", [{ id: "b2", type: "booking", visible: true, highlight: false }]);
    expect(expected).toMatchObject({ step: "waiting", done: true, notice: 1 });
    for (const found of [NOTHING, { ...NOTHING, step: "setup" }] satisfies BookingPlaces[]) {
      rememberPlaces("a1", found, expected);
      expect(recalledPlaces("a1", NOW)).toEqual(found);
    }
  });

  it.each(["", "{", "null", "7", '"x"'])("is nothing when the note is none (%s)", (text) => {
    stored.set(placesKey("a1"), text);
    expect(recalledPlaces("a1", NOW)?.step ?? null).toBeNull();
    expect(recalledPlaces("a1", NOW)?.notice ?? 0).toBe(0);
  });

  it("takes no step it does not know and no height that is none", () => {
    stored.set(placesKey("a1"), JSON.stringify({ step: "party", done: 1, notice: -4, card: 90_000, until: NOW + 1 }));
    expect(recalledPlaces("a1", NOW)).toEqual({ step: null, done: false, notice: 0, card: 0, until: NOW + 1 });
  });

  it("never fails without storage", () => {
    vi.stubGlobal("window", {
      get localStorage(): never {
        throw new Error("denied");
      },
    });
    expect(recalledPlaces("a1", NOW)).toBeNull();
    expect(() => rememberPlaces("a1", PLACES, NOTHING)).not.toThrow();
  });
});

describe("what to expect on a device without a visit", () => {
  const link: Block = { id: "b1", type: "link", title: "Shop", url: "https://example.com", visible: true, highlight: false };
  const booking: Block = { id: "b2", type: "booking", visible: true, highlight: false };

  it("holds the step and the notice for a page with its times on it", () => {
    expect(expectedPlaces(undefined, [link, booking])).toMatchObject({ step: "waiting", done: true, notice: 1, card: 0 });
    expect(expectedPlaces("shop", [booking])).toMatchObject({ step: "waiting", done: true });
  });

  it("holds only the step for a kind that books: it is offered from the start", () => {
    expect(expectedPlaces("coach", [link])).toMatchObject({ step: "setup", done: false, notice: 0, card: 0 });
  });

  it("holds nothing for an account without bookings", () => {
    for (const kind of [undefined, "music", "designer", "lawyer"] as const) {
      expect(bookingsOffered(kind)).toBe(false);
      expect(expectedPlaces(kind, [link])).toEqual({ step: null, done: false, notice: 0, card: 0, until: 0 });
    }
  });
});

describe("the kinds that are offered bookings", () => {
  it("are the same in the welcome flow and on Home: a lawyer is asked for the link of the practice's own tool only", () => {
    expect(KINDS.filter((kind) => bookingsOffered(kind)).toSorted()).toEqual(["business", "coach", "marketing", "shop"]);
    // The welcome flow asks where it has a question for it: the booking field, for a shop its opening hours.
    const asks = (kind: CreatorKind, field: "booking" | "hours") => starterFields(kind, { newsletter: false }).includes(field);
    for (const kind of KINDS.filter((kind) => bookingsOffered(kind))) expect(asks(kind, kind === "shop" ? "hours" : "booking"), kind).toBe(true);
    expect(KINDS.filter((kind) => asks(kind, "booking") && !bookingsOffered(kind))).toEqual(["lawyer"]);
  });
});
