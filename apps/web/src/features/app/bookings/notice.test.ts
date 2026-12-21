import { afterEach, describe, expect, it, vi } from "vitest";

import { takeBookingNotice } from "./notice";

/** A Storage kept in a Map, as the browser's localStorage. */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => map.delete(key),
    setItem: (key, value) => map.set(key, value),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("the one-time notice after bookings are switched on (ADR 0110 §7)", () => {
  it("is shown the first time only, per account", () => {
    vi.stubGlobal("window", { localStorage: memoryStorage() });
    expect(takeBookingNotice("a")).toBe(true);
    expect(takeBookingNotice("a")).toBe(false);
    expect(takeBookingNotice("a")).toBe(false);
    expect(takeBookingNotice("b")).toBe(true);
  });

  it("is never shown without storage (rather none than one on every switch-on)", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(takeBookingNotice("a")).toBe(false);
  });
});
