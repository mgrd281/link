import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Found } from "./types";

/*
 * What "Nachschlagen" keeps, so that "back" from a booking shows the list again: the answer, for ten minutes and until a
 * sign-out, and never what was typed (contract B8 §4.7).
 */

const account = vi.hoisted(() => ({ status: "signedIn", tell: new Set<() => void>() }));
vi.mock("@/features/account/store", () => ({
  accountStore: {
    getSnapshot: () => ({ status: account.status }),
    subscribe: (listener: () => void) => {
      account.tell.add(listener);
      return () => account.tell.delete(listener);
    },
  },
}));

const { lastLookup } = await import("./last-lookup");

const NOW = Date.parse("2026-12-24T12:00:00Z");
const FOUND: Found = {
  total: 1,
  bookings: [
    {
      reference: "LY-4K7QX2",
      status: "confirmed",
      service: "Schnitt",
      startsAt: "2026-12-28T09:00:00Z",
      creator: { id: "c1", username: "moritz", timeZone: "Europe/Berlin" },
      visitor: { name: "J•••", email: "j•••@e•••" },
    },
  ],
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  account.status = "signedIn";
  lastLookup.forget();
  return () => vi.useRealTimers();
});

describe("the last answer of the lookup", () => {
  it("is nothing before the first one", () => {
    expect(lastLookup.get()).toBeNull();
  });

  it("stays for ten minutes", () => {
    lastLookup.set({ way: "email", found: FOUND });
    vi.setSystemTime(NOW + 10 * 60_000 - 1);
    expect(lastLookup.get()).toEqual({ way: "email", found: FOUND });
    vi.setSystemTime(NOW + 10 * 60_000);
    expect(lastLookup.get()).toBeNull();
  });

  it("is replaced by the next search, also by one that has no answer yet", () => {
    lastLookup.set({ way: "email", found: FOUND });
    lastLookup.set({ way: "page", customer: "c1" });
    expect(lastLookup.get()).toEqual({ way: "page", customer: "c1" });
    lastLookup.set(null);
    expect(lastLookup.get()).toBeNull();
  });

  it("goes with the session", () => {
    lastLookup.set({ way: "email", found: FOUND });
    account.status = "signedOut";
    for (const tell of account.tell) tell();
    expect(lastLookup.get()).toBeNull();
  });

  it("follows a booking that was opened from it", () => {
    lastLookup.set({ way: "email", found: FOUND });
    lastLookup.seen({ reference: "LY-4K7QX2", status: "cancelled_owner", service: "Schnitt", startsAt: "2026-12-29T09:00:00Z" });
    const last = lastLookup.get();
    expect(last?.way === "email" && last.found.bookings[0]).toMatchObject({ reference: "LY-4K7QX2", status: "cancelled_owner", startsAt: "2026-12-29T09:00:00Z", visitor: { name: "J•••" } });
    // What the search answered is not changed underneath a screen that shows it.
    expect(FOUND.bookings[0]?.status).toBe("confirmed");
  });

  it("is left alone by a booking it does not hold", () => {
    lastLookup.set({ way: "page", customer: "c1" });
    lastLookup.seen({ reference: "LY-8M2RT5", status: "declined", service: "Farbe", startsAt: "2026-12-29T09:00:00Z" });
    expect(lastLookup.get()).toEqual({ way: "page", customer: "c1" });
  });
});
